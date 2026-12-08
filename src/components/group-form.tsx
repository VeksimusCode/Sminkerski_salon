'use client';

import { useRef, useState } from 'react';
import { post, RequestError } from '@/lib/client-api';
import { GROUP_INQUIRY_DAYS, shift } from '@/lib/time';

export function GroupForm({ initialDate }: { initialDate: string }) {
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  return <>
    <button className="outline" ref={trigger} type="button" onClick={() => {
      setMessage(''); setError(false); dialog.current?.showModal();
    }}>Pošaljite upit za grupu</button>
    <dialog ref={dialog} onClose={() => trigger.current?.focus()} aria-labelledby="group-title">
      <form onSubmit={async event => {
        event.preventDefault();
        setPending(true); setError(false); setMessage('');
        const fields = new FormData(event.currentTarget);
        try {
          const result = await post<{ message: string }>('/api/group', {
            date: fields.get('date'), count: Number(fields.get('count')), note: fields.get('note'),
          });
          setMessage(result.message);
        } catch (caught) {
          setError(true);
          setMessage(caught instanceof RequestError ? caught.message : 'Pokušajte ponovo.');
        } finally { setPending(false); }
      }} style={{ display: 'grid', gap: '1rem' }}>
        <h2 id="group-title" style={{ fontSize: '2rem' }}>Probni upit za grupu</h2>
        <p>Za šminkanje na adresi unesite planirani datum i broj osoba. Koristite probne podatke.</p>
        <label className="field">Datum<input name="date" type="date" min={initialDate} max={shift(initialDate, GROUP_INQUIRY_DAYS)} required /></label>
        <label className="field">Broj osoba<input name="count" type="number" min="3" max="100" defaultValue="3" required /></label>
        <label className="field">Napomena (opciono)<textarea name="note" maxLength={500} /></label>
        {message && <p className="notice" role={error ? 'alert' : 'status'}>{message}</p>}
        <div style={{ display: 'flex', gap: '.6rem', flexWrap: 'wrap' }}>
          <button className="button" disabled={pending || (!!message && !error)}>{pending ? 'Obrada…' : 'Potvrdite probni upit'}</button>
          <button className="outline" type="button" onClick={() => dialog.current?.close()}>Zatvorite</button>
        </div>
      </form>
    </dialog>
  </>;
}
