import { readEntry } from './calendar';
import { db, transact } from './db';
import { audiencesFor, deliveryEnabled, messageFor, prepareMail } from './mail-data';
import { lockSpace, type Space } from './workspaces';

export async function sendThroughResend(input: { to: string; from: string; subject: string; body: string; key: string }, apiKey: string, send = fetch) {
  try {
    const response = await send('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json', 'Idempotency-Key': input.key },
      body: JSON.stringify({ from: input.from, to: [input.to], subject: input.subject, text: input.body }),
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) return { status: response.status >= 500 || response.status === 409 ? 'uncertain' : 'failed', providerId: null };
    const data = await response.json() as { id?: string };
    return { status: data.id ? 'sent' : 'uncertain', providerId: data.id ?? null };
  } catch {
    return { status: 'uncertain', providerId: null };
  }
}

export async function notify(space: Space, bookingId: string, send = fetch) {
  const audiences = await transact(async sql => {
    await lockSpace(sql, space, false);
    const entry = await readEntry(sql, space, bookingId);
    if (entry.kind !== 'booking' || entry.status !== 'active') return [];
    await prepareMail(sql, space, entry);
    return audiencesFor(entry);
  });
  if (space.kind === 'demo' || !deliveryEnabled()) return 0;

  let attempts = 0;
  for (const audience of audiences) {
    const row = await transact(async sql => {
      await lockSpace(sql, space, false);
      const entry = await readEntry(sql, space, bookingId);
      if (entry.kind !== 'booking' || entry.status !== 'active') return;
      const recipient = audience === 'owner' ? process.env.SALON_NOTIFICATION_EMAIL : entry.email;
      if (!recipient) return;
      const current = messageFor(entry, audience);
      const { rows } = await sql.query<{ recipient: string; sender: string; subject: string; body: string }>(`
        update avelune.email_outcomes set status='pending',updated_at=clock_timestamp(),
          recipient=coalesce(recipient,$4),sender=coalesce(sender,$5),
          first_attempt_at=coalesce(first_attempt_at,clock_timestamp())
        where workspace_id=$1 and booking_id=$2 and audience=$3 and status not in ('sent','simulated')
          and subject=$6 and body=$7
          and (first_attempt_at is null or first_attempt_at > clock_timestamp()-interval '23 hours')
          and (status <> 'pending' or first_attempt_at is null or updated_at < clock_timestamp()-interval '30 seconds')
        returning recipient,sender,subject,body`,
      [space.id, bookingId, audience, recipient, process.env.EMAIL_FROM, current.subject, current.body]);
      return rows[0];
    });
    if (!row) continue;
    const outcome = await sendThroughResend({
      to: row.recipient, from: row.sender, subject: row.subject, body: row.body,
      key: 'avelune/' + bookingId + '/' + audience,
    }, process.env.RESEND_API_KEY!, send);
    await db().query(`update avelune.email_outcomes set status=$4,provider_id=$5,updated_at=clock_timestamp()
      where workspace_id=$1 and booking_id=$2 and audience=$3`,
      [space.id, bookingId, audience, outcome.status, outcome.providerId]);
    attempts++;
  }
  return attempts;
}
