'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { post, request, RequestError, startDemo } from '@/lib/client-api';
import { clock, dateLabel, localDate, money, slotLabel, type Period } from '@/lib/time';
import { exampleClient, type Service, type Summary } from '@/lib/types';
import { ClientFields, emptyClient } from './client-fields';
import { DatePicker } from './date-picker';
import styles from './booking.module.css';

const names = ['Usluga', 'Datum i vreme', 'Vaši podaci'];
type Offer = { services: Service[]; today: string };

export function Booking({ preferred, initialDate }: { preferred?: string; initialDate: string }) {
  const [step, setStep] = useState(1);
  const [offer, setOffer] = useState<Offer>();
  const [serviceId, setServiceId] = useState('');
  const [date, setDate] = useState('');
  const [month, setMonth] = useState(initialDate);
  const [slots, setSlots] = useState<Period[]>([]);
  const [slotsIssue, setSlotsIssue] = useState('');
  const [time, setTime] = useState<Period>();
  const [contact, setContact] = useState(emptyClient);
  const [result, setResult] = useState<Summary>();
  const [booting, setBooting] = useState(true);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [issue, setIssue] = useState('');
  const [expired, setExpired] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [epoch, setEpoch] = useState(0);
  const [revision, setRevision] = useState(0);
  const attempt = useRef<{ signature: string; key: string }>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const service = offer?.services.find(item => item.id === serviceId);
  const timeSummary = result ?? time;
  const summary = service || result ? <dl>
    <div><dt>Usluga</dt><dd>{result?.name ?? service?.name}</dd></div>
    <div><dt>Trajanje</dt><dd>{result?.duration ?? service?.duration} min</dd></div>
    {date && <div><dt>Datum</dt><dd>{dateLabel(date)}</dd></div>}
    {timeSummary && <div><dt>Vreme</dt><dd>{clock(timeSummary.start)}–{clock(timeSummary.end)}</dd></div>}
    <div><dt>Cena</dt><dd>{money((result?.price ?? service?.price)!)}</dd></div>
  </dl> : <p>Izaberite uslugu da biste videli detalje termina.</p>;

  useEffect(() => {
    let gone = false;
    const load = async () => {
      try {
        await startDemo(epoch > 0);
        const data = await request<Offer>('/api/booking');
        if (gone) return;
        setOffer(data); setMonth(data.today);
        setServiceId(data.services.find(item => item.slug === preferred)?.id ?? '');
        if (preferred && !data.services.some(item => item.slug === preferred)) {
          setIssue('Tražena usluga trenutno nije dostupna. Izaberite neku od aktivnih usluga.');
        }
      } catch (error) {
        if (gone) return;
        const failure = error as RequestError;
        setIssue(failure.message); setExpired(failure.status === 410);
      } finally {
        if (!gone) setBooting(false);
      }
    };
    void load();
    return () => { gone = true; };
  }, [preferred, epoch]);

  useEffect(() => {
    if (!date || !serviceId) return;
    const controller = new AbortController();
    const path = '/api/booking/slots?' + new URLSearchParams({ date, service: serviceId });
    const load = async () => {
      try {
        const current = await request<{ slots: Period[] }>(path, { signal: controller.signal });
        if (!controller.signal.aborted) setSlots(current.slots);
      } catch (error) {
        if (controller.signal.aborted) return;
        const failure = error as RequestError;
        if (failure.status === 410) {
          setIssue(failure.message);
          setExpired(true);
        } else if (failure.status === 404) {
          setIssue(failure.message);
          const active = await request<Offer>('/api/booking', { signal: controller.signal }).catch(() => null);
          if (controller.signal.aborted) return;
          if (active) setOffer(active);
          setServiceId(''); setDate(''); setSlots([]); setTime(undefined);
          setStep(1);
          requestAnimationFrame(() => heading.current?.focus());
        } else {
          setSlotsIssue(failure.message);
        }
      } finally { if (!controller.signal.aborted) setLoading(false); }
    };
    void load();
    return () => controller.abort();
  }, [date, serviceId, revision]);

  function go(next: number) {
    setStep(next);
    requestAnimationFrame(() => heading.current?.focus());
  }
  function getDate(next: string) {
    if (date === next) return;
    setIssue(''); setSlotsIssue('');
    setDate(next); setTime(undefined); setSlots([]); setLoading(true);
  }
  function chooseService(id: string) {
    if (id === serviceId) return;
    setServiceId(id); setDate(''); setTime(undefined); setSlots([]); setIssue(''); setSlotsIssue(''); setLoading(false);
  }
  function restart() {
    setExpired(false); setBooting(true); setIssue('');
    setOffer(undefined); chooseService(''); go(1); setEpoch(value => value + 1);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!service || !time || saving) return;
    setSaving(true); setIssue(''); setFields({});
    const base = { action: 'book', serviceId, start: time.start, price: service.price, duration: service.duration, ...contact };
    const signature = JSON.stringify(base);
    if (attempt.current?.signature !== signature) attempt.current = { signature, key: crypto.randomUUID() };
    try {
      const response = await post<{ booking: Summary }>('/api/booking', { ...base, key: attempt.current.key });
      setResult(response.booking);
      go(4);
    } catch (error) {
      const failure = error as RequestError;
      setIssue(failure.message); setFields(failure.fields ?? {}); setExpired(failure.status === 410);
      if (failure.status === 409) {
        if (failure.details.removed) {
          const data = await request<Offer>('/api/booking').catch(() => null);
          if (data) setOffer(data);
          setServiceId(''); setTime(undefined); setDate(''); setSlots([]); setLoading(false);
          go(1);
        } else if (failure.details.service) {
          const revised = failure.details.service as Service;
          setOffer(current => current && ({ ...current, services: current.services.map(item => item.id === revised.id ? revised : item) }));
          setTime(undefined); setSlots([]); setLoading(true); setRevision(value => value + 1);
          go(2);
        } else {
          setTime(undefined); setSlots([]); setLoading(true); setRevision(value => value + 1);
          go(2);
        }
      } else if (failure.status === 422) {
        const first = Object.keys(failure.fields)[0];
        requestAnimationFrame(() => document.getElementById('booking-' + first)?.focus());
      }
    } finally { setSaving(false); }
  }

  return <main id="sadrzaj" className={'wrap ' + styles.shell}>
    <div className={styles.title}>
      <p className="label">Probno zakazivanje</p>
      <h1>Zakažite termin</h1>
      <p>Za demonstraciju koristite ponuđeni primer ili unesite svoje testne podatke.</p>
    </div>
    <div className={styles.grid} data-step={step}>
      <section className={styles.surface} aria-labelledby="step-title">
        {step !== 4 && <ol className={styles.steps} aria-label="Koraci zakazivanja">
          {names.map((name, index) => <li key={name} aria-current={step === index + 1 ? 'step' : undefined}>
            <span>{index + 1}</span>{name}
          </li>)}
        </ol>}
        <h2 id="step-title" tabIndex={-1} ref={heading}>{['Izaberite uslugu', 'Izaberite datum i vreme', 'Unesite podatke i potvrdite', 'Probna rezervacija je potvrđena'][step - 1]}</h2>
        {issue && <p className="notice" role="alert">{issue}</p>}
        {expired || (!booting && !offer) ? <button type="button" className="button" onClick={restart}>
          {expired ? 'Pokrenite novu demonstraciju' : 'Pokušajte ponovo'}
        </button> : null}
        {booting && <p role="status">Učitavamo ponudu…</p>}
        {step === 1 && offer && !expired && <>
          {offer.services.length === 0 ? <p className="notice">Trenutno nema aktivnih usluga.</p> : <div className={styles.choices}>
            {offer.services.map(item => <label key={item.id} className={styles.choice}>
              <input type="radio" name="service" checked={item.id === serviceId} onChange={() => chooseService(item.id)} />
              <span>{item.name}<small>{item.duration} min</small></span>
              <strong>{money(item.price)}</strong>
            </label>)}
          </div>}
          <div className={styles.actions}><button type="button" className="button" disabled={!service} onClick={() => go(2)}>Nastavite</button></div>
        </>}
        {step === 2 && offer && !expired && <>
          <DatePicker date={date} select={getDate} month={month} setMonth={setMonth} from={offer.today} />
          {date && <div className={styles.timeOptions} aria-busy={loading}>
            <h3>Slobodna vremena za {dateLabel(date, { day: 'numeric', month: 'long' })}</h3>
            {loading ? <p role="status">Proveravamo termine…</p> : slotsIssue ? <>
              <p className="notice" role="alert">{slotsIssue}</p>
              <button type="button" className="outline" onClick={() => {
                setLoading(true); setSlotsIssue(''); setRevision(value => value + 1);
              }}>Osvežite termine</button>
            </> : slots.length ? <div className={styles.times}>
              {slots.map(slot => <button key={slot.start} type="button" className="outline" aria-pressed={slot.start === time?.start} onClick={() => setTime(slot)}>{slotLabel(slot, slots)}</button>)}
            </div> : <p className="notice" role="status">Za ovaj dan nema slobodnih termina. Izaberite drugi datum.</p>}
          </div>}
          <div className={styles.actions}>
            <button className="outline" type="button" onClick={() => go(1)}>Promenite uslugu</button>
            <button className="button" type="button" disabled={!time || loading || !!slotsIssue} onClick={() => go(3)}>Nastavite</button>
          </div>
        </>}
        {step === 3 && !expired && <form className={styles.form} onSubmit={submit}>
          <button className="outline" type="button" onClick={() => { setContact(exampleClient); setFields({}); }}>Popunite probnim podacima</button>
          <ClientFields values={contact} update={(field, value) => { setContact(item => ({ ...item, [field]: value })); setFields(item => ({ ...item, [field]: '' })); }}
            errors={fields} prefix="booking" />
          <section className={styles.summary + ' ' + styles.mobileSummary} aria-labelledby="mobile-summary">
            <h2 id="mobile-summary">Vaš termin</h2>
            {summary}
          </section>
          <div className={styles.actions}>
            <button className="outline" type="button" disabled={saving} onClick={() => go(2)}>Promenite datum ili vreme</button>
            <button className="button" disabled={saving}>{saving ? 'Čuvamo termin…' : 'Potvrdite probnu rezervaciju'}</button>
          </div>
        </form>}
        {result && <div className={styles.success} role="status">
          <p>Referenca rezervacije <strong>{result.reference}</strong></p>
          <p>Termin možete pomeriti ili otkazati u probnom panelu.</p>
          <Link href={'/demo/admin?datum=' + localDate(result.start).toISODate()} className="button">Otvorite probni admin panel</Link>
        </div>}
      </section>
      <aside className={styles.summary} aria-labelledby="summary-title">
        <h2 id="summary-title">Vaš termin</h2>
        {summary}
      </aside>
    </div>
  </main>;
}
