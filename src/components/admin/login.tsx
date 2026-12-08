'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { post, RequestError } from '@/lib/client-api';
import styles from './admin.module.css';

export function Login({ configured }: { configured: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [issue, setIssue] = useState('');
  return <main id="sadrzaj" className={'wrap ' + styles.login}>
    <h1>Prijava vlasnice</h1>
    {!configured ? <div className={styles.stack}>
      <p className="notice">Privatni nalog još nije podešen.</p>
      <Link href="/demo/admin" className="button">Isprobajte admin panel</Link>
    </div> : <form className={styles.form} onSubmit={async event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      setPending(true); setIssue('');
      try {
        await post('/api/auth/login', { email: data.get('email'), password: data.get('password') });
        router.replace('/admin'); router.refresh();
      } catch (error) { setIssue((error as RequestError).message); }
      finally { setPending(false); }
    }}>
      {issue && <p className="notice" role="alert">{issue}</p>}
      <label className="field">E-mail<input type="email" name="email" autoComplete="username" required /></label>
      <label className="field">Lozinka<input type="password" name="password" autoComplete="current-password" required /></label>
      <button className="button" disabled={pending}>{pending ? 'Prijavljujemo vas…' : 'Prijavite se'}</button>
    </form>}
  </main>;
}
