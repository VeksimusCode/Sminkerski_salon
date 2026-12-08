'use client';

import { useRef, useState } from 'react';
import Image from 'next/image';
import { portraits } from '@/lib/photos';
import styles from './gallery.module.css';

export function Gallery() {
  const dialog = useRef<HTMLDialogElement>(null);
  const last = useRef<HTMLButtonElement | null>(null);
  const [index, setIndex] = useState(0);
  const active = portraits[index];
  const move = (by: number) => setIndex(value => (value + by + portraits.length) % portraits.length);
  return <>
    <div className={styles.grid}>
      {portraits.map((portrait, i) => <figure key={portrait.file} className={styles.frame}>
        <button type="button" aria-label={'Uvećajte fotografiju: ' + portrait.title} onClick={event => {
          last.current = event.currentTarget;
          setIndex(i);
          dialog.current?.showModal();
        }}>
          <Image src={'/photos/' + portrait.file + '.webp'} alt={portrait.alt} fill
            sizes={i % 3 === 0 ? '(max-width: 640px) 46vw, (max-width: 950px) 42vw, 35vw' : '(max-width: 640px) 46vw, 29vw'} />
          <span className={styles.plus} aria-hidden="true">+</span>
        </button>
        <figcaption>{portrait.title}</figcaption>
      </figure>)}
    </div>
    <dialog className={styles.modal} ref={dialog} aria-labelledby="portrait-title" onClose={() => last.current?.focus()}
      onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}
      onKeyDown={event => { if (event.key === 'ArrowLeft') move(-1); if (event.key === 'ArrowRight') move(1); }}>
      <div className={styles.modalBody}>
        <button type="button" className={'outline ' + styles.close} onClick={() => dialog.current?.close()}>Zatvorite</button>
        <Image src={'/photos/' + active.file + '.webp'} alt={active.alt} width={800} height={1000} sizes="(max-width: 640px) 88vw, 460px" />
        <div className={styles.modalControls}>
          <button className="outline" type="button" onClick={() => move(-1)} aria-label="Prethodna fotografija">‹</button>
          <span id="portrait-title" aria-live="polite">{active.title}</span>
          <button className="outline" type="button" onClick={() => move(1)} aria-label="Sledeća fotografija">›</button>
        </div>
      </div>
    </dialog>
  </>;
}
