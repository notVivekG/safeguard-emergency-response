import crypto from 'crypto';

const IDS_CAP = 200;
const ALL_MATCHING_CAP = 500;
const UNDO_TTL_MS = 60_000;

// In-memory store for short-lived undo tokens: token -> { resource, ids, expiresAt }
const undoStore = new Map();

function pruneExpiredUndoTokens() {
  const now = Date.now();
  for (const [k, v] of undoStore.entries()) {
    if (v.expiresAt <= now) undoStore.delete(k);
  }
}

export function createUndoToken(resource, ids) {
  pruneExpiredUndoTokens();
  const token = crypto.randomBytes(24).toString('hex');
  undoStore.set(token, {
    resource,
    ids: ids.map(String),
    expiresAt: Date.now() + UNDO_TTL_MS,
  });
  return token;
}

export function consumeUndoToken(token, expectedResource) {
  pruneExpiredUndoTokens();
  const entry = undoStore.get(token);
  if (!entry) return null;
  if (expectedResource && entry.resource !== expectedResource) return null;
  undoStore.delete(token);
  return entry.ids;
}

/**
 * Resolve a bulk selection ({ ids } or { selectAllMatching, filters, excludeIds })
 * into documents without deleting them. Used for previews and cascades.
 * Returns { docs, totalMatching, capped }.
 */
export async function resolveSelectionDocs(Model, {
  ids = [],
  selectAllMatching = false,
  filters = {},
  excludeIds = [],
} = {}) {
  if (selectAllMatching) {
    const excludeSet = (excludeIds || []).map(String);
    const queryFilter = {
      ...filters,
      deletedAt: null,
      ...(excludeSet.length > 0 ? { _id: { $nin: excludeSet } } : {}),
    };
    const totalMatching = await Model.countDocuments(queryFilter);
    const docs = await Model.find(queryFilter).limit(ALL_MATCHING_CAP);
    return { docs, totalMatching, capped: totalMatching > ALL_MATCHING_CAP };
  }

  const cappedIds = (ids || []).slice(0, IDS_CAP);
  const docs = await Model.find({ _id: { $in: cappedIds }, deletedAt: null });
  return { docs, totalMatching: docs.length, capped: (ids || []).length > IDS_CAP };
}

/**
 * Generic bulk soft-delete with per-item rules & cascade support.
 * Returns { requested, deleted, deletedIds, skipped: [{ id, label, reason }], undoToken, capped }.
 */
export async function bulkDelete({
  Model,
  resource,
  ids = [],
  selectAllMatching = false,
  filters = {},
  excludeIds = [],
  actor,
  rules,
  getLabel = (doc) => doc.title || doc.userName || doc.name || String(doc._id),
}) {
  const { docs, totalMatching, capped } = await resolveSelectionDocs(Model, {
    ids,
    selectAllMatching,
    filters,
    excludeIds,
  });

  const requested = docs.length;
  const toDeleteIds = [];
  const skipped = [];

  for (const doc of docs) {
    if (typeof rules === 'function') {
      const result = await rules(doc);
      if (result && result.skip) {
        skipped.push({
          id: String(doc._id),
          label: getLabel(doc),
          reason: result.reason || 'Skipped by policy',
        });
        continue;
      }
    }
    toDeleteIds.push(doc._id);
  }

  if (toDeleteIds.length > 0) {
    await Model.softDeleteMany(toDeleteIds, actor?._id || actor);
  }

  const deletedIds = toDeleteIds.map(String);
  const undoToken = deletedIds.length > 0 ? createUndoToken(resource, deletedIds) : null;

  return {
    requested,
    deleted: deletedIds.length,
    deletedIds,
    skipped,
    undoToken,
    capped,
    capMessage: capped ? `Operation capped at ${selectAllMatching ? ALL_MATCHING_CAP : IDS_CAP} items.` : undefined,
  };
}
