import { Plus_Jakarta_Sans } from 'next/font/google';
import './house.css';

const font = Plus_Jakarta_Sans({ subsets: ['latin'], weight: ['400', '500', '600', '700', '800'], variable: '--font-body' });

export const metadata = { title: { default: 'Lechon House', template: '%s · Lechon House' } };

export default function HouseRoot({ children }) {
  return <div className={`house ${font.variable}`} style={{ '--font-display': 'var(--font-body)' }}>{children}</div>;
}
