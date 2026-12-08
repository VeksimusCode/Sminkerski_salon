import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { AppError } from './errors';

export const authConfigured = () => Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_PUBLISHABLE_KEY && process.env.SALON_OWNER_ID);
export async function auth() {
  if (!authConfigured()) throw new AppError(503, 'Privatna prijava još nije podešena.');
  const jar = await cookies();
  return createServerClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    cookieOptions: { httpOnly: true, secure: !!process.env.VERCEL || process.env.SITE_URL?.startsWith('https:'), sameSite: 'lax' },
    cookies: {
      getAll: () => jar.getAll(),
      setAll: items => {
        try { for (const item of items) jar.set(item.name, item.value, item.options); }
        catch { /* Server components read cookies. The private route proxy refreshes them. */ }
      },
    },
  });
}

export async function owner() {
  if (!authConfigured()) return null;
  const client = await auth();
  const { data } = await client.auth.getUser();
  const id = data.user?.id;
  return id && id === process.env.SALON_OWNER_ID ? id : null;
}
