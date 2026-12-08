import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { checkOrigin } from '../src/server/errors';
import { availability, execute, panel } from '../src/server/calendar';
import { db, transact } from '../src/server/db';
import { catalog, lockSpace, privateSpace, seedSpace, type Space } from '../src/server/workspaces';
import { sendThroughResend, notify } from '../src/server/notifications';
import { iso, shift, today, wallTime, weekday } from '../src/lib/time';
import { exampleClient } from '../src/lib/types';
import type { BookingCommand } from '../src/lib/validation';

const openWeekday = (offset: number) => {
  let date = shift(today(), offset);
  while (weekday(date) === 1 || weekday(date) > 5) date = shift(date, 1);
  return date;
};
const monday = () => shift(today(), 8 - weekday(today()));
const privateTest = () => privateSpace(randomUUID());
const demoTest = async (): Promise<Space> => transact(async sql => {
  const { rows } = await sql.query<{ id: string }>("insert into avelune.workspaces(kind) values('demo') returning id");
  await sql.query("insert into avelune.sessions values($1,$2,clock_timestamp()+interval '24h')", [randomUUID(), rows[0].id]);
  await seedSpace(sql, rows[0].id, true);
  return { id: rows[0].id, kind: 'demo' };
});
const book = (service: { id: string; price: number; duration: number }, date: string, time: number): BookingCommand => ({
  action: 'book', ...exampleClient, serviceId: service.id, price: service.price,
  duration: service.duration, start: iso(wallTime(date, time)[0]), key: randomUUID(),
});
const conflict = (error: unknown) => (error as { status?: number }).status === 409;
after(async () => { await db().end(); });

test('parallel booking writes serialize, stale quotes and key changes are 409, adjacent starts are valid', async () => {
  const space = await privateTest();
  const date = openWeekday(4);
  const service = (await catalog(space.id)).at(-1)!;
  const input = book(service, date, 600);
  const other = book(service, date, 630);
  const results = await Promise.allSettled([execute(space, input, false), execute(space, other, false)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.ok(results.some(result => result.status === 'rejected' && conflict(result.reason)));
  const accepted = results[0].status === 'fulfilled' ? input : other;
  const repeat = await execute(space, accepted, false);
  const winner = results.find(result => result.status === 'fulfilled');
  assert.deepEqual(repeat, winner?.value);
  await assert.rejects(() => execute(space, { ...accepted, note: 'Izmenjeno' }, false), conflict);
  const adjacent = await execute(space, book(service, date, accepted === input ? 690 : 720), false);
  assert.equal(repeat.booking!.end, adjacent.booking!.start);
  const oldQuote = book(service, date, 900);
  await execute(space, { action: 'service', id: service.id, name: service.name, description: service.description, duration: 75, price: 9900 }, true);
  await assert.rejects(() => execute(space, oldQuote, false), conflict);
  const current = await panel(space, date, date);
  assert.equal(current.entries[0].price, service.price);
  assert.equal(current.entries[0].duration, service.duration);
});

test('Postgres exclusion rejects one of two simultaneous inserts on independent connections', async () => {
  const space = await privateTest();
  const date = openWeekday(5);
  const start = iso(wallTime(date, 600)[0]);
  const end = iso(wallTime(date, 645)[0]);
  const other = iso(wallTime(date, 630)[0]);
  const insert = (from: string, to: string) => transact(sql => sql.query(
    "insert into avelune.occupancy(workspace_id,kind,starts_at,ends_at) values($1,'block',$2,$3)", [space.id, from, to],
  ));
  const winner = await db().connect();
  let rejected: Promise<PromiseSettledResult<unknown>[]>;
  try {
    await winner.query('begin');
    await winner.query("insert into avelune.occupancy(workspace_id,kind,starts_at,ends_at) values($1,'block',$2,$3)", [space.id, start, end]);
    rejected = Promise.allSettled([insert(other, end)]);
    await winner.query('select pg_sleep(0.10)');
    await winner.query('commit');
  } catch (error) {
    await winner.query('rollback');
    throw error;
  } finally {
    winner.release();
  }
  const outcomes = await rejected;
  assert.equal(outcomes.filter(result => result.status === 'fulfilled').length, 0);
  assert.ok(outcomes.some(result => result.status === 'rejected' && result.reason.code === '23P01'));
  await insert(end, iso(wallTime(date, 690)[0]));
});

test('catalogue CRUD, atomic move, cancellation, deletion, exceptional hours and both block variants', async () => {
  const space = await privateTest();
  const date = openWeekday(7);
  await execute(space, { action: 'service', name: 'Test usluga', price: 6200, duration: 45, description: '' }, true);
  const custom = (await catalog(space.id)).find(item => item.name === 'Test usluga')!;
  const manual = (await execute(space, book(custom, date, 600), true)).booking!;
  await execute(space, { action: 'block', date, allDay: false, start: 660, end: 720, reason: 'Pauza' }, true);
  await assert.rejects(() => execute(space, { action: 'move', id: manual.id, start: iso(wallTime(date, 660)[0]) }, true), conflict);
  assert.equal((await panel(space, date, date)).entries[0].start, manual.start);
  const movedStart = iso(wallTime(date, 750)[0]);
  await execute(space, { action: 'move', id: manual.id, start: movedStart }, true);
  await assert.rejects(() => execute(space, { action: 'exception', date, intervals: [], previous: null, confirmed: false }, true), conflict);
  await execute(space, { action: 'exception', date, intervals: [], previous: null, confirmed: true, acknowledgedIds: [manual.id] }, true);
  assert.equal((await panel(space, date, date)).entries.find(item => item.id === manual.id)?.status, 'active');
  assert.deepEqual((await availability(space, date, custom.id)).slots, []);
  await execute(space, { action: 'exception', date, intervals: null, previous: [], confirmed: false }, true);
  await assert.rejects(() => execute(space, { action: 'block', date, allDay: true, start: 0, end: 1440, reason: '' }, true), conflict);
  await execute(space, { action: 'cancel', id: manual.id }, true);
  assert.ok((await availability(space, date, custom.id)).slots.some(slot => slot.start === movedStart));
  await execute(space, { action: 'removeService', id: custom.id }, true);
  assert.ok(!(await catalog(space.id)).some(item => item.id === custom.id));
  assert.equal((await panel(space, date, date)).entries.find(item => item.id === manual.id)?.serviceName, 'Test usluga');
  await execute(space, { action: 'delete', id: manual.id }, true);
  const remaining = (await panel(space, date, date)).entries;
  await execute(space, { action: 'unblock', id: remaining[0].id }, true);
  await execute(space, { action: 'block', date, allDay: true, start: 0, end: 1440, reason: '' }, true);
  const allDay = (await panel(space, date, date)).entries[0];
  const normal = (await catalog(space.id))[0];
  assert.deepEqual((await availability(space, date, normal.id)).slots, []);
  await execute(space, { action: 'unblock', id: allDay.id }, true);
  assert.ok((await availability(space, date, normal.id)).slots.length);
  const off = monday();
  assert.deepEqual((await availability(space, off, normal.id)).slots, []);
  await execute(space, { action: 'exception', date: off, intervals: [{ start: 615, end: 780 }], previous: null, confirmed: false }, true);
  assert.equal((await availability(space, off, normal.id)).slots[0].start, iso(wallTime(off, 630)[0]));
});

test('a stale schedule cannot overwrite saved weekly hours or a date exception', async () => {
  const space = await privateTest();
  const date = openWeekday(10);
  const previous = (await panel(space, date, date)).schedule.weekly;
  const first = previous.map((items, index) => index === 1 ? [{ start: 600, end: 1140 }] : items);
  const second = previous.map((items, index) => index === 3 ? [{ start: 600, end: 1170 }] : items);
  await execute(space, { action: 'weekly', weekly: first, previous, confirmed: false }, true);
  await assert.rejects(() => execute(space, { action: 'weekly', weekly: second, previous, confirmed: false }, true), conflict);
  assert.deepEqual((await panel(space, date, date)).schedule.weekly, first);

  await execute(space, { action: 'exception', date, intervals: [], previous: null, confirmed: false }, true);
  await assert.rejects(() => execute(space, { action: 'exception', date, intervals: null, previous: null, confirmed: false }, true), conflict);
  assert.deepEqual((await panel(space, date, date)).schedule.exceptions[date], []);
});

test('isolated demos support independent offers, simulated messages, reset and expiry', async () => {
  const one = await demoTest();
  const two = await demoTest();
  const date = openWeekday(8);
  const service = (await catalog(one.id))[0];
  const booked = (await execute(one, book(service, date, 600), false)).booking!;
  await notify(one, booked.id);
  const first = await panel(one, date, date);
  assert.equal(first.mail.length, 2);
  assert.ok(first.mail.every(item => item.status === 'simulated'));
  assert.ok(first.mail.find(item => item.audience === 'owner')?.body.includes(exampleClient.note));
  assert.ok(!first.mail.find(item => item.audience === 'client')?.body.includes(exampleClient.note));
  assert.equal((await panel(two, date, date)).entries.length, 0);
  await execute(one, { action: 'service', id: service.id, name: service.name, description: '', price: 9999, duration: 46 }, true);
  assert.equal((await catalog(two.id))[0].price, service.price);
  await execute(one, { action: 'reset' }, true);
  assert.equal((await panel(one, date, date)).entries.length, 0);
  assert.equal((await catalog(one.id))[0].price, service.price);
  await db().query("update avelune.sessions set expires_at = clock_timestamp()-interval '1 minute' where workspace_id=$1", [one.id]);
  await assert.rejects(() => lockSpace(db(), one), { status: 410 });
  await lockSpace(db(), two);
});

test('private email can be unconfigured without rollback and controlled provider responses preserve outcome', async () => {
  delete process.env.ENABLE_EMAIL;
  const space = await privateTest();
  const date = openWeekday(9);
  const service = (await catalog(space.id))[0];
  const result = (await execute(space, book(service, date, 600), true)).booking!;
  await notify(space, result.id);
  const current = await panel(space, date, date);
  assert.ok(current.entries.some(item => item.id === result.id));
  assert.ok(current.mail.every(item => item.status === 'unconfigured'));
  const payload = { to: 'contact@example.test', from: 'salon@example.test', subject: 'Test', body: 'Sadržaj', key: 'avelune/test/client' };
  async function accepted(_url: string | URL | Request, options?: RequestInit) {
    assert.equal((options?.headers as Record<string, string>)['Idempotency-Key'], payload.key);
    assert.equal(JSON.parse(String(options?.body)).to[0], payload.to);
    return Response.json({ id: 'example-provider-id' });
  }
  assert.deepEqual(await sendThroughResend(payload, 'test', accepted as typeof fetch), { status: 'sent', providerId: 'example-provider-id' });
  assert.equal((await sendThroughResend(payload, 'test', async () => new Response(null, { status: 500 }))).status, 'uncertain');
  assert.equal((await sendThroughResend(payload, 'test', async () => new Response(null, { status: 422 }))).status, 'failed');

  Object.assign(process.env, {
    ENABLE_EMAIL: 'true', RESEND_API_KEY: 'test', EMAIL_FROM: payload.from, SALON_NOTIFICATION_EMAIL: payload.to,
  });
  try {
    const keys: string[] = [];
    const transport: typeof fetch = async (_url, options) => {
      keys.push((options?.headers as Record<string, string>)['Idempotency-Key']);
      return keys.length <= 2 ? new Response(null, { status: 500 }) : Response.json({ id: 'example-provider-id' });
    };
    await notify(space, result.id, transport);
    const uncertain = await panel(space, date, date);
    assert.ok(uncertain.mail.every(item => item.status === 'uncertain'));
    assert.ok(uncertain.entries.some(item => item.id === result.id));
    await notify(space, result.id, transport);
    await notify(space, result.id, transport);
    assert.equal(keys.length, 4);
    assert.deepEqual(keys.slice(0, 2), keys.slice(2));
    assert.ok((await panel(space, date, date)).mail.every(item => item.status === 'sent'));
    const demo = await demoTest();
    const demoResult = (await execute(demo, book(service, date, 600), false)).booking!;
    await notify(demo, demoResult.id, transport);
    assert.equal(keys.length, 4);

    const changedDate = openWeekday(16);
    const changed = (await execute(space, book(service, changedDate, 600), true)).booking!;
    await execute(space, { action: 'move', id: changed.id, start: iso(wallTime(changedDate, 660)[0]) }, true);
    const attemptedBodies: string[] = [];
    const rejected: typeof fetch = async (_url, options) => {
      attemptedBodies.push(JSON.parse(String(options?.body)).text);
      return new Response(null, { status: 500 });
    };
    assert.equal(await notify(space, changed.id, rejected), 2);
    assert.equal(attemptedBodies.length, 2);
    assert.ok(attemptedBodies.every(body => body.includes('Vreme: 11:00–11:45')));
    await execute(space, { action: 'move', id: changed.id, start: iso(wallTime(changedDate, 720)[0]) }, true);
    assert.equal(await notify(space, changed.id, rejected), 0);
    const historical = (await panel(space, changedDate, changedDate)).mail;
    assert.equal(historical.length, 2);
    assert.ok(historical.every(item => item.historical && !item.retryable && item.body.includes('Vreme: 11:00–11:45')));
  } finally {
    delete process.env.ENABLE_EMAIL;
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
    delete process.env.SALON_NOTIFICATION_EMAIL;
  }
});

test('mutation requires the application origin', () => {
  assert.doesNotThrow(() => checkOrigin(new Request('http://localhost:3210/api/demo', { headers: { origin: 'http://localhost:3210' } })));
  assert.doesNotThrow(() => checkOrigin(new Request('http://localhost:3210/api/demo', { headers: { origin: 'http://127.0.0.1:3210', host: '127.0.0.1:3210' } })));
  assert.throws(() => checkOrigin(new Request('http://localhost:3210/api/demo', { headers: { origin: 'https://other.example' } })), { status: 403 });
});
