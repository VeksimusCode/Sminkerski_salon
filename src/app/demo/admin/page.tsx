import type { Metadata } from 'next';
import { Header } from '@/components/header';
import { Panel } from '@/components/admin/panel';
import { dateField } from '@/lib/validation';
import { today } from '@/lib/time';

export const metadata: Metadata = { title: 'Probni admin panel', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';
export default async function Demo({ searchParams }: { searchParams: Promise<{ datum?: string | string[] }> }) {
  const date = dateField.safeParse((await searchParams).datum);
  return <><Header compact /><Panel mode="demo" initialDate={date.success ? date.data : today()} /></>;
}
