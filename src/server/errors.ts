import { NextResponse } from 'next/server';
import { ZodError } from 'zod';

export class AppError extends Error {
  constructor(readonly status: number, message: string, readonly details: Record<string, unknown> = {}) {
    super(message);
  }
}

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export function handle(error: unknown) {
  if (error instanceof AppError) return json({ message: error.message, details: error.details }, error.status);
  if (error instanceof ZodError) {
    const fields = Object.fromEntries(error.issues.map(issue => [issue.path.join('.'), issue.message]));
    return json({ message: 'Proverite unete podatke.', fields }, 422);
  }
  if ((error as { code?: string })?.code === '23P01') return json({ message: 'Vreme se preklapa sa drugim zauzećem.' }, 409);
  const code = (error as { code?: string })?.code;
  console.error('AVELUNE request failed', typeof code === 'string' && /^[A-Z0-9_]{1,40}$/.test(code) ? code : 'INTERNAL');
  return json({ message: 'Trenutno ne možemo da učitamo ili sačuvamo podatke. Pokušajte ponovo.' }, 503);
}

export function checkOrigin(req: Request) {
  const origin = req.headers.get('origin');
  const url = new URL(req.url);
  const configured = process.env.SITE_URL ? new URL(process.env.SITE_URL).origin : undefined;
  const host = req.headers.get('host');
  const forwarded = req.headers.get('x-forwarded-proto')?.split(',')[0].trim();
  const scheme = forwarded === 'https' || forwarded === 'http' ? forwarded + ':' : url.protocol;
  const received = host ? scheme + '//' + host : url.origin;
  if (!origin || (origin !== url.origin && origin !== received && origin !== configured) || req.headers.get('sec-fetch-site') === 'cross-site') {
    throw new AppError(403, 'Zahtev nije poslat sa stranice studija.');
  }
}

export async function body(req: Request): Promise<unknown> {
  if (!req.headers.get('content-type')?.startsWith('application/json') || Number(req.headers.get('content-length')) > 32_768) {
    throw new AppError(400, 'Format ili veličina zahteva nisu ispravni.');
  }
  const reader = req.body?.getReader();
  if (!reader) throw new AppError(400, 'Zahtev je prazan.');
  const decoder = new TextDecoder();
  let result = '';
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 32_768) {
      await reader.cancel();
      throw new AppError(413, 'Zahtev je prevelik.');
    }
    result += decoder.decode(value, { stream: true });
  }
  try {
    return JSON.parse(result + decoder.decode());
  } catch {
    throw new AppError(400, 'Zahtev nije čitljiv.');
  }
}
