import { createHash, createHmac, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';
import { db, transact, type Sql } from './db';
import { AppError } from './errors';
import { prepareMail } from './mail-data';
import { iso, shift, today, wallTime, weekday } from '../lib/time';
import type { Service } from '../lib/types';

export const TEMPLATE = '00000000-0000-4000-8000-000000000001';
export const COOKIE = 'avelune_demo';
export type Space = { id: string; kind: 'demo' | 'private' };
const hash = (input: string) => createHash('sha256').update(input).digest('hex');

export async function catalog(id = TEMPLATE, sql: Sql = db()) {
  const { rows } = await sql.query<Service>(
    'select id,slug,name,description,price,duration from avelune.services where workspace_id=$1 and active order by priority,name', [id],
  );
  return rows;
}

export async function rate(req: Request, scope: string, limit: number, minutes: number, identity?: string) {
  const ip = req.headers.get('x-vercel-forwarded-for') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
  if (process.env.VERCEL && !process.env.SESSION_SECRET) throw new AppError(503, 'Podešavanje sesije nedostaje.');
  const key = createHmac('sha256', process.env.SESSION_SECRET ?? 'local-avelune').update(scope + ':' + (identity ?? ip)).digest('hex');
  const { rows } = await db().query<{ hits: number }>(`
    insert into avelune.rate_limits (key,window_start,hits) values ($1,clock_timestamp(),1)
    on conflict (key) do update set
      hits = case when rate_limits.window_start < clock_timestamp() - $2 * interval '1 minute' then 1 else rate_limits.hits+1 end,
      window_start = case when rate_limits.window_start < clock_timestamp() - $2 * interval '1 minute'
        then clock_timestamp() else rate_limits.window_start end
    returning hits`, [key, minutes]);
  if (rows[0].hits > limit) throw new AppError(429, 'Previše zahteva. Sačekajte pa pokušajte ponovo.');
}

export async function getDemo(required: boolean): Promise<Space | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token || !/^[\w-]{43}$/.test(token)) {
    if (required) throw new AppError(410, 'Probna sesija je istekla. Pokrenite novu demonstraciju.');
    return null;
  }
  const { rows } = await db().query<{ id: string }>(
    'select workspace_id as id from avelune.sessions where token_hash=$1 and expires_at > clock_timestamp()', [hash(token)],
  );
  if (!rows[0] && required) throw new AppError(410, 'Probna sesija je istekla. Pokrenite novu demonstraciju.');
  return rows[0] ? { id: rows[0].id, kind: 'demo' } : null;
}

export async function enterDemo(req: Request, renew: boolean) {
  const current = (await cookies()).get(COOKIE)?.value;
  const previous = await getDemo(false);
  if (previous) return null;
  if (current && !renew) throw new AppError(410, 'Probna sesija je istekla. Pokrenite novu demonstraciju.');
  await rate(req, 'create', 16, 60);
  const token = randomBytes(32).toString('base64url');
  await transact(async sql => {
    await sql.query(`delete from avelune.workspaces where id in (
      select workspace_id from avelune.sessions where expires_at <= clock_timestamp()
      order by expires_at limit 100
    )`);
    await sql.query("delete from avelune.rate_limits where window_start < clock_timestamp() - interval '2 days'");
    const { rows } = await sql.query<{ id: string }>("insert into avelune.workspaces (kind) values ('demo') returning id");
    await sql.query("insert into avelune.sessions values ($1,$2,clock_timestamp()+interval '24 hours')", [hash(token), rows[0].id]);
    await seedSpace(sql, rows[0].id, true);
  });
  return token;
}

export function setDemoCookie(res: NextResponse, token: string, req: Request) {
  res.cookies.set(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge: 25 * 3600,
    secure: new URL(req.url).protocol === 'https:' || !!process.env.VERCEL,
  });
}

export async function privateSpace(owner: string): Promise<Space> {
  return transact(async sql => {
    const created = await sql.query<{ id: string }>(`
      insert into avelune.workspaces (kind,owner_id) values ('private',$1)
      on conflict (owner_id) do nothing returning id`, [owner]);
    if (created.rows[0]) {
      await seedSpace(sql, created.rows[0].id, false);
      return { id: created.rows[0].id, kind: 'private' };
    }
    const { rows } = await sql.query<{ id: string }>("select id from avelune.workspaces where owner_id=$1 and kind='private'", [owner]);
    return { id: rows[0].id, kind: 'private' };
  });
}

export async function lockSpace(sql: Sql, space: Space, exclusive = true) {
  const lock = exclusive ? ' for update' : ' for share';
  const result = await sql.query('select id from avelune.workspaces where id=$1 and kind=$2' + lock, [space.id, space.kind]);
  if (!result.rowCount) throw new AppError(410, 'Probna sesija je istekla. Pokrenite novu demonstraciju.');
  if (space.kind === 'demo') {
    const session = await sql.query('select 1 from avelune.sessions where workspace_id=$1 and expires_at > clock_timestamp()', [space.id]);
    if (!session.rowCount) throw new AppError(410, 'Probna sesija je istekla. Pokrenite novu demonstraciju.');
  }
}

export async function seedSpace(sql: Sql, id: string, demo: boolean) {
  await sql.query(`insert into avelune.services (workspace_id,id,slug,name,description,price,duration,active,priority)
    select $1,id,slug,name,description,price,duration,active,priority from avelune.services where workspace_id=$2`, [id, TEMPLATE]);
  await sql.query(`insert into avelune.weekly_intervals
    select $1,weekday,start_min,end_min from avelune.weekly_intervals where workspace_id=$2`, [id, TEMPLATE]);
  if (!demo) return;
  const from = today();
  const dates = Array.from({ length: 7 }, (_, i) => shift(from, i + 1)).filter(date => weekday(date) !== 1);
  const seed = await catalog(id, sql);
  for (const [index, date] of dates.slice(0, 3).entries()) {
    const service = seed[index];
    const instant = wallTime(date, 630)[0];
    const start = iso(instant);
    const end = iso(instant + service.duration * 60_000);
    const clientName = ['Mila Primer','Una Primer','Lana Primer'][index];
    const phone = '+381 00 000 000';
    const email = index === 0 ? 'mila@example.test' : null;
    const note = index === 1 ? 'Probni termin.' : null;
    const reference = 'AVL-DEMO' + (index + 1);
    const result = await sql.query<{ id: string }>(`insert into avelune.occupancy
      (workspace_id,kind,status,starts_at,ends_at,service_id,service_name,price,duration,client_name,phone,email,note,reference)
      values ($1,'booking',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id`,
      [id, index === 2 ? 'cancelled' : 'active', start, end, service.id, service.name, service.price, service.duration,
        clientName, phone, email, note, reference]);
    await prepareMail(sql, { id, kind: 'demo' }, { id: result.rows[0].id, start, end, reference, serviceName: service.name,
      duration: service.duration, price: service.price, clientName, phone, email, note });
  }
  const start = wallTime(dates[0], 930)[0];
  await sql.query("insert into avelune.occupancy (workspace_id,kind,starts_at,ends_at,note) values ($1,'block',$2,$3,'Pauza')",
    [id, iso(start), iso(start + 3600_000)]);
}
