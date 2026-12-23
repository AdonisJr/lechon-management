import { packages, paymentMethods, products } from './schema.js';

/** Starting data. Each list is only added while its table is empty, so running it again is safe. */
export async function seed(db) {
  await db.transaction(async (tx) => {
    if (!(await tx.select().from(paymentMethods).limit(1)).length) {
      await tx.insert(paymentMethods).values(['Cash', 'GCash', 'Bank transfer'].map((name) => ({ name })));
    }
    if (!(await tx.select().from(products).limit(1)).length) {
      // Cooking times are starting guesses; admins set the real ones in Settings.
      const rows = await tx.insert(products).values([
        { name: 'Whole pig', cookingMinutes: 240, needsSlaughterhouse: true, laborByWeight: true },
        { name: 'Pork belly', cookingMinutes: 120, needsSlaughterhouse: false },
        { name: 'Kambing', cookingMinutes: 180, needsSlaughterhouse: true },
        { name: 'Turkey', cookingMinutes: 180, needsSlaughterhouse: false },
        { name: 'Chicken', cookingMinutes: 90, needsSlaughterhouse: false },
      ]).returning();
      const pig = rows.find((p) => p.name === 'Whole pig');
      await tx.insert(packages).values([
        { productId: pig.id, service: 'ORDER', kilos: 20, priceCentavos: 900000 },
      ]);
    }
  });
}
