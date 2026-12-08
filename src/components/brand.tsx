import Link from 'next/link';
import styles from './header.module.css';

export function Brand() {
  return <Link className={styles.brand} href="/" aria-label="AVELUNE Makeup Studio – početna">
    <span>AVELUNE</span><small>MAKEUP STUDIO</small>
  </Link>;
}
