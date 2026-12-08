import { after } from 'next/server';
import { z } from 'zod';
import { availability, execute, panel, publicCatalog, readEntry } from '@/server/calendar';
import { db } from '@/server/db';
import { auth, owner } from '@/server/auth';
import { checkOrigin, handle, json, body, AppError } from '@/server/errors';
import { enterDemo, getDemo, privateSpace, rate, setDemoCookie, type Space } from '@/server/workspaces';
import { notify } from '@/server/notifications';
import { deliveryEnabled } from '@/server/mail-data';
import { booking, command, dateField, groupFields } from '@/lib/validation';
import { GROUP_INQUIRY_DAYS, localDate, shift, today } from '@/lib/time';

type Context = { params: Promise<{ route: string[] }> };
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function getSpace(mode: string): Promise<Space> {
  if (mode === 'private') {
    const id = await owner();
    if (!id) throw new AppError(401, 'Prijavite se da biste otvorili privatni panel.');
    return privateSpace(id);
  }
  return (await getDemo(true))!;
}

export async function GET(req: Request, ctx: Context) {
  try {
    const path = (await ctx.params).route.join('/');
    const q = new URL(req.url).searchParams;
    if (path === 'booking') return json(await publicCatalog(await getSpace('demo')));
    if (['booking/slots', 'demo/slots', 'private/slots'].includes(path)) {
      const mode = path.split('/')[0];
      const admin = mode !== 'booking';
      const parser = z.object({ date: dateField, service: z.uuid().optional(), move: z.uuid().optional() });
      const input = parser.parse(Object.fromEntries(q));
      return json(await availability(await getSpace(mode), input.date, input.service ?? '', input.move, admin));
    }
    if (path === 'demo/panel' || path === 'private/panel') {
      const mode = path.split('/')[0];
      const parser = z.object({ from: dateField, to: dateField });
      const input = parser.parse(Object.fromEntries(q));
      return json(await panel(await getSpace(mode), input.from, input.to));
    }
    if (path === 'demo/panel/entry' || path === 'private/panel/entry') {
      const space = await getSpace(path.split('/')[0]);
      return json({ entry: await readEntry(db(), space, z.uuid().parse(q.get('id'))) });
    }
    throw new AppError(404, 'Stranica nije pronađena.');
  } catch (error) { return handle(error); }
}

export async function POST(req: Request, ctx: Context) {
  try {
    checkOrigin(req);
    const path = (await ctx.params).route.join('/');
    const input = await body(req);
    if (path === 'demo') {
      const { renew } = z.object({ renew: z.boolean().optional() }).parse(input);
      const token = await enterDemo(req, renew === true);
      const response = json({ today: today() });
      if (token) setDemoCookie(response, token, req);
      return response;
    }
    if (path === 'group') {
      await rate(req, 'group', 20, 20);
      const group = groupFields.parse(input);
      const current = today();
      if (group.date < current || group.date > shift(current, GROUP_INQUIRY_DAYS)) {
        throw new AppError(422, 'Izaberite datum u narednih godinu dana.');
      }
      return json({ message: 'Probni upit je popunjen. Poruka nije poslata.' });
    }
    if (path === 'auth/login') {
      const values = z.object({ email: z.email().max(254), password: z.string().min(1).max(512) }).parse(input);
      await rate(req, 'login', 10, 20);
      const client = await auth();
      const result = await client.auth.signInWithPassword(values);
      if (result.error || result.data.user?.id !== process.env.SALON_OWNER_ID) {
        if (!result.error) await client.auth.signOut({ scope: 'local' });
        throw new AppError(401, 'Proverite e-mail i lozinku vlasničkog naloga.');
      }
      return json({ ok: true });
    }
    if (path === 'auth/logout') {
      const client = await auth();
      await client.auth.signOut({ scope: 'local' });
      return json({ ok: true });
    }
    if (!['booking', 'demo/panel', 'private/panel'].includes(path)) throw new AppError(404, 'Stranica nije pronađena.');
    const admin = path !== 'booking';
    const space = await getSpace(path.split('/')[0]);
    const action = admin ? command.parse(input) : booking.parse(input);
    await rate(req, 'write', 85, 15, space.id);
    if (action.action === 'reset') await rate(req, 'reset', 5, 60, space.id);
    if (action.action === 'retryEmail') {
      if (space.kind !== 'private') throw new AppError(403, 'Slanje je dostupno samo u privatnom panelu.');
      if (!deliveryEnabled()) throw new AppError(409, 'Slanje mejla nije podešeno.');
      if (!await notify(space, action.id)) throw new AppError(409, 'Nema poruke spremne za ponovni pokušaj. Osvežite pregled mejla.');
      return json({ ok: true });
    }
    const result = await execute(space, action, admin);
    if (result.booking) {
      const id = result.booking.id;
      const prepare = async () => {
        try { await notify(space, id); }
        catch { console.error('AVELUNE email preparation unavailable'); }
      };
      if (space.kind === 'private' && deliveryEnabled()) after(prepare);
      return json({ ...result, date: localDate(result.booking.start).toISODate() });
    }
    return json(result);
  } catch (error) { return handle(error); }
}
