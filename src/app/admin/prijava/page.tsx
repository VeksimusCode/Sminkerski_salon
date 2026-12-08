import type { Metadata } from 'next';
import { Header } from '@/components/header';
import { Login } from '@/components/admin/login';
import { authConfigured } from '@/server/auth';

export const metadata: Metadata = { title: 'Prijava vlasnice', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';
export default function LoginPage() {
  return <><Header compact /><Login configured={authConfigured()} /></>;
}
