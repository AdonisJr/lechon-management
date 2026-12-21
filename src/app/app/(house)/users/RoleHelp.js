import { roles } from '@/lib/permissions';

/** Under the role choice: what each role sees, so admins pick the right one. */
export default function RoleHelp() {
  return (
    <ul className="rolehelp muted small">
      {Object.entries(roles).map(([k, r]) => <li key={k}><b className="ink">{r.label}</b>: {r.sees}.</li>)}
    </ul>
  );
}
