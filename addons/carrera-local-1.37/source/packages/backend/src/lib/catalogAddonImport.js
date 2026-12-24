import { CATALOG_FIELDS, catalogEntry } from '@addon/source/packages/backend/src/lib/catalog.js';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
/** Explicit, sparse transfer; neither refresh nor uninstall calls this function. */
export async function copyAddonCatalogEntry(prisma, input) {
  const serial = typeof input?.serial === 'string' ? input.serial.trim() : '';
  const values = input?.values;
  const expected = input?.expectedUpdatedAt;
  if (!/^200\d{5}$/.test(serial) || !values || typeof values !== 'object' || Array.isArray(values))
    throw fail('Invalid catalog transfer');
  const keys = Object.keys(values);
  if (!keys.length || keys.some((key) => key === 'serial' || !CATALOG_FIELDS.includes(key)))
    throw fail('Select valid catalog fields');
  if (expected !== null && (typeof expected !== 'string' || !Number.isFinite(Date.parse(expected))))
    throw fail('Expected catalog revision is required');
  try {
    return await prisma.$transaction(async (tx) => {
      const current = await tx.catalogEntry.findUnique({ where: { serial } });
      if ((current && current.updatedAt.toISOString() !== expected) || (!current && expected !== null))
        throw fail('Catalog entry changed; review it again', 409);
      const previous = current ? Object.fromEntries(CATALOG_FIELDS.map((key) => [key, current[key]])) : {};
      let validated;
      try {
        validated = catalogEntry({ ...previous, ...values, serial });
      } catch (error) {
        throw fail(error.message);
      }
      if (!current) return tx.catalogEntry.create({ data: validated });
      const update = Object.fromEntries(keys.map((key) => [key, validated[key]]));
      const changed = await tx.catalogEntry.updateMany({
        where: { serial, updatedAt: current.updatedAt },
        data: { ...update, updatedAt: new Date() },
      });
      if (changed.count !== 1) throw fail('Catalog entry changed; review it again', 409);
      return tx.catalogEntry.findUnique({ where: { serial } });
    });
  } catch (error) {
    if (error.code === 'P2002') throw fail('Catalog entry changed; review it again', 409);
    throw error;
  }
}
