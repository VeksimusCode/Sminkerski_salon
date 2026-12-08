import Link from 'next/link';
import { Brand } from './brand';
import { MobileNav } from './mobile-nav';
import styles from './header.module.css';

export function Header({ compact = false }: { compact?: boolean }) {
  return <header className={styles.header + (compact ? '' : ' ' + styles.sticky)}>
    <div className={'wrap ' + styles.inner}>
      <Brand />
      {compact ? <Link className={styles.back} href="/">Početna strana</Link> : <>
        <nav aria-label="Glavna navigacija" className={styles.nav}>
          <Link href="/#usluge">Usluge</Link><Link href="/#galerija">Galerija</Link><Link href="/#kontakt">Kontakt</Link>
        </nav>
        <Link className={'button ' + styles.cta} href="/zakazivanje">Zakažite termin</Link>
        <MobileNav />
      </>}
    </div>
  </header>;
}
