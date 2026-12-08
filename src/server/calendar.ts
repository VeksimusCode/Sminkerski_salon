import { createHash, randomBytes } from 'node:crypto';
import {
  dayPeriod, iso, isWithinHours, normalizeIntervals, shift, slotsFor, today, wallTime, weekday, localDate,
  type Interval, type Period,
} from '../lib/time';
import type { Entry, Mail, PanelData, Schedule, Summary } from '../lib/types';
import type { BookingCommand, Command } from '../lib/validation';
import { transact, type Sql } from './db';
import { AppError } from './errors';
import { deliveryEnabled, messageFor, prepareMail } from './mail-data';
import { catalog, lockSpace, seedSpace, type Space } from './workspaces';

const fields = `id, kind, status,
  to_char(starts_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as start,
  to_char(ends_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as end,
  service_id as "serviceId", service_name as "serviceName",price,duration,
  client_name as "clientName",phone,email,note,reference`;

export async function readEntry(sql: Sql, space: Space, id: string) {
  const { rows } = await sql.query<Entry>('select ' + fields + ' from avelune.occupancy where workspace_id=$1 and id=$2', [space.id, id]);
  if (!rows[0]) throw new AppError(404, 'Zapis više nije dostupan.');
  return rows[0];
}

async function scheduleFor(sql: Sql, id: string): Promise<Schedule> {
  const weeklyRows = await sql.query<Interval & { weekday: number }>(`select weekday,start_min as start,end_min as end
    from avelune.weekly_intervals where workspace_id=$1 order by weekday,start_min`, [id]);
  const exceptionRows = await sql.query<{ date: string; start: number | null; end: number }>(`
    select d.date::text,i.start_min as start,i.end_min as end from avelune.date_exceptions d
    left join avelune.exception_intervals i using (workspace_id,date) where d.workspace_id=$1 order by d.date,i.start_min`, [id]);
  const weekly: Interval[][] = Array.from({ length: 7 }, () => []);
  const exceptions: Record<string, Interval[]> = {};
  for (const { weekday, start, end } of weeklyRows.rows) weekly[weekday - 1].push({ start, end });
  for (const { date, start, end } of exceptionRows.rows) {
    exceptions[date] ??= [];
    if (start !== null) exceptions[date].push({ start, end });
  }
  return { weekly, exceptions };
}

const hoursFor = (schedule: Schedule, date: string) => schedule.exceptions[date] ?? schedule.weekly[weekday(date) - 1];

async function occupied(sql: Sql, id: string, period: Period, exclude?: string) {
  const { rows } = await sql.query<Entry>(`
    select ${fields} from avelune.occupancy where workspace_id=$1 and status='active'
      and tstzrange(starts_at,ends_at,'[)') && tstzrange($2,$3,'[)')
      and ($4::uuid is null or id <> $4) order by starts_at`, [id, period.start, period.end, exclude ?? null]);
  return rows;
}

export async function availability(space: Space, date: string, serviceId: string, moveId?: string, admin = false) {
  return transact(async sql => {
    await lockSpace(sql, space, false);
    const service = moveId && admin ? await readEntry(sql, space, moveId)
      : (await catalog(space.id, sql)).find(item => item.id === serviceId);
    if (!service?.duration || ('kind' in service && (service.kind !== 'booking' || service.status !== 'active'))) {
      throw new AppError(404, 'Usluga više nije u ponudi. Izaberite drugu uslugu.');
    }
    const period = dayPeriod(date);
    const hours = hoursFor(await scheduleFor(sql, space.id), date);
    const busy = await occupied(sql, space.id, period, admin ? moveId : undefined);
    return { slots: slotsFor(date, hours, busy, service.duration, Date.now(), admin) };
  });
}

export async function panel(space: Space, from: string, to: string): Promise<PanelData> {
  if (to < from || to > shift(from, 31)) throw new AppError(422, 'Izaberite period od najviše 32 dana.');
  return transact(async sql => {
    await lockSpace(sql, space, false);
    const entries = await sql.query<Entry>(`select ${fields} from avelune.occupancy where workspace_id=$1
      and starts_at < $3 and ends_at > $2 order by starts_at`, [space.id, dayPeriod(from).start, dayPeriod(to).end]);
    const bookings = new Map(entries.rows.filter(entry => entry.kind === 'booking').map(entry => [entry.id, entry]));
    const emailEnabled = space.kind === 'private' && deliveryEnabled();
    const messages = await sql.query<Omit<Mail, 'historical' | 'retryable'> & { attempted: boolean; withinWindow: boolean }>(`
      select booking_id as "bookingId",audience,status,subject,body,first_attempt_at is not null as attempted,
        (first_attempt_at is null or first_attempt_at > clock_timestamp()-interval '23 hours') as "withinWindow"
      from avelune.email_outcomes where workspace_id=$1 and booking_id=any($2::uuid[]) order by audience desc`,
    [space.id, [...bookings.keys()]]);
    const mail = messages.rows.map(({ attempted, withinWindow, ...item }) => {
      const entry = bookings.get(item.bookingId)!;
      const current = messageFor(entry, item.audience);
      const historical = attempted && (item.subject !== current.subject || item.body !== current.body);
      const retryable = emailEnabled && entry.status === 'active' && !historical && withinWindow && item.status !== 'sent';
      return { ...item, ...(attempted ? {} : current), historical, retryable };
    });
    return { entries: entries.rows, mail, emailEnabled, services: await catalog(space.id, sql),
      schedule: await scheduleFor(sql, space.id), today: today() };
  });
}

function changeConflict() {
  return new AppError(409, 'Izabrani termin je u međuvremenu postao nedostupan. Izaberite drugo vreme.');
}

async function verify(sql: Sql, space: Space, start: string, duration: number, admin: boolean, except?: string) {
  const date = localDate(start).toISODate()!;
  const schedule = await scheduleFor(sql, space.id);
  const busy = await occupied(sql, space.id, dayPeriod(date), except);
  const slot = slotsFor(date, hoursFor(schedule, date), busy, duration, Date.now(), admin)
    .find(item => Date.parse(item.start) === Date.parse(start));
  if (!slot) throw changeConflict();
  return slot;
}

async function createBooking(sql: Sql, space: Space, input: BookingCommand, admin: boolean) {
  const fingerprint = createHash('sha256').update(JSON.stringify({ admin, ...input })).digest('hex');
  const previous = await sql.query<{ fingerprint: string; result: Summary }>(
    'select fingerprint,result from avelune.request_keys where workspace_id=$1 and key=$2', [space.id, input.key],
  );
  if (previous.rows.length) {
    if (previous.rows[0].fingerprint !== fingerprint) throw new AppError(409, 'Ovaj zahtev je već upotrebljen za drugi unos.', { keyChanged: true });
    return previous.rows[0].result;
  }
  const service = (await catalog(space.id, sql)).find(item => item.id === input.serviceId);
  if (!service) throw new AppError(409, 'Usluga više nije u ponudi. Izaberite drugu uslugu.', { removed: true });
  if (input.price !== service.price || input.duration !== service.duration) {
    throw new AppError(409, 'Cena ili trajanje su promenjeni. Pregledajte novu ponudu i potvrdite izbor.', { service });
  }
  await cap(sql, space, 'occupancy', 200);
  const period = await verify(sql, space, input.start, service.duration, admin);
  const reference = 'AVL-' + randomBytes(6).toString('hex').toUpperCase();
  const { rows } = await sql.query<{ id: string }>(`insert into avelune.occupancy
    (workspace_id,kind,starts_at,ends_at,service_id,service_name,price,duration,client_name,phone,email,note,reference)
    values ($1,'booking',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id`,
    [space.id, period.start, period.end, service.id, service.name, service.price, service.duration,
      input.name, input.phone, input.email || null, input.note || null, reference]);
  const result: Summary = { id: rows[0].id, ...period, reference,
    name: service.name, price: service.price, duration: service.duration };
  await prepareMail(sql, space, { ...period, id: result.id, reference, serviceName: service.name, duration: service.duration,
    price: service.price, clientName: input.name, phone: input.phone, email: input.email || null, note: input.note || null });
  await sql.query('insert into avelune.request_keys values ($1,$2,$3,$4)', [space.id, input.key, fingerprint, result]);
  return result;
}

async function cap(sql: Sql, space: Space, table: 'occupancy' | 'services' | 'date_exceptions', max: number) {
  if (space.kind === 'private') return;
  const { rows } = await sql.query<{ total: number }>('select count(*)::int as total from avelune.' + table + ' where workspace_id=$1', [space.id]);
  if (rows[0].total >= max) throw new AppError(429, 'Dostigli ste ograničenje probne sesije.');
}

async function updateService(sql: Sql, space: Space, input: Extract<Command, {action: 'service' | 'removeService'}>) {
  const services = await catalog(space.id, sql);
  if (input.id && !services.some(service => service.id === input.id)) throw new AppError(404, 'Usluga nije u ponudi.');
  if (input.action === 'removeService') {
    const used = await sql.query('select 1 from avelune.occupancy where workspace_id=$1 and service_id=$2 limit 1', [space.id, input.id]);
    if (used.rowCount) await sql.query('update avelune.services set active=false where workspace_id=$1 and id=$2', [space.id, input.id]);
    else await sql.query('delete from avelune.services where workspace_id=$1 and id=$2', [space.id, input.id]);
    return;
  }
  const { name, description, price, duration } = input;
  if (input.id) {
    await sql.query('update avelune.services set name=$3,description=$4,price=$5,duration=$6 where workspace_id=$1 and id=$2',
      [space.id, input.id, name, description, price, duration]);
  } else {
    await cap(sql, space, 'services', 35);
    const slug = name.toLowerCase().replaceAll('đ', 'dj').normalize('NFD').replace(/\p{Diacritic}/gu, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + randomBytes(4).toString('hex');
    await sql.query('insert into avelune.services (workspace_id,slug,name,description,price,duration) values ($1,$2,$3,$4,$5,$6)',
      [space.id, slug, name, description, price, duration]);
  }
}

async function updateHours(sql: Sql, space: Space, input: Extract<Command, {action: 'weekly' | 'exception'}>) {
  const previous = await scheduleFor(sql, space.id);
  const current = input.action === 'weekly' ? previous.weekly : previous.exceptions[input.date] ?? null;
  if (JSON.stringify(input.previous) !== JSON.stringify(current)) {
    throw new AppError(409, 'Raspored je promenjen u drugom prozoru. Učitajte važeći raspored pre čuvanja.', { schedule: previous });
  }
  const next: Schedule = { weekly: previous.weekly, exceptions: { ...previous.exceptions } };
  try {
    if (input.action === 'weekly') next.weekly = input.weekly.map(normalizeIntervals);
    else if (input.intervals) next.exceptions[input.date] = normalizeIntervals(input.intervals);
    else delete next.exceptions[input.date];
  } catch (error) {
    throw new AppError(422, (error as Error).message);
  }
  const active = await sql.query<Entry>(`select ${fields} from avelune.occupancy
    where workspace_id=$1 and kind='booking' and status='active' and ends_at > clock_timestamp() order by starts_at`, [space.id]);
  const affected = active.rows.filter(entry => {
    const date = localDate(entry.start).toISODate()!;
    if (input.action === 'exception' && date !== input.date) return false;
    return isWithinHours(date, hoursFor(previous, date), entry) && !isWithinHours(date, hoursFor(next, date), entry);
  }).map(({ id, reference, start, end, serviceName }) => ({ id, reference, start, end, serviceName }));
  if (affected.some(entry => !input.confirmed || !input.acknowledgedIds?.includes(entry.id))) {
    throw new AppError(409, 'Promena ostavlja zakazane termine van radnog vremena. Termine možete zadržati i sačuvati raspored.', { affected });
  }
  if (input.action === 'weekly') {
    await sql.query('delete from avelune.weekly_intervals where workspace_id=$1', [space.id]);
    for (const [i, intervals] of next.weekly.entries()) {
      for (const item of intervals) {
        await sql.query('insert into avelune.weekly_intervals values ($1,$2,$3,$4)', [space.id, i + 1, item.start, item.end]);
      }
    }
  } else {
    await sql.query('delete from avelune.date_exceptions where workspace_id=$1 and date=$2', [space.id, input.date]);
    if (input.intervals) {
      await cap(sql, space, 'date_exceptions', 100);
      await sql.query('insert into avelune.date_exceptions values ($1,$2)', [space.id, input.date]);
      for (const item of next.exceptions[input.date]) {
        await sql.query('insert into avelune.exception_intervals values ($1,$2,$3,$4)', [space.id, input.date, item.start, item.end]);
      }
    }
  }
}

async function addBlock(sql: Sql, space: Space, input: Extract<Command, {action: 'block'}>) {
  let period = dayPeriod(input.date);
  if (!input.allDay) {
    const start = wallTime(input.date, input.start);
    const end = wallTime(input.date, input.end);
    if (input.end <= input.start || !start.length || !end.length) {
      throw new AppError(422, 'Proverite početak i kraj blokade. Za kraj dana unesite 24:00.');
    }
    period = { start: iso(start[0]), end: iso(end.at(-1)!) };
  }
  if (Date.parse(period.end) <= Date.now() || input.date > shift(today(), 90)) {
    throw new AppError(422, 'Izaberite vreme blokade od danas do 90 dana unapred.');
  }
  const conflict = await occupied(sql, space.id, period);
  if (conflict.length) {
    const bookings = conflict.filter(item => item.kind === 'booking').map(({ id, start, end, serviceName }) => ({ id, start, end, serviceName }));
    throw new AppError(409, 'Blokada se preklapa sa postojećim zauzećem.', { bookings });
  }
  await cap(sql, space, 'occupancy', 200);
  await sql.query("insert into avelune.occupancy (workspace_id,kind,starts_at,ends_at,note) values ($1,'block',$2,$3,$4)",
    [space.id, period.start, period.end, input.reason || null]);
}

export async function execute(space: Space, input: Command, admin: boolean) {
  if (!admin && input.action !== 'book') throw new AppError(403, 'Ova radnja je dostupna u panelu.');
  return transact(async sql => {
    await lockSpace(sql, space);
    switch (input.action) {
      case 'book':
        return { booking: await createBooking(sql, space, input, admin) };
      case 'service':
      case 'removeService':
        await updateService(sql, space, input);
        break;
      case 'weekly':
      case 'exception':
        await updateHours(sql, space, input);
        break;
      case 'block':
        await addBlock(sql, space, input);
        break;
      case 'move': {
        const entry = await readEntry(sql, space, input.id);
        if (entry.kind !== 'booking' || entry.status !== 'active') throw new AppError(422, 'Samo aktivan termin može da se pomeri.');
        const target = await verify(sql, space, input.start, entry.duration!, true, entry.id);
        await sql.query('update avelune.occupancy set starts_at=$3,ends_at=$4 where workspace_id=$1 and id=$2',
          [space.id, entry.id, target.start, target.end]);
        await prepareMail(sql, space, { ...entry, ...target });
        break;
      }
      case 'cancel': {
        const result = await sql.query("update avelune.occupancy set status='cancelled' where workspace_id=$1 and id=$2 and kind='booking'",
          [space.id, input.id]);
        if (!result.rowCount) throw new AppError(404, 'Termin više nije dostupan.');
        break;
      }
      case 'delete':
      case 'unblock': {
        const result = await sql.query('delete from avelune.occupancy where workspace_id=$1 and id=$2 and kind=$3',
          [space.id, input.id, input.action === 'delete' ? 'booking' : 'block']);
        if (!result.rowCount) throw new AppError(404, 'Zapis više nije dostupan.');
        break;
      }
      case 'reset':
        if (space.kind !== 'demo') throw new AppError(403, 'Resetovanje je dostupno samo u demou.');
        for (const table of ['occupancy', 'services', 'date_exceptions', 'weekly_intervals', 'request_keys']) {
          await sql.query('delete from avelune.' + table + ' where workspace_id=$1', [space.id]);
        }
        await seedSpace(sql, space.id, true);
        break;
      case 'retryEmail':
        throw new AppError(400, 'Radnja nije dostupna na ovoj ruti.');
    }
    return { ok: true };
  });
}

export async function publicCatalog(space: Space) {
  return transact(async sql => {
    await lockSpace(sql, space, false);
    return { services: await catalog(space.id, sql), today: today() };
  });
}
