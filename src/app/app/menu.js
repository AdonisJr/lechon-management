// The modules from the spec (the plan-ahead cooking schedule was dropped for live cooking). Ones not built yet open a page naming the ticket that adds them.
export const menu = [
  { label: 'Today', href: '/app', icon: 'home', ready: true },
  { label: 'Bookings', href: '/app/bookings', icon: 'bookings', ready: true, permission: 'bookings.manage' },
  { label: 'Customers', href: '/app/customers', icon: 'customers', ready: true, permission: 'customers.manage' },
  { label: 'Slaughterhouse', href: '/app/slaughterhouse', icon: 'slaughterhouse', ready: true, permission: 'slaughterhouse.manage' },
  { label: 'Preparation', href: '/app/preparation', icon: 'preparation', ready: true, permission: 'preparation.manage' },
  { label: 'Cooking', href: '/app/cooking', icon: 'cooking', ready: true, permission: 'cooking.manage' },
  { label: 'Pickup', href: '/app/pickup', icon: 'pickup', ready: true, permission: 'pickup.manage' },
  { label: 'Payments', href: '/app/payments', icon: 'payments', ready: true, permission: 'payments.record' }, // LCH-28 to LCH-30 still to come
  { label: 'Reports', href: '/app/reports', icon: 'reports', ticket: 'LCH-32 to LCH-35', permission: 'reports.view' },
  { label: 'Settings', href: '/app/settings', icon: 'settings', ready: true, permission: 'settings.manage' },
  { label: 'Users', href: '/app/users', icon: 'users', ready: true, permission: 'users.manage' },
];
