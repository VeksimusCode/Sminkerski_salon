import type { Sql } from './db';
import { clock, dateLabel, localDate, money } from '../lib/time';
import type { Entry } from '../lib/types';
import type { Space } from './workspaces';

export type BookingMailEntry = Pick<Entry, 'id' | 'start' | 'end' | 'reference' | 'serviceName' | 'duration' | 'price' | 'clientName' | 'phone' | 'email' | 'note'>;
export const audiencesFor = (entry: BookingMailEntry) => entry.email ? (['owner', 'client'] as const) : (['owner'] as const);
export const deliveryEnabled = () => Boolean(process.env.ENABLE_EMAIL === 'true' && process.env.RESEND_API_KEY && process.env.EMAIL_FROM && process.env.SALON_NOTIFICATION_EMAIL);

export function messageFor(entry: BookingMailEntry, audience: 'owner' | 'client') {
  const date = localDate(entry.start).toISODate()!;
  const common = [
    'Referenca rezervacije: ' + entry.reference,
    'Datum: ' + dateLabel(date, { day: 'numeric', month: 'long', year: 'numeric' }),
    'Vreme: ' + clock(entry.start) + '–' + clock(entry.end) + ' (Europe/Belgrade)',
    'Usluga: ' + entry.serviceName,
    'Trajanje: ' + entry.duration + ' min',
    'Cena: ' + money(entry.price!),
  ];
  const details = audience === 'owner' ? [
    'Ime i prezime: ' + entry.clientName, 'Telefon: ' + entry.phone,
    ...(entry.email ? ['E-mail: ' + entry.email] : []), ...(entry.note ? ['Napomena: ' + entry.note] : []),
  ] : ['Za otkazivanje termina, kontaktirajte AVELUNE Studio.'];
  return {
    subject: (audience === 'owner' ? 'Nova rezervacija ' : 'Potvrda rezervacije ') + entry.reference,
    body: [...common, '', ...details].join('\n'),
  };
}

export async function prepareMail(sql: Sql, space: Space, entry: BookingMailEntry) {
  const enabled = space.kind === 'private' && deliveryEnabled();
  const status = space.kind === 'demo' ? 'simulated' : enabled ? 'pending' : 'unconfigured';
  for (const audience of audiencesFor(entry)) {
    const message = messageFor(entry, audience);
    const recipient = audience === 'owner' ? process.env.SALON_NOTIFICATION_EMAIL : entry.email;
    await sql.query(`insert into avelune.email_outcomes (workspace_id,booking_id,audience,status,subject,body,recipient,sender)
      values ($1,$2,$3,$4,$5,$6,$7,$8)
      on conflict (workspace_id,booking_id,audience) do update set subject=excluded.subject,body=excluded.body
      where email_outcomes.first_attempt_at is null`,
      [space.id, entry.id, audience, status, message.subject, message.body, enabled ? recipient : null, enabled ? process.env.EMAIL_FROM : null]);
  }
}
