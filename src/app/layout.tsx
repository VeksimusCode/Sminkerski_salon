import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.SITE_URL ?? 'http://localhost:3000'),
  title: { default: 'AVELUNE Studio | Profesionalna šminka', template: '%s | AVELUNE Studio' },
  description: 'Profesionalna šminka za venčanja, proslave i fotografisanja. Pogledajte usluge, cene i slobodne termine studija AVELUNE.',
  openGraph: {
    title: 'AVELUNE Studio | Profesionalna šminka',
    description: 'Šminka za trenutke koje ćete pamtiti. Pogledajte usluge, galeriju i slobodne termine.',
    locale: 'sr_RS', type: 'website', siteName: 'AVELUNE Studio',
    images: [{ url: '/avelune-og.jpg', width: 1200, height: 630, alt: 'Topao enterijer AVELUNE Makeup studija' }],
  },
  icons: { icon: '/icon.svg' },
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="sr-Latn"><body>
    <a className="skip button" href="#sadrzaj">Pređite na sadržaj</a>
    {children}
  </body></html>;
}
