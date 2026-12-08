import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { Brand } from '@/components/brand';
import { Header } from '@/components/header';
import { Gallery } from '@/components/gallery';
import { GroupForm } from '@/components/group-form';
import { catalog, getDemo } from '@/server/workspaces';
import { money, today } from '@/lib/time';
import styles from './home.module.css';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = process.env.SITE_URL ? { alternates: { canonical: '/' } } : {};

const questions = [
  ['Kako da se pripremim za šminkanje?', 'Dođite sa čistom kožom, bez šminke. Ako koristite posebnu negu ili imate osetljivu kožu, recite nam pre termina. Možete poneti i fotografiju izgleda koji vam se dopada.'],
  ['Da li postoji probna šminka za mlade?', 'Da. Tokom probe od 90 minuta zajedno biramo tonove, intenzitet i finiš šminke za dan venčanja.'],
  ['Kako se dogovara šminkanje na adresi?', 'Za najmanje tri osobe pošaljite grupni upit sa datumom, brojem osoba i detaljima prilike. Raspored dogovaramo prema dostupnosti.'],
  ['Kako da otkažem termin?', 'Otvorite rezervaciju u probnom panelu i izaberite „Otkažite”.'],
];

const servicePhotos = new Map([
  ['dnevna-sminka', 'dnevna'],
  ['vecernja-sminka', 'vecernja'],
  ['sminka-za-fotografisanje', 'foto'],
  ['probna-sminka-za-mlade', 'proces'],
  ['sminka-za-mlade', 'mlade'],
]);

function contactChannels() {
  const instagram = process.env.SALON_INSTAGRAM?.trim();
  const phone = process.env.SALON_PHONE?.trim();
  const email = process.env.SALON_EMAIL?.trim();
  return [
    { name: 'Instagram', value: instagram && /^https:\/\/(?:www\.)?instagram\.com\/[A-Za-z0-9_.]+\/?$/.test(instagram) ? instagram : '', href: instagram },
    { name: 'Telefon', value: phone && /^\+?[0-9 ()-]{7,24}$/.test(phone) ? phone : '', href: 'tel:' + phone?.replace(/[^+\d]/g, '') },
    { name: 'E-mail', value: email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '', href: 'mailto:' + email },
  ];
}

export default async function Home() {
  const services = await getDemo(false).then(space => catalog(space?.id)).catch(() => null);
  const durations = services?.map(service => service.duration) ?? [];
  const minimum = Math.min(...durations);
  const maximum = Math.max(...durations);
  const timing = durations.length ? (minimum === maximum ? 'Termin traje ' + minimum + ' minuta. '
    : 'U zavisnosti od usluge, termin traje od ' + minimum + ' do ' + maximum + ' minuta. ') : '';
  const faq = [['Koliko traje termin?', timing + 'Trajanje je navedeno uz svaku uslugu i u sažetku pri zakazivanju.'], ...questions];
  const channels = contactChannels();
  return <>
    <Header />
    <main id="sadrzaj" className={styles.home}>
      <section className={styles.hero} aria-labelledby="hero-title">
        <div className={'wrap ' + styles.heroInner}>
          <div className={styles.heroCopy}>
            <p className={'label ' + styles.eyebrow}>Profesionalna šminka · Portfolio demo</p>
            <h1 id="hero-title">Šminka za<br className={styles.desktopBreak} /> trenutke koje<br className={styles.desktopBreak} /> ćete <em>pamtiti.</em></h1>
            <p className={styles.intro}>Od prirodnog dnevnog izgleda do šminke za venčanje, svaki detalj prilagođavamo vašim crtama i prilici.</p>
            <div className={styles.heroActions}>
              <Link className="button" href="/zakazivanje">Zakažite termin</Link>
              <a className="text-link" href="#usluge">Pogledajte usluge</a>
            </div>
          </div>
        </div>
        <figure className={styles.heroImage}>
          <Image src="/photos/studio.webp" alt="Stolica za šminkanje ispred lučnog ogledala, drvenog stola i četkica" width={1440} height={960}
            sizes="(max-width: 750px) 100vw, 65vw" preload />
        </figure>
      </section>
      <section id="usluge" tabIndex={-1} className={styles.services}>
        <div className="wrap">
          <div className={styles.sectionHead + ' ' + styles.servicesHeading}>
            <h2>Usluge i cene</h2>
            <p>Izaberite šminku prema prilici. Uz svaku uslugu su navedeni trajanje i cena termina u studiju.</p>
          </div>
          {(!services || !services.length) && <p className="notice">{services ? 'Trenutno nema aktivnih usluga.' : 'Ponuda trenutno nije dostupna. Pokušajte ponovo kasnije.'}</p>}
          <div className={styles.serviceGrid}>
            {services?.map(item => {
              const photo = servicePhotos.get(item.slug);
              return <article key={item.id} className={styles.serviceCard}>
                <div className={styles.serviceDetails}>
                  <div>
                    <h3>{item.name}</h3>
                    <p className={styles.duration}>{item.duration} min</p>
                    {item.description && <p className={styles.serviceDescription}>{item.description}</p>}
                  </div>
                  {photo && <div className={styles.servicePhoto}>
                    <Image src={'/photos/' + photo + '.webp'} alt="" fill sizes="(max-width: 750px) 76px, 106px" />
                  </div>}
                </div>
                <div className={styles.cardBottom}>
                  <p>{money(item.price)}</p>
                  <Link href={'/zakazivanje?usluga=' + encodeURIComponent(item.slug)} className={'outline ' + styles.serviceAction}
                    aria-label={'Zakažite: ' + item.name}>Zakažite</Link>
                </div>
              </article>;
            })}
            <article className={styles.groupCard}>
              <div><h3>Šminka za grupe</h3><p>Za grupu od najmanje tri osobe možemo doći na vašu adresu, prema dogovoru.</p></div>
              <a href="#kontakt" className={'outline ' + styles.serviceAction}>Pošaljite upit za grupu</a>
            </article>
          </div>
        </div>
      </section>
      <section id="galerija" tabIndex={-1} className={'wrap ' + styles.gallery}>
        <div className={styles.sectionHead}><h2>Galerija</h2><p>Od svežeg dnevnog tena do izraženijih akcenata za večernje i svečane prilike.</p></div>
        <Gallery />
      </section>
      <section id="o-studiju" className={styles.about} aria-labelledby="about-title">
        <div className={'wrap ' + styles.aboutGrid}>
          <Image src="/photos/proces.webp" width={1440} height={960} alt="Šminkerka tankom četkicom nanosi senku na zatvoreni kapak" sizes="(max-width: 750px) 92vw, 45vw" />
          <div>
            <p className={'label ' + styles.eyebrow}>O studiju</p>
            <h2 id="about-title">Stil koji vam <em>pristaje.</em></h2>
            <p>Termin počinjemo razgovorom o prilici, nijansama koje volite i tome kako se inače šminkate. Kožu pripremamo prema njenim potrebama, a intenzitet boje, teksturu i završni finiš dogovaramo sa vama.</p>
            <Link className="outline" href="/zakazivanje">Zakažite termin</Link>
          </div>
        </div>
      </section>
      <section className={'wrap ' + styles.faq} aria-labelledby="faq-title">
        <h2 id="faq-title">Česta pitanja</h2>
        <div>{faq.map(([q, a]) => <details key={q}><summary>{q}<span aria-hidden="true">+</span></summary><p>{a}</p></details>)}</div>
      </section>
      <section id="kontakt" tabIndex={-1} className={styles.contact}>
        <div className={'wrap ' + styles.contactGrid}>
          <div>
            <h2>Kontakt</h2>
            <p>Za grupu od najmanje tri osobe možemo da dogovorimo šminkanje na vašoj adresi. Pošaljite okvirni datum i broj osoba.</p>
            <GroupForm initialDate={today()} />
          </div>
          <dl>{channels.map(channel => <div key={channel.name}>
            <dt>{channel.name}</dt>
            <dd>{channel.value ? <a href={channel.href}>{channel.name === 'Instagram' ? '@' + channel.value.split('/').filter(Boolean).at(-1) : channel.value}</a>
              : 'Nije podešeno u demou'}</dd>
          </div>)}</dl>
        </div>
      </section>
    </main>
    <footer className={styles.footer}>
      <div className={'wrap ' + styles.footerGrid}>
        <Brand />
        <p>Portfolio demonstracija fiktivnog studija.</p>
        <Link href="/demo/admin">Isprobajte admin panel</Link>
      </div>
    </footer>
  </>;
}
