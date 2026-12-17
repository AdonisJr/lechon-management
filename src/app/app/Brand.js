import Link from 'next/link';
import Icon from './Icon';

export default function Brand({ href = '/app' }) {
  return (
    <Link href={href} className="brand">
      <span className="logo"><Icon name="cooking" size={20} /></span>
      Lechon House
    </Link>
  );
}
