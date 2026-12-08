import type { Interval, Period } from './time';

export type Service = {
  id: string; slug: string; name: string; description: string; price: number; duration: number;
};

export type Client = { name: string; phone: string; email: string; note: string };

export type Summary = Period & {
  id: string; reference: string; name: string; price: number; duration: number;
};

export type Entry = Period & {
  id: string; kind: 'booking' | 'block'; status: 'active' | 'cancelled';
  serviceId: string | null; serviceName: string | null; price: number | null;
  duration: number | null; clientName: string | null; phone: string | null;
  email: string | null; note: string | null; reference: string | null;
};

export type Mail = {
  bookingId: string; audience: 'owner' | 'client';
  status: 'simulated' | 'unconfigured' | 'pending' | 'sent' | 'failed' | 'uncertain';
  subject: string; body: string;
  historical: boolean; retryable: boolean;
};

export type Schedule = { weekly: Interval[][]; exceptions: Record<string, Interval[]> };

export type PanelData = {
  services: Service[]; entries: Entry[]; schedule: Schedule; mail: Mail[]; today: string; emailEnabled: boolean;
};

export const exampleClient: Client = {
  name: 'Mila Primer', phone: '+381 00 000 000', email: 'mila@example.test', note: 'Probna rezervacija za portfolio.',
};
