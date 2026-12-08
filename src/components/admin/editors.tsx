'use client';

import { useEffect, useRef, useState } from 'react';
import { post, request, RequestError } from '@/lib/client-api';
import { dateLabel, minutesLabel, money, normalizeIntervals, shift, slotLabel, type Interval, type Period, weekdays } from '@/lib/time';
import { exampleClient, type Entry, type Schedule, type Service } from '@/lib/types';
import type { Command } from '@/lib/validation';
import { ClientFields, emptyClient } from '../client-fields';
import styles from './admin.module.css';

export type Action = (input: Record<string, unknown>) => Promise<void>;

export function FormActions({ cancel, pending, label = 'Sačuvajte' }: { cancel: () => void; pending: boolean; label?: string }) {
  return <div className={styles.actions}>
    <button className="button" disabled={pending}>{pending ? 'Čuvamo…' : label}</button>
    <button className="outline" type="button" disabled={pending} onClick={cancel}>Zatvorite</button>
  </div>;
}

export function BookingEditor({ current, services, initialDate, today, mode, cancel, done }: {
  current?: Entry; services: Service[]; initialDate: string; today: string; mode: string; cancel: () => void; done: (date: string) => void;
}) {
  const [date, setDate] = useState(initialDate < today ? today : initialDate);
  const [service, setService] = useState(services[0]?.id ?? '');
  const [slots, setSlots] = useState<Period[]>([]);
  const [start, setStart] = useState('');
  const [revision, refresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [issue, setIssue] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [client, setClient] = useState(emptyClient);
  const [quote, setQuote] = useState<Service>();
  const attempt = useRef<{ key: string; signature: string }>(null);
  const selected = quote?.id === service ? quote : services.find(item => item.id === service);
  useEffect(() => {
    if (!date || (!current && !service)) return;
    const abort = new AbortController();
    const params = new URLSearchParams({ date, ...(current ? { move: current.id } : { service }) });
    const load = async () => {
      try {
        const result = await request<{ slots: Period[] }>('/api/' + mode + '/slots?' + params, { signal: abort.signal });
        if (!abort.signal.aborted) setSlots(result.slots);
      } catch (error) {
        if (!abort.signal.aborted) setIssue((error as RequestError).message);
      } finally { if (!abort.signal.aborted) setLoading(false); }
    };
    void load();
    return () => abort.abort();
  }, [current, date, mode, service, revision]);
  function invalidate() {
    setSlots([]); setStart(''); setLoading(true); setIssue('');
  }
  return <form className={styles.form} onSubmit={async event => {
    event.preventDefault();
    if (!start || pending || (!current && !selected)) return;
    setPending(true); setIssue(''); setFields({});
    try {
      const input = current ? { action: 'move', id: current.id, start }
        : { action: 'book', serviceId: service, start, price: selected!.price, duration: selected!.duration, ...client };
      const signature = JSON.stringify(input);
      if (attempt.current?.signature !== signature) attempt.current = { key: crypto.randomUUID(), signature };
      await post('/api/' + mode + '/panel', current ? input : { ...input, key: attempt.current.key });
      done(date);
    } catch (error) {
      const problem = error as RequestError;
      if (problem.status === 409) {
        if (problem.details.service) setQuote(problem.details.service as Service);
        invalidate(); refresh(value => value + 1);
      }
      setIssue(problem.message); setFields(problem.fields ?? {});
    } finally { setPending(false); }
  }}>
    {issue && <p className="notice" role="alert">{issue}</p>}
    {!current && <label className="field">Usluga
      <select value={service} onChange={event => { setService(event.target.value); invalidate(); }} required>
        {!services.length && <option value="">Nema aktivnih usluga</option>}
        {services.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
      {selected && <small>{selected.duration} min · {money(selected.price)}</small>}
    </label>}
    {current && <p className={styles.subtle}>{current.serviceName} · {current.duration} min · {money(current.price!)}</p>}
    <div className={styles.duo}>
      <label className="field">Datum
        <input required type="date" min={today} max={shift(today, 90)} value={date}
          onChange={event => { setDate(event.target.value); invalidate(); }} />
      </label>
      <label className="field">Vreme
        <select required value={start} disabled={loading || !slots.length} onChange={event => setStart(event.target.value)}>
          <option value="">{!date || (!current && !service) ? 'Izaberite uslugu i datum' : loading ? 'Učitavamo…' : slots.length ? 'Izaberite vreme' : 'Nema slobodnih termina'}</option>
          {slots.map(slot => <option key={slot.start} value={slot.start}>{slotLabel(slot, slots)}</option>)}
        </select>
      </label>
    </div>
    {!current && <>
      {mode === 'demo' && <div><button className="outline" type="button" onClick={() => setClient(exampleClient)}>Popunite probnim podacima</button></div>}
      <ClientFields values={client} update={(key, value) => setClient(item => ({ ...item, [key]: value }))} errors={fields} prefix="admin-booking" />
    </>}
    <div className={styles.actions}>
      <button className="button" disabled={pending || !start}>{pending ? 'Čuvamo…' : current ? 'Pomerite termin' : 'Sačuvajte termin'}</button>
      <button className="outline" type="button" disabled={pending} onClick={cancel}>Zatvorite</button>
    </div>
  </form>;
}

export function ServiceEditor({ service, save, close }: { service?: Service; save: Action; close: () => void }) {
  const [issue, setIssue] = useState('');
  const [pending, setPending] = useState(false);
  return <form className={styles.form} onSubmit={async event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true); setIssue('');
    try { await save({ action: 'service', id: service?.id, name: data.get('name'), description: data.get('description'),
      price: Number(data.get('price')), duration: Number(data.get('duration')) }); }
    catch (error) { setIssue((error as RequestError).message); }
    finally { setPending(false); }
  }}>
    {issue && <p className="notice" role="alert">{issue}</p>}
    <label className="field">Naziv<input name="name" minLength={2} maxLength={100} required defaultValue={service?.name} /></label>
    <div className={styles.duo}>
      <label className="field">Cena (RSD)<input name="price" type="number" min="1" max="1000000" required defaultValue={service?.price} /></label>
      <label className="field">Trajanje (min)<input name="duration" type="number" min="1" max="1440" required defaultValue={service?.duration} /></label>
    </div>
    <label className="field">Opis (opciono)<textarea name="description" maxLength={260} defaultValue={service?.description} /></label>
    <FormActions cancel={close} pending={pending} />
  </form>;
}

export const timePattern = '(?:[01][0-9]|2[0-3]):[0-5][0-9]';
export function timeValue(text: string) {
  const [hours, minutes] = text.split(':').map(Number);
  return hours * 60 + minutes;
}
type IntervalDraft = { start: string; end: string };
const draft = (items: Interval[]) => items.map(item => ({ start: minutesLabel(item.start), end: minutesLabel(item.end) }));

function IntervalEditor({ items, update }: { items: IntervalDraft[]; update: (items: IntervalDraft[]) => void }) {
  return <div className={styles.intervals}>
    {items.map((item, index) => <div className={styles.intervalLine} key={index}>
      <label className="field">Od<input required pattern={timePattern} placeholder="10:00" value={item.start}
        onChange={event => update(items.map((value, i) => i === index ? { ...value, start: event.target.value } : value))} /></label>
      <label className="field">Do<input required pattern={timePattern + '|24:00'} placeholder="18:00" value={item.end}
        onChange={event => update(items.map((value, i) => i === index ? { ...value, end: event.target.value } : value))} /></label>
      <button className="outline" type="button" onClick={() => update(items.filter((_, i) => i !== index))}
        aria-label={'Uklonite interval ' + (index + 1)}>Uklonite</button>
    </div>)}
    <button className="outline" type="button" disabled={items.length >= 12} onClick={() => update([...items, { start: '', end: '' }])}>Dodajte interval</button>
  </div>;
}
const numbers = (items: IntervalDraft[]) => items.map(item => ({ start: timeValue(item.start), end: timeValue(item.end) }));
type HoursInput = Omit<Extract<Command, { action: 'weekly' }>, 'confirmed' | 'acknowledgedIds'>
  | Omit<Extract<Command, { action: 'exception' }>, 'confirmed' | 'acknowledgedIds'>;

export function HoursEditor({ data, today, save }: { data: Schedule; today: string; save: Action }) {
  const [baseline, setBaseline] = useState(data);
  const [weekly, setWeekly] = useState(() => data.weekly.map(draft));
  const [date, setDate] = useState(today);
  const [exception, setException] = useState(() => draft(data.exceptions[today] ?? []));
  const [closed, setClosed] = useState(!data.exceptions[today]?.length);
  const [issue, setIssue] = useState('');
  const [pending, setPending] = useState(false);
  const [success, setSuccess] = useState('');
  const [warning, setWarning] = useState<{ input: HoursInput; affected: { id: string; reference: string; start: string; serviceName: string }[] }>();
  const [latest, setLatest] = useState<Schedule>();
  function showException(items: Interval[] | undefined) {
    setException(draft(items ?? [])); setClosed(!items?.length);
  }
  function pick(value: string) {
    setDate(value); showException(baseline.exceptions[value]);
    setWarning(undefined);
    if (!latest) setIssue('');
  }
  function loadLatest(schedule: Schedule) {
    setBaseline(schedule); setWeekly(schedule.weekly.map(draft)); showException(schedule.exceptions[date]);
    setLatest(undefined); setIssue('');
  }
  async function submit(input: HoursInput, confirmed = false) {
    setPending(true); setIssue(''); setWarning(undefined); setSuccess('');
    try {
      await save({ ...input, confirmed, acknowledgedIds: confirmed ? warning?.affected.map(entry => entry.id) : undefined });
      if (input.action === 'weekly') {
        setBaseline(current => ({ ...current, weekly: input.weekly.map(normalizeIntervals) }));
      } else {
        const exceptions = { ...baseline.exceptions };
        if (input.intervals) exceptions[input.date] = normalizeIntervals(input.intervals);
        else delete exceptions[input.date];
        setBaseline({ ...baseline, exceptions });
        if (!input.intervals) showException(undefined);
      }
      setSuccess('Raspored je sačuvan.');
    }
    catch (error) {
      const problem = error as RequestError;
      setIssue(problem.message);
      if (problem.details.affected) setWarning({ input, affected: problem.details.affected as NonNullable<typeof warning>['affected'] });
      if (problem.details.schedule) setLatest(problem.details.schedule as Schedule);
    } finally { setPending(false); }
  }
  return <div className={styles.stack}>
    {issue && <div className="notice" role="alert">
      <p>{issue}</p>
      {latest && <button className="outline" type="button" onClick={() => loadLatest(latest)}>Učitajte važeći raspored</button>}
      {warning && <>
        <ul className={styles.noticeList}>{warning.affected.map(entry => <li key={entry.id}>{entry.serviceName} · {dateLabel(entry.start)} · {entry.reference}</li>)}</ul>
        <button className="button" type="button" disabled={pending} onClick={() => void submit(warning.input, true)}>Sačuvajte raspored i zadržite termine</button>
      </>}
    </div>}
    {success && <p className="notice" role="status">{success}</p>}
    <section className={styles.surface}>
      <h2>Nedeljni raspored</h2>
      <form className={styles.form} onSubmit={event => {
        event.preventDefault();
        if (!latest && !pending) void submit({ action: 'weekly', weekly: weekly.map(numbers), previous: baseline.weekly });
      }}>
        <p className={styles.subtle}>Vreme je po zoni Europe/Belgrade. Za završetak u ponoć unesite 24:00, a nastavak rada unesite u naredni dan.</p>
        <div className={styles.hours}>{weekly.map((items, index) => {
          const update = (value: IntervalDraft[]) => { setWeekly(weeks => weeks.map((item, i) => i === index ? value : item)); setWarning(undefined); };
          return <div className={styles.hoursRow} key={weekdays[index]}>
            <label className={styles.check}><input type="checkbox" checked={Boolean(items.length)} onChange={event => update(event.target.checked ? [{ start: '10:00', end: '18:00' }] : [])} />{weekdays[index]}</label>
            {items.length ? <IntervalEditor items={items} update={update} /> : <p className={styles.subtle}>Slobodan dan</p>}
          </div>;
        })}</div>
        <div><button className="button" disabled={pending || !!latest}>Sačuvajte nedeljni raspored</button></div>
      </form>
    </section>
    <section className={styles.surface}>
      <h2>Izuzeci po datumu</h2>
      <form className={styles.form} onSubmit={event => {
        event.preventDefault();
        if (!latest && !pending) void submit({ action: 'exception', date, intervals: closed ? [] : numbers(exception), previous: baseline.exceptions[date] ?? null });
      }}>
        <label className="field">Datum<input type="date" required value={date} disabled={pending} onChange={event => pick(event.target.value)} /></label>
        <label className={styles.check}><input type="checkbox" checked={closed} onChange={event => {
          setClosed(event.target.checked); setWarning(undefined);
          if (!event.target.checked && !exception.length) setException([{ start: '10:00', end: '18:00' }]);
        }} />Slobodan dan</label>
        {!closed && <IntervalEditor items={exception} update={value => { setException(value); setWarning(undefined); }} />}
        <div className={styles.actions}>
          <button className="button" disabled={pending || !!latest || (!closed && !exception.length)}>Sačuvajte izuzetak</button>
          {baseline.exceptions[date] && <button className="outline" type="button" disabled={pending || !!latest}
            onClick={() => void submit({ action: 'exception', date, intervals: null, previous: baseline.exceptions[date] })}>Vratite redovni raspored</button>}
        </div>
      </form>
      {!!Object.keys(baseline.exceptions).length && <ul className={styles.noticeList}>
        {Object.entries(baseline.exceptions).sort(([left], [right]) => left.localeCompare(right)).map(([key, items]) => <li key={key}><button className="text-link" type="button" disabled={pending} onClick={() => pick(key)}>{dateLabel(key)}</button>
          {' · ' + (items.length ? items.map(item => minutesLabel(item.start) + '–' + minutesLabel(item.end)).join(', ') : 'Slobodan dan')}</li>)}
      </ul>}
    </section>
  </div>;
}
