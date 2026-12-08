import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clock, dayPeriod, money, normalizeIntervals, shift, slotsFor, wallTime } from '../src/lib/time';

const now = Date.parse('2026-12-06T05:00:00Z');
const opens = [{ start: 600, end: 1080 }];
const neat = (slots: { start: string }[]) => slots.map(slot => clock(slot.start));
test('90-minute services finish within one working span', () => {
  const day = '2026-12-08';
  assert.equal(neat(slotsFor(day, opens, [], 90, now)).at(-1), '16:30');
  const split = [{ start: 600, end: 780 }, { start: 900, end: 1080 }];
  assert.deepEqual(neat(slotsFor(day, split, [], 90, now)), ['10:00','10:30','11:00','11:30','15:00','15:30','16:00','16:30']);
  assert.equal(neat(slotsFor(day, [{ start: 615, end: 1080 }], [], 45, now))[0], '10:30');
  assert.deepEqual(slotsFor(day, [], [], 90, now), []);
  assert.deepEqual(normalizeIntervals([{ start: 780, end: 1080 }, { start: 600, end: 780 }]), opens);
  assert.throws(() => normalizeIntervals([{ start: 650, end: 750 }, { start: 740, end: 780 }]));
});

test('lead time is inclusive at two hours, administrative start is strictly future, horizon includes day 90', () => {
  const date = '2026-12-08';
  const boundary = wallTime(date, 600)[0] - 120 * 60_000;
  assert.equal(neat(slotsFor(date, opens, [], 45, boundary))[0], '10:00');
  assert.equal(neat(slotsFor(date, opens, [], 45, boundary + 1))[0], '10:30');
  assert.equal(neat(slotsFor(date, opens, [], 45, wallTime(date, 600)[0], true))[0], '10:30');
  assert.equal(neat(slotsFor(date, opens, [], 45, wallTime(date, 600)[0] - 1, true))[0], '10:00');
  assert.ok(slotsFor(shift('2026-12-06', 90), opens, [], 45, now).length);
  assert.deepEqual(slotsFor(shift('2026-12-06', 91), opens, [], 45, now), []);
});

test('DST skips nonexistent starts and distinguishes both occurrences of repeated times', () => {
  const spring = '2027-03-28';
  const autumn = '2027-10-31';
  const hours = [{ start: 0, end: 240 }];
  assert.equal(Date.parse(dayPeriod(spring).end) - Date.parse(dayPeriod(spring).start), 23 * 3600_000);
  assert.equal(Date.parse(dayPeriod(autumn).end) - Date.parse(dayPeriod(autumn).start), 25 * 3600_000);
  assert.deepEqual(wallTime(spring, 120), []);
  assert.equal(wallTime(autumn, 120).length, 2);
  assert.equal(neat(slotsFor(spring, hours, [], 30, Date.parse('2027-03-25'))).filter(value => value.startsWith('02')).length, 0);
  assert.equal(neat(slotsFor(autumn, hours, [], 30, Date.parse('2027-10-25'))).filter(value => value === '02:00').length, 2);
  assert.equal(money(4500), '4.500 RSD');
});
