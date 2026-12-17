// What staff may do. Admins can do everything.
const staff = new Set(['dashboard.view', 'customers.manage', 'bookings.manage', 'payments.record', 'slaughterhouse.manage', 'preparation.manage', 'cooking.manage', 'pickup.manage']);
// Admin only: 'settings.manage', 'users.manage', 'bookings.cancel'.

export const can = (user, permission) =>
  Boolean(user) && (user.role === 'admin' || (user.role === 'staff' && staff.has(permission)));
