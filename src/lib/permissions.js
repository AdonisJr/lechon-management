// What each role may do. Admins can do everything.
const rolePermissions = {
  staff: new Set([
    'dashboard.view', 'customers.manage', 'bookings.manage', 'payments.record', 'slaughterhouse.manage',
    'preparation.manage', 'cooking.manage', 'pickup.manage', 'reports.view',
  ]),
  // Front desk takes bookings and money: Today, Bookings, Customers and Payments only.
  front_desk: new Set(['dashboard.view', 'customers.manage', 'bookings.manage', 'payments.record']),
};
// Admin only: 'settings.manage', 'users.manage', 'bookings.cancel'.

/** Roles in the order the Users page offers them, with their names and what each one sees. */
export const roles = {
  staff: { label: 'Staff', sees: 'Everything except Settings and Users; cannot cancel bookings' },
  front_desk: { label: 'Front desk', sees: 'Today, Bookings, Customers and Payments; takes deposits and payments' },
  admin: { label: 'Admin', sees: 'Everything, including Settings, Users and cancelling bookings' },
};
export const roleLabel = (role) => roles[role]?.label ?? role;

export const can = (user, permission) =>
  Boolean(user) && (user.role === 'admin' || Boolean(rolePermissions[user.role]?.has(permission)));
