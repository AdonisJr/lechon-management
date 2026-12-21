'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { logOutAction } from './actions';
import { version } from '@/lib/changelog';
import { roleLabel } from '@/lib/permissions';
import Brand from './Brand';
import Icon from './Icon';

/** Sidebar on wide screens; on phones and portrait tablets, a top bar whose Menu button opens the list. */
export default function Nav({ items, user }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const current = (href) => (href === '/app' ? path === '/app' : path.startsWith(href));
  const here = items.find((i) => current(i.href))?.label ?? ({ '/app/account': 'Account', '/app/whats-new': "What's new" }[path] ?? '');

  return (
    <nav aria-label="Main" className={open ? 'open' : ''}>
      <div className="topbar">
        <Brand />
        <span className="here">{here}</span>
        <button type="button" className="menu-btn" aria-expanded={open} aria-controls="menu-list" onClick={() => setOpen(!open)}>
          <Icon name={open ? 'close' : 'menu'} size={18} />{open ? 'Close' : 'Menu'}
        </button>
      </div>
      <div id="menu-list" className="menu">
        {items.map((i) => (
          <Link key={i.href} href={i.href} aria-current={current(i.href) ? 'page' : undefined} className={i.ready ? '' : 'soon'}>
            <Icon name={i.icon} />{i.label}
            {!i.ready && <span className="later">Soon<span className="sr-only">, not built yet</span></span>}
          </Link>
        ))}
        <div className="me"><b>{user.name}</b>{roleLabel(user.role)}</div>
        <Link href="/app/account" aria-current={path === '/app/account' ? 'page' : undefined}><Icon name="account" />Account</Link>
        <form action={logOutAction}><button><Icon name="logout" />Log out</button></form>
        <Link href="/app/whats-new" className="version" aria-current={path === '/app/whats-new' ? 'page' : undefined}>Version {version} · What&rsquo;s new</Link>
      </div>
    </nav>
  );
}
