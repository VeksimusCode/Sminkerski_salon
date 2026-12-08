'use client';

import { useRef } from 'react';
import { dateLabel, localDate, shift, today, weekdays } from '@/lib/time';
import styles from './booking.module.css';

export function DatePicker({ date, select, month, setMonth, from }: {
  date: string; select: (date: string) => void; month: string; setMonth: (date: string) => void; from: string;
}) {
  const picker = useRef<HTMLDivElement>(null);
  const display = localDate(month).startOf('month');
  const end = shift(from, 90);
  const monthStart = display.toISODate()!;
  const first = shift(monthStart, 1 - display.weekday);
  const previous = display.minus({ months: 1 }).toISODate()!;
  const next = display.plus({ months: 1 }).toISODate()!;
  const count = Math.ceil((display.weekday - 1 + display.daysInMonth!) / 7) * 7;
  const visuallyCurrent = date || today();
  return <div className={styles.picker} ref={picker}>
    <div className={styles.month}>
      <button type="button" className="outline" aria-label="Prethodni mesec" disabled={monthStart <= from}
        onClick={() => setMonth(previous)}>‹</button>
      <strong aria-live="polite">{dateLabel(monthStart, { month: 'long', year: 'numeric' })}</strong>
      <button type="button" className="outline" aria-label="Sledeći mesec" disabled={next > end}
        onClick={() => setMonth(next)}>›</button>
    </div>
    <div className={styles.dates} aria-label="Kalendar od ponedeljka do nedelje">
      {weekdays.map(day => <span key={day} title={day}>{day.slice(0, 3)}</span>)}
      {Array.from({ length: count }, (_, index) => {
        const value = shift(first, index);
        const disabled = value < from || value > end || localDate(value).month !== display.month;
        return <button type="button" key={value} data-date={value} disabled={disabled} aria-label={dateLabel(value)}
          aria-current={value === from ? 'date' : undefined} aria-pressed={value === date}
          data-current={value === visuallyCurrent} onClick={() => select(value)}
          onKeyDown={event => {
            const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
            const offset = offsets[event.key];
            if (!offset) return;
            event.preventDefault();
            const target = shift(value, offset);
            if (target < from || target > end) return;
            if (localDate(target).month !== display.month) setMonth(target);
            requestAnimationFrame(() => picker.current?.querySelector<HTMLButtonElement>('[data-date="' + target + '"]')?.focus());
          }}>{localDate(value).day}</button>;
      })}
    </div>
  </div>;
}
