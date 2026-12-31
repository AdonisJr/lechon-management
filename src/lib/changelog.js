// Releases, newest first. The first entry is the app's version: package.json must match it (tests check).
// Versions follow MAJOR.MINOR.PATCH from 1.0.0: a new feature raises MINOR (1.0.0 to 1.1.0), a fix raises
// PATCH (1.0.0 to 1.0.1). When a new version reaches master, GitHub tags it and publishes a release with these notes.
// Written for the people using the app, in plain words. Dates are Manila days. The 0.x entries are the work before 1.0.0.

export const changelog = [
  {
    version: '1.6.1',
    date: '2026-12-31',
    title: 'Add or fix a tag later, and tags on cooking slots',
    changes: [
      'Booking page: each animal that went to the slaughterhouse has Add tag (or Fix tag), at any step, even while cooking. Its step stays the same, and the change is logged with who made it.',
      'Cooking: each animal in a slot shows its tag next to the pickup time.',
    ],
  },
  {
    version: '1.6.0',
    date: '2026-12-31',
    title: 'Book before the kilos and price are known',
    changes: [
      'New booking: kilos and price can be left blank, such as a LABOR pig not weighed yet. The tag can still be typed, so it is saved as at the slaughterhouse with its mark.',
      'Bookings left without a price show "No kilos and price yet" on the item and "No price yet" instead of a payment status, on the booking and in the bookings list. Fill them in on Change booking: for LABOR by weight, typing the kilos works out the price.',
      'The receipt shows "Kilos and price to follow" for those items.',
      'Pickup asks to confirm before releasing an animal that still has no price.',
    ],
  },
  {
    version: '1.5.0',
    date: '2026-12-30',
    title: 'Walk-ins, faster cooking and pickup, product filters',
    changes: [
      'New booking: each item has Starts at. Normal, Already slaughtered (waits for preparation) or Ready to cook (goes straight to Cooking), for customers who arrive with their pig. Every whole pig has a Tag box: with Normal and a tag, it is saved as already delivered to the slaughterhouse.',
      'Booking page: Move ahead on each animal puts it at a later step: retrieved and waiting for preparation, prepared and ready to cook, or ready for pickup. The steps it skips are kept in its history.',
      'Cooking: each free slot has a search box. Type a customer, tag, code or kilos and pick prepared animals from the dropdown, then Put them in the slot. The Ready to cook list has a search box and scrolls in its own box.',
      'Finish cooking makes the animals ready for pickup straight away. Not ready yet still puts one back if it needs more work. The Ready for pickup list has a search box and scrolls.',
      'Pickup searches as you type, and also finds a product or kilos.',
      'Slaughterhouse, Cooking and Pickup can be filtered by product, such as Lechon or Belly, and printed lists follow the filter.',
    ],
  },
  {
    version: '1.4.2',
    date: '2026-12-24',
    title: 'Shorter slaughterhouse and preparation steps',
    changes: [
      'Slaughterhouse: after Mark delivered, the next button is Mark retrieved. Record tag, Mark slaughtered and Ready to retrieve are gone. The tag can be typed when delivering, or when retrieving if it was not known yet.',
      'Preparation: animals wait after they are retrieved, then Mark prepared makes them ready for a cooking slot. Start preparing and the Preparing tab are gone.',
      'Animals already partway through the old steps move on with the same buttons.',
    ],
  },
  {
    version: '1.4.1',
    date: '2026-12-24',
    title: 'Simpler customer box on New booking',
    changes: [
      'New booking shows the customer name and phone straight away. Typing 3 or more letters of a name or phone opens a dropdown of customers already on file: tap one to use them, or keep typing to add a new customer with the booking.',
    ],
  },
  {
    version: '1.4.0',
    date: '2026-12-23',
    title: 'LABOR price by weight, discounts and extra charges',
    changes: [
      'For a Whole pig on LABOR, typing the kilos fills in the price: ₱900 up to 25 kg, then ₱35 per kilo above that (26 kg is ₱910). The price can still be changed by hand. Admins can change these rates in Settings, and choose which products are priced this way.',
      'A booking can have a discount: one fixed peso amount off the whole booking. It cannot be more than the booking costs.',
      'A booking can have extra charges, such as cooking the intestines, for both ORDER and LABOR. They can be added or removed later on Change booking.',
      'Totals and balances everywhere include extras and the discount. The booking page, receipt, timeline, bookings list, customer page, Pickup and printed lists show them.',
      'Front desk can now use the Slaughterhouse page, to record delivery and tags when LABOR customers book after bringing their pig.',
    ],
  },
  {
    version: '1.3.0',
    date: '2026-12-22',
    title: 'Booking timeline, pickup time filters and printed lists',
    changes: [
      'The booking page has a Timeline: everything that happened, in order, with the time and who did it. It covers payments, the slaughterhouse, preparing, each cooking round and move, ready for pickup, and collected, with the photo of who collected.',
      'Recently cooked on the Cooking page shows each animal\'s whole cooking: every slot, start and finish, a move to another slot, and the first round when it was cooked again.',
      'The Pickup page can show another day (Yesterday, Today, Tomorrow or any date), and search by customer, phone, booking number, animal code or tag.',
      'The Payments page shows the photo of who collected each booking.',
      'Bookings, Slaughterhouse, Preparation, Cooking and Pickup can be narrowed by pickup time, for example 6 PM onwards, or 6 PM to 8 PM.',
      'Print list on those pages prints what is shown: customer, pickup time, booking number, balance, and each animal with its code, tag, kilos and status. It fits a small Bluetooth receipt printer as well as A4.',
    ],
  },
  {
    version: '1.2.0',
    date: '2026-12-21',
    title: 'One line per animal, and a Front desk role',
    changes: [
      'Bookings no longer have a quantity: each line is one animal or item with its own kilos, price and ORDER or LABOR. Tap Copy on a line to add another one just like it.',
      'The booking page shows the animal code on each line. Receipts and summaries still count alike items together, for example "3 × Chicken ORDER".',
      'New Front desk role for people who take bookings: they see Today, Bookings, Customers and Payments, and can take deposits and payments. Admins choose each person\'s role on the Users page.',
    ],
  },
  {
    version: '1.1.0',
    date: '2026-12-21',
    title: 'Photo at pickup, and kilos on every list',
    changes: [
      'When releasing animals on the Pickup page, you can take a photo of whoever collects them, to keep track of who picked up. It is optional and works whether or not the booking is paid.',
      'A photo can also be added later from Collected today. The booking page shows each animal\'s photos; tap one to see it full size, or remove a wrong one.',
      'Every list that shows animals now says ORDER or LABOR, with the kilos when booked by weight, for example "LABOR · 12.5 kg". This includes Today, Bookings, customers, Slaughterhouse, Cooking and Pickup.',
      'Cooking slots stay in the same place on the board instead of moving around when they start or finish.',
    ],
  },
  {
    version: '1.0.2',
    date: '2026-12-20',
    title: 'Bookings list in pages',
    changes: [
      'Saving a new booking goes back to the bookings list, which says the booking was saved and links to it.',
      'The bookings list shows 20 bookings per page, with Previous, Next and page numbers. Choose 50 or 100 per page to see more at once.',
    ],
  },
  {
    version: '1.0.1',
    date: '2026-12-18',
    title: 'Pages open right away',
    changes: [
      'Opening a page responds at once with a loading placeholder, instead of the old page staying on screen until the new one is ready.',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-12-18',
    title: 'First release',
    changes: [
      'Bookings, customers and payments, with each animal tracked on its own from booking to pickup.',
      'Slaughterhouse, Preparation, Cooking and Pickup boards for each step of the work.',
      'Payments page with totals per method.',
      'The menu shows the app version. Tap it to see what changed in each release.',
    ],
  },
  {
    version: '0.6.0',
    date: '2026-12-18',
    title: 'Payments',
    changes: [
      'New Payments page: every payment for a day, a week, a month or any dates, with totals per method (cash, GCash and others).',
      'Filter payments by method or kind, or search by booking number, customer or reference.',
      'Take a payment on the pickup card, without opening the booking.',
      'A command for clearing test data before the business starts using the app (npm run db:reset).',
    ],
  },
  {
    version: '0.5.0',
    date: '2026-12-18',
    title: 'Pickup',
    changes: [
      'New Pickup page: release cooked animals to customers one by one, with who collected them.',
      'Bookings become Partially completed, then Completed, as their animals are collected.',
      'Releasing while money is still owed asks to confirm first.',
      'Record that the customer was told their order is ready.',
      'Cooking: mark one animal done before the others, and move an animal to another slot, waiting or cooking.',
      'Cooked animals wait under "Preparing for pickup", then are marked ready, or cooked again if they need more time.',
    ],
  },
  {
    version: '0.4.0',
    date: '2026-12-18',
    title: 'Preparation and cooking',
    changes: [
      'Preparation board: waiting, preparing and prepared, ordered by when cooking must start.',
      'Cooking slots in Settings, each holding a set number of animals.',
      'Cooking page: put prepared animals in a slot, start and finish, with a live timer and history per slot and per booking.',
    ],
  },
  {
    version: '0.3.0',
    date: '2026-12-17',
    title: 'New system at the main address',
    changes: [
      'The new system opens at the main address and at /login. The old login is retired.',
    ],
  },
  {
    version: '0.2.0',
    date: '2026-12-17',
    title: 'New system',
    changes: [
      'Customers, and bookings with packages, prices and deposits.',
      'Each animal tracked on its own, with its history.',
      'Slaughterhouse board: delivery, tag, slaughter and retrieval.',
      'Today page, users and roles, settings.',
    ],
  },
  {
    version: '0.1.0',
    date: '2025-12-30',
    title: 'First app',
    changes: [
      'Orders and cooking slots (the old system).',
    ],
  },
];

export const version = changelog[0].version;
