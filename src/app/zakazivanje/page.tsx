import type { Metadata } from 'next';
import { Booking } from '@/components/booking';
import { Header } from '@/components/header';
import { today } from '@/lib/time';

export const metadata: Metadata = {
  title: 'Zakažite termin',
  description: 'Izaberite uslugu, datum i vreme probnog termina u studiju AVELUNE.',
  ...(process.env.SITE_URL ? { alternates: { canonical: '/zakazivanje' } } : {}),
};
export const dynamic = 'force-dynamic';
export default async function BookingPage({ searchParams }: { searchParams: Promise<{ usluga?: string | string[] }> }) {
  const { usluga } = await searchParams;
  return <><Header compact /><Booking preferred={typeof usluga === 'string' ? usluga : undefined} initialDate={today()} /></>;
}
