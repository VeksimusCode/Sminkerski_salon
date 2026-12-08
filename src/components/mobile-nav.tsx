'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import styles from './header.module.css';

export function MobileNav() {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  return <div className={styles.mobile} onKeyDown={event => {
    if (open && event.key === 'Escape') {
      setOpen(false);
      toggle.current?.focus();
    }
  }}>
    <button className={styles.toggle} type="button" ref={toggle} aria-label="Meni" aria-expanded={open} aria-controls="mobile-nav" onClick={() => setOpen(!open)}>
      <span aria-hidden="true">{open ? '×' : '☰'}</span><span className={styles.toggleLabel}>Meni</span>
    </button>
    <nav id="mobile-nav" aria-label="Mobilna navigacija" hidden={!open} className={styles.menu}>
      {['Usluge', 'Galerija', 'Kontakt'].map(label => <Link key={label} href={'/#' + label.toLowerCase()} onClick={() => {
        setOpen(false);
        requestAnimationFrame(() => document.getElementById(label.toLowerCase())?.focus({ preventScroll: true }));
      }}>{label}</Link>)}
    </nav>
  </div>;
}
