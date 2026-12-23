// What each role may do. Admins can do everything.
const rolePermissions = {
  staff: new Set([
    'dashboard.view', 'customers.manage', 'bookings.manage', 'payments.record', 'slaughterhouse.manage',
    'preparation.manage', 'cooking.manage', 'pickup.manage', 'reports.view',
  ]),
  // Front desk takes bookings and money, and records the slaughterhouse: a LABOR customer has often already brought
  // the pig there and it is tagged when they come to book. Today, Bookings, Customers, Slaughterhouse and Payments.
  front_desk: new Set(['dashboard.view', 'customers.manage', 'bookings.manage', 'payments.record', 'slaughterhouse.manage']),
};
// Admin only: 'settings.manage', 'users.manage', 'bookings.cancel'.

/** Roles in the order the Users page offers them, with their names and what each one sees. */
export const roles = {
  staff: { label: 'Staff', sees: 'Everything except Settings and Users; cannot cancel bookings' },
  front_desk: { label: 'Front desk', sees: 'Today, Bookings, Customers, Slaughterhouse and Payments; takes deposits and payments, and records delivery and tags' },
  admin: { label: 'Admin', sees: 'Everything, including Settings, Users and cancelling bookings' },
};
export const roleLabel = (role) => roles[role]?.label ?? role;

export const can = (user, permission) =>
  Boolean(user) && (user.role === 'admin' || Boolean(rolePermissions[user.role]?.has(permission)));
