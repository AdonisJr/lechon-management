// The 12 modules from the spec. Ones not built yet open a page naming the ticket that adds them.
export const menu = [
  { label: 'Today', href: '/app', icon: 'home', ready: true },
  { label: 'Bookings', href: '/app/bookings', icon: 'bookings', ready: true, permission: 'bookings.manage' },
  { label: 'Customers', href: '/app/customers', icon: 'customers', ready: true, permission: 'customers.manage' },
  { label: 'Slaughterhouse', href: '/app/slaughterhouse', icon: 'slaughterhouse', ready: true, permission: 'slaughterhouse.manage' },
  { label: 'Preparation', href: '/app/preparation', icon: 'preparation', ready: true, permission: 'preparation.manage' },
  { label: 'Cooking schedule', href: '/app/schedule', icon: 'schedule', ready: true, permission: 'schedule.manage' },
  { label: 'Cooking now', href: '/app/cooking', icon: 'cooking', ticket: 'LCH-25' },
  { label: 'Pickup', href: '/app/pickup', icon: 'pickup', ticket: 'LCH-26' },
  { label: 'Payments', href: '/app/payments', icon: 'payments', ticket: 'LCH-27 to LCH-30' },
  { label: 'Reports', href: '/app/reports', icon: 'reports', ticket: 'LCH-32 to LCH-35' },
  { label: 'Settings', href: '/app/settings', icon: 'settings', ready: true, permission: 'settings.manage' },
  { label: 'Users', href: '/app/users', icon: 'users', ready: true, permission: 'users.manage' },
];
