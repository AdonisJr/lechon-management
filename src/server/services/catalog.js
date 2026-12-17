import { asc, eq } from 'drizzle-orm';
import { choosePackages } from '../../lib/catalog.js';
import { packages, products } from '../db/schema.js';
import { UserError, uniqueOr } from '../errors.js';
import { audit } from './audit.js';

export async function listProducts(db) {
  const items = await db.select().from(products).orderBy(asc(products.id));
  const offers = await db.select().from(packages)
    .orderBy(asc(packages.service), asc(packages.priceCentavos), asc(packages.id));
  return items.map((p) => ({ ...p, packages: offers.filter((o) => o.productId === p.id) }));
}

export const getProduct = async (db, id) => (await listProducts(db)).find((p) => p.id === id) ?? null;

/** Insert, or update when id is given, and log the change. */
async function save(db, actor, table, module, id, values) {
  return db.transaction(async (tx) => {
    let before;
    if (id) {
      [before] = await tx.select().from(table).where(eq(table.id, id)).for('update');
      if (!before) throw new UserError('That record no longer exists.');
    }
    const [after] = id
      ? await tx.update(table).set(values).where(eq(table.id, id)).returning()
      : await tx.insert(table).values(values).returning();
    await audit(tx, { actor, action: id ? 'update' : 'create', module, recordId: after.id, before, after });
    return after;
  });
}

export const saveProduct = (db, actor, { id, ...values }) =>
  uniqueOr('There is already a product with that name.', () => save(db, actor, products, 'products', id, values));

export async function savePackage(db, actor, { id, productId, ...values }) {
  if (id) return save(db, actor, packages, 'packages', id, values); // a package never moves to another product
  if (!(await getProduct(db, productId))) throw new UserError('That product no longer exists.');
  return save(db, actor, packages, 'packages', null, { ...values, productId });
}

/** Offer or stop offering a product or package. Bookings already made are not affected. */
export async function setProductActive(db, actor, id, active) {
  return save(db, actor, products, 'products', id, { active });
}

export async function setPackageActive(db, actor, id, active) {
  return save(db, actor, packages, 'packages', id, { active });
}

/** Packages to offer for a product and service. */
export async function packagesFor(db, { productId, service }) {
  const product = await getProduct(db, productId);
  if (!product?.active) return [];
  return choosePackages(product, service);
}
