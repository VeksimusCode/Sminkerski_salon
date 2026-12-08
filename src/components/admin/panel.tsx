'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { post, request, RequestError, startDemo } from '@/lib/client-api';
import { clock, dateLabel, dayPeriod, localDate, money, overlaps, shift, today, weekday } from '@/lib/time';
import type { Entry, Mail, PanelData, Service } from '@/lib/types';
import { Dialog } from './dialog';
import { BookingEditor, FormActions, HoursEditor, ServiceEditor, timePattern, timeValue, type Action } from './editors';
import styles from './admin.module.css';

type Mode = 'demo' | 'private';
type Modal =
  | { type: 'booking'; entry?: Entry }
  | { type: 'block' }
  | { type: 'service'; service?: Service }
  | { type: 'entry'; entry: Entry }
  | { type: 'mail'; entry: Entry }
  | { type: 'confirm'; title: string; message: string; input: Record<string, unknown> };

const mailStatus: Record<Mail['status'], string> = {
  simulated: 'Simulirano', unconfigured: 'Slanje nije podešeno', pending: 'Slanje u toku',
  sent: 'Poslato', failed: 'Slanje nije uspelo', uncertain: 'Ishod slanja nije potvrđen',
};
const occupiedFor = (data: Entry[], date: string) => {
  const day = dayPeriod(date);
  return data.filter(entry => overlaps(Date.parse(entry.start), Date.parse(entry.end), Date.parse(day.start), Date.parse(day.end)));
};
function entryTime(entry: Pick<Entry, 'start' | 'end'>) {
  const finish = localDate(entry.end);
  const sameDay = localDate(entry.start).toISODate() === finish.toISODate();
  return clock(entry.start) + '–' + (sameDay ? clock(entry.end) : '24:00');
}

function EntryCard({ entry, actions }: { entry: Entry; actions: { label: string; run: () => void }[] }) {
  const blocked = entry.kind === 'block';
  return <article className={styles.card} data-kind={entry.kind}>
    <div><time dateTime={entry.start}>{entryTime(entry)}</time>
      <span className={styles.status}>{blocked ? 'Blokirano' : entry.status === 'active' ? 'Aktivno' : 'Otkazano'}</span></div>
    <div>
      <h3>{blocked ? 'Blokirano vreme' : entry.serviceName}</h3>
      {!blocked && <p>{entry.duration} min · {money(entry.price!)}<br />{entry.reference}</p>}
    </div>
    <div>
      {entry.clientName && <p><strong>{entry.clientName}</strong></p>}
      {entry.phone && <p>{entry.phone}</p>}
      {entry.email && <p>{entry.email}</p>}
      {entry.note && <p>{entry.note}</p>}
    </div>
    <div className={styles.actions}>{actions.map(action => <button key={action.label} type="button" className="outline" onClick={action.run}>{action.label}</button>)}</div>
  </article>;
}

function Confirm({ input, save, close, message }: { input: Record<string, unknown>; save: Action; close: () => void; message: string }) {
  const [pending, setPending] = useState(false);
  const [issue, setIssue] = useState('');
  return <form className={styles.form} onSubmit={async event => {
    event.preventDefault(); setPending(true); setIssue('');
    try { await save(input); } catch (error) { setIssue((error as RequestError).message); }
    finally { setPending(false); }
  }}>
    <p>{message}</p>
    {issue && <p className="notice" role="alert">{issue}</p>}
    <FormActions cancel={close} pending={pending} label="Potvrdite" />
  </form>;
}

function BlockEditor({ initialDate, earliest, save, close, inspect }: {
  initialDate: string; earliest: string; save: Action; close: () => void; inspect: (id: string) => Promise<void>;
}) {
  const [allDay, setAllDay] = useState(false);
  const [pending, setPending] = useState(false);
  const [issue, setIssue] = useState('');
  const [conflicts, setConflicts] = useState<Pick<Entry, 'id' | 'start' | 'end' | 'serviceName'>[]>([]);
  return <form className={styles.form} onSubmit={async event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true); setIssue(''); setConflicts([]);
    try {
      await save({ action: 'block', date: data.get('date'), allDay,
        start: allDay ? 0 : timeValue(String(data.get('start'))),
        end: allDay ? 1440 : timeValue(String(data.get('end'))), reason: data.get('reason') });
    } catch (error) {
      const problem = error as RequestError;
      setIssue(problem.message);
      if (problem.details.bookings) setConflicts(problem.details.bookings as typeof conflicts);
    } finally { setPending(false); }
  }}>
    {issue && <div className="notice" role="alert">
      <p>{issue}</p>
      {conflicts.map(entry => <button type="button" className="outline" key={entry.id}
        onClick={async () => {
          try { await inspect(entry.id); } catch (error) { setIssue((error as RequestError).message); }
        }}>Otvorite termin: {entry.serviceName}, {entryTime(entry)}</button>)}
    </div>}
    <label className="field">Datum<input name="date" type="date" required min={earliest} max={shift(earliest, 90)} defaultValue={initialDate < earliest ? earliest : initialDate} /></label>
    <label className={styles.check}><input type="checkbox" checked={allDay} onChange={event => setAllDay(event.target.checked)} />Ceo dan</label>
    {!allDay && <div className={styles.duo}>
      <label className="field">Od<input name="start" required pattern={timePattern} defaultValue="12:00" /></label>
      <label className="field">Do<input name="end" required pattern={timePattern + '|24:00'} defaultValue="13:00" /></label>
    </div>}
    <label className="field">Razlog (opciono)<input name="reason" maxLength={200} /></label>
    <FormActions cancel={close} pending={pending} label="Sačuvajte blokadu" />
  </form>;
}

function EmailPreview({ entry, mail, emailEnabled, save, close }: {
  entry: Entry; mail: Mail[]; emailEnabled: boolean; save: Action; close: () => void;
}) {
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  return <div className={styles.stack}>
    {mail.length ? mail.map(item => <article key={item.audience} className={styles.surface}>
      <p className={styles.subtle}>{item.audience === 'owner' ? 'Poruka vlasnici' : 'Potvrda klijentkinji'} · {mailStatus[item.status]}</p>
      {item.historical && <p className={styles.subtle}>Ova poruka sadrži ranije podatke o terminu.</p>}
      <p><strong>{item.subject}</strong></p>
      <pre className={styles.mail}>{item.body}</pre>
    </article>) : <p className="notice">Za ovaj termin nema pripremljenih poruka.</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    <div className={styles.actions}>
      {emailEnabled && entry.status === 'active' && (mail.length === 0 || mail.some(item => item.retryable)) && <button type="button" className="button" disabled={loading}
        onClick={async () => {
          setLoading(true); setNotice('');
          try { await save({ action: 'retryEmail', id: entry.id }); setNotice('Status poruka je osvežen.'); }
          catch (error) { setNotice((error as RequestError).message); }
          finally { setLoading(false); }
        }}>{loading ? 'Proveravamo…' : 'Pokušajte slanje'}</button>}
      <button type="button" className="outline" onClick={close}>Zatvorite</button>
    </div>
  </div>;
}

export function Panel({ mode, initialDate }: { mode: Mode; initialDate: string }) {
  const router = useRouter();
  const [date, setDate] = useState(initialDate);
  const [view, setView] = useState<'day' | 'week'>('day');
  const [section, setSection] = useState<'calendar' | 'services' | 'hours'>('calendar');
  const [showCancelled, setShowCancelled] = useState(false);
  const [data, setData] = useState<PanelData>();
  const [modal, setModal] = useState<Modal>();
  const [issue, setIssue] = useState('');
  const [success, setSuccess] = useState('');
  const [loadIssue, setLoadIssue] = useState('');
  const [expired, setExpired] = useState(false);
  const [reload, refresh] = useState(0);
  const [ready, setReady] = useState(mode === 'private');
  const [busy, setBusy] = useState(true);
  const earliest = data?.today ?? today();
  const from = view === 'day' ? date : shift(date, 1 - weekday(date));
  const through = view === 'day' ? date : shift(from, 6);
  const endpoint = '/api/' + mode + '/panel';

  useEffect(() => {
    if (ready || mode === 'private') return;
    let active = true;
    const load = async () => {
      try {
        await startDemo(reload > 0);
        if (active) setReady(true);
      } catch (error) {
        if (!active) return;
        const failure = error as RequestError;
        setLoadIssue(failure.message); setExpired(failure.status === 410); setBusy(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [mode, ready, reload]);

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        const loaded = await request<PanelData>(endpoint + '?' + new URLSearchParams({ from, to: through }), { signal: controller.signal });
        if (!controller.signal.aborted) {
          setData(loaded);
          setLoadIssue('');
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        const failure = error as RequestError;
        setLoadIssue(failure.message); setExpired(failure.status === 410);
        if (failure.status === 401 && mode === 'private') router.replace('/admin/prijava');
      } finally { if (!controller.signal.aborted) setBusy(false); }
    };
    void load();
    return () => controller.abort();
  }, [endpoint, from, mode, ready, reload, router, through]);

  const close = () => setModal(undefined);
  function reloadPanel() { setBusy(true); refresh(value => value + 1); }
  const save: Action = async input => {
    try {
      const result = await post<{ date?: string }>(endpoint, input);
      if (result.date) setDate(result.date);
      if (input.action !== 'retryEmail') setSuccess(input.action === 'reset' ? 'Demo je resetovan.' : 'Izmene su sačuvane.');
      setIssue('');
      if (input.action !== 'retryEmail') close();
      reloadPanel();
    } catch (error) {
      if ((error as RequestError).status === 410) { setExpired(true); setIssue((error as RequestError).message); close(); }
      throw error;
    }
  };
  function go(next: string) {
    if (!next || !localDate(next).isValid || next === date) return;
    if (view === 'day' || shift(next, 1 - weekday(next)) !== from) setBusy(true);
    setDate(next); setIssue('');
  }
  function confirm(title: string, message: string, input: Record<string, unknown>) {
    setModal({ type: 'confirm', title, message, input });
  }
  const actions = (entry: Entry) => entry.kind === 'block' ? [{
    label: 'Uklonite blokadu', run: () => confirm('Uklonite blokadu', 'Vreme će ponovo biti dostupno prema radnom rasporedu.', { action: 'unblock', id: entry.id }),
  }] : [
    ...(entry.status === 'active' ? [
      { label: 'Pomerite', run: () => setModal({ type: 'booking', entry }) },
      { label: 'Otkažite', run: () => confirm('Otkažite termin', 'Termin će ostati u istoriji, a njegovo vreme će se osloboditi.', { action: 'cancel', id: entry.id }) },
    ] : []),
    { label: 'Pregled mejla', run: () => setModal({ type: 'mail', entry }) },
    { label: 'Trajno izbrišite', run: () => confirm('Trajno izbrišite termin', 'Potvrdite brisanje rezervacije i povezanih poruka.', { action: 'delete', id: entry.id }) },
  ];
  const visible = data?.entries.filter(item => showCancelled || item.status !== 'cancelled') ?? [];
  const days = Array.from({ length: 7 }, (_, i) => shift(from, i));
  const cards = (day: string) => {
    const entries = occupiedFor(visible, day);
    return entries.length ? <div className={styles.cards}>{entries.map(entry => <EntryCard key={entry.id} entry={entry} actions={actions(entry)} />)}</div>
      : <p className="notice">Za ovaj dan nema zapisa.</p>;
  };
  return <main id="sadrzaj" className={'wrap ' + styles.shell}>
    <div className={styles.top}>
      <div><p className="label">{mode === 'demo' ? 'Portfolio demonstracija' : 'Privatni pristup'}</p><h1>{mode === 'demo' ? 'Probni admin panel' : 'Admin panel'}</h1></div>
      <div className={styles.actions}>
        {mode === 'demo' ? <button type="button" className="outline" disabled={!data || busy || !!loadIssue || expired} onClick={() =>
          confirm('Resetujte demo', 'Probni podaci u ovoj sesiji biće zamenjeni početnim podacima.', { action: 'reset' })}>Resetujte demo</button>
          : <button type="button" className="outline" onClick={async () => {
            try { await post('/api/auth/logout', {}); router.replace('/admin/prijava'); router.refresh(); }
            catch (error) { setIssue((error as RequestError).message); }
          }}>Odjavite se</button>}
      </div>
    </div>
    <nav className={styles.tabs} aria-label="Odeljci panela">
      <button type="button" aria-pressed={section === 'calendar'} onClick={() => setSection('calendar')}>Termini</button>
      <button type="button" aria-pressed={section === 'services'} onClick={() => setSection('services')}>Usluge</button>
      <button type="button" aria-pressed={section === 'hours'} onClick={() => setSection('hours')}>Radno vreme</button>
    </nav>
    {issue && <p className="notice" role="alert">{issue}</p>}
    {success && <p className="notice" role="status">{success}</p>}
    {loadIssue && <p className="notice" role="alert">{loadIssue}</p>}
    {expired ? <button className="button" type="button" onClick={() => {
      setExpired(false); setReady(false); setData(undefined); setIssue(''); setLoadIssue(''); reloadPanel();
    }}>Pokrenite novu demonstraciju</button> : loadIssue && <button type="button" className="outline" disabled={busy} onClick={reloadPanel}>Pokušajte ponovo</button>}
    {!expired && section === 'calendar' && <>
      <div className={styles.tools}>
        <div className={styles.actions}>
          <button className={'outline ' + styles.arrow} type="button" aria-label={view === 'day' ? 'Prethodni dan' : 'Prethodna nedelja'} onClick={() => go(shift(date, view === 'day' ? -1 : -7))}>‹</button>
          <button className="outline" type="button" onClick={() => go(earliest)}>Danas</button>
          <button className={'outline ' + styles.arrow} type="button" aria-label={view === 'day' ? 'Sledeći dan' : 'Sledeća nedelja'} onClick={() => go(shift(date, view === 'day' ? 1 : 7))}>›</button>
          <h2 aria-live="polite">{view === 'day' ? dateLabel(date) : dateLabel(from, { day: 'numeric', month: 'short' }) + ' – ' + dateLabel(through, { day: 'numeric', month: 'long' })}</h2>
        </div>
        <div className={styles.actions}>
          <button className="button" disabled={!data || busy || !!loadIssue} type="button" onClick={() => setModal({ type: 'booking' })}>Dodajte termin</button>
          <button className="outline" disabled={!data || busy || !!loadIssue} type="button" onClick={() => setModal({ type: 'block' })}>Blokirajte vreme</button>
        </div>
      </div>
      <div className={styles.tools}>
        <div className={styles.actions}>
          <button className={view === 'day' ? 'button' : 'outline'} aria-pressed={view === 'day'} type="button" onClick={() => { if (view !== 'day') setBusy(true); setView('day'); }}>Dan</button>
          <button className={view === 'week' ? 'button' : 'outline'} aria-pressed={view === 'week'} type="button" onClick={() => { if (view !== 'week') setBusy(true); setView('week'); }}>Nedelja</button>
          <label className={styles.check}><input type="checkbox" checked={showCancelled} onChange={event => setShowCancelled(event.target.checked)} />Prikažite otkazane</label>
        </div>
        <label className="field">Pređite na datum<input type="date" value={date} onChange={event => go(event.target.value)} /></label>
      </div>
      {busy ? <p className="notice" role="status">Učitavamo kalendar…</p> : !loadIssue && data && (view === 'day' ? cards(date) : <>
        <div className={styles.week}>{days.map(day => <div key={day}>
          <h3>{dateLabel(day, { weekday: 'short', day: 'numeric', month: 'short' })}</h3>
          {occupiedFor(visible, day).map(entry => <button type="button" key={entry.id} data-status={entry.status} onClick={() => setModal({ type: 'entry', entry })}>
            <strong>{entryTime(entry)}</strong><br />{entry.serviceName ?? 'Blokirano'}
            <small>{entry.kind === 'block' ? 'Blokirano' : entry.status === 'active' ? 'Aktivno' : 'Otkazano'}</small>
          </button>)}
        </div>)}</div>
        <div className={styles.mobileWeek}>{days.map(day => <section key={day}><h3>{dateLabel(day)}</h3>{cards(day)}</section>)}</div>
      </>)}
    </>}
    {data && !expired && !loadIssue && section === 'services' && <section className={styles.stack} aria-labelledby="services-title">
      <div className={styles.tools}><h2 id="services-title">Ponuda usluga</h2>
        <button type="button" className="button" onClick={() => setModal({ type: 'service' })}>Dodajte uslugu</button></div>
      <div className={styles.serviceList}>{data.services.map(service => <article key={service.id}>
        <div><h3>{service.name}</h3><p>{service.duration} min · {money(service.price)}</p>{service.description && <p>{service.description}</p>}</div>
        <div className={styles.actions}>
          <button type="button" className="outline" onClick={() => setModal({ type: 'service', service })} aria-label={'Izmenite: ' + service.name}>Izmenite</button>
          <button type="button" className="outline" onClick={() => confirm('Uklonite uslugu', 'Usluga će biti uklonjena iz ponude. Postojeće rezervacije zadržavaju podatke o usluzi.',
            { action: 'removeService', id: service.id })} aria-label={'Uklonite: ' + service.name}>Uklonite</button>
        </div>
      </article>)}</div>
      {!data.services.length && <p className="notice">U ponudi nema aktivnih usluga.</p>}
    </section>}
    {data && !expired && !loadIssue && section === 'hours' && <HoursEditor data={data.schedule} today={data.today} save={save} />}
    {modal && data && !expired && <Dialog key={modal.type} title={
      modal.type === 'confirm' ? modal.title : modal.type === 'block' ? 'Blokirajte vreme' :
        modal.type === 'service' ? modal.service ? 'Izmenite uslugu' : 'Dodajte uslugu' :
          modal.type === 'booking' ? modal.entry ? 'Pomerite termin' : 'Dodajte termin' :
            modal.type === 'mail' ? 'Pregled mejla' : 'Detalji termina'
    } close={close}>
      {modal.type === 'confirm' && <Confirm input={modal.input} message={modal.message} save={save} close={close} />}
      {modal.type === 'booking' && <BookingEditor current={modal.entry} services={data.services} initialDate={modal.entry ? localDate(modal.entry.start).toISODate()! : date}
        today={earliest} mode={mode} cancel={close} done={next => { setDate(next); close(); setSuccess('Termin je sačuvan.'); reloadPanel(); }} />}
      {modal.type === 'block' && <BlockEditor initialDate={date} earliest={earliest} save={save} close={close}
        inspect={async id => {
          const entry = data.entries.find(item => item.id === id);
          if (entry) { setModal({ type: 'entry', entry }); return; }
          const current = await request<{ entry: Entry }>(endpoint + '/entry?id=' + encodeURIComponent(id));
          setModal({ type: 'entry', entry: current.entry });
        }} />}
      {modal.type === 'service' && <ServiceEditor service={modal.service} save={save} close={close} />}
      {modal.type === 'entry' && <EntryCard entry={modal.entry} actions={actions(modal.entry)} />}
      {modal.type === 'entry' && <button type="button" className="outline" onClick={close}>Zatvorite</button>}
      {modal.type === 'mail' && <EmailPreview entry={modal.entry} mail={data.mail.filter(item => item.bookingId === modal.entry.id)}
        emailEnabled={data.emailEnabled} save={save} close={close} />}
    </Dialog>}
  </main>;
}
