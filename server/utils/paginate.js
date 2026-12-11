/**
 * Reusable Mongoose pagination helper.
 * Caps limit at 100 and returns { items, total, page, pages }.
 */
export async function paginate(Model, filter = {}, { page = 1, limit = 25, sort = { createdAt: -1 }, populate = null, select = null } = {}) {
  const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 25, 1), 100);
  const safePage = Math.max(parseInt(page, 10) || 1, 1);
  const skip = (safePage - 1) * safeLimit;

  let query = Model.find(filter).sort(sort).skip(skip).limit(safeLimit);
  if (select) query = query.select(select);
  if (populate) {
    const pops = Array.isArray(populate) ? populate : [populate];
    for (const p of pops) query = query.populate(p);
  }

  const [items, total] = await Promise.all([
    query.lean(),
    Model.countDocuments(filter),
  ]);

  const pages = Math.max(1, Math.ceil(total / safeLimit));

  return {
    items,
    total,
    page: Math.min(safePage, pages),
    pages,
  };
}
