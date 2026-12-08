import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Header } from '@/components/header';
import { Panel } from '@/components/admin/panel';
import { owner } from '@/server/auth';
import { today } from '@/lib/time';

export const metadata: Metadata = { title: 'Privatni admin panel', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';
export default async function Admin() {
  if (!(await owner())) redirect('/admin/prijava');
  return <><Header compact /><Panel mode="private" initialDate={today()} /></>;
}
