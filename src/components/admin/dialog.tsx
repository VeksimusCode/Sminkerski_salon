'use client';

import { useEffect, useId, useRef } from 'react';
import styles from './admin.module.css';

export function Dialog({ title, close, children }: { title: string; close: () => void; children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const current = dialog.current;
    const previous = document.activeElement as HTMLElement | null;
    current?.showModal();
    return () => {
      current?.close();
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  return <dialog ref={dialog} className={styles.dialog} aria-labelledby={id}
    onCancel={event => { event.preventDefault(); close(); }}>
    <h2 id={id}>{title}</h2>
    {children}
  </dialog>;
}
