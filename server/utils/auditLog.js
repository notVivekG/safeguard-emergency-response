import AdminAuditLog from '../models/AdminAuditLog.js';

/**
 * Record an admin action in AdminAuditLog. Caps stored targetIds at 100 while preserving total count.
 */
export async function logAdminAction(req, { action, targetType, targetIds = [], count, meta = {} }) {
  try {
    const actor = req.user?._id;
    if (!actor) return null;

    const normalizedIds = Array.isArray(targetIds) ? targetIds : [];
    const ip =
      req.headers?.['x-forwarded-for']?.split(',')[0]?.trim() ||
      req.ip ||
      req.socket?.remoteAddress ||
      '';

    return await AdminAuditLog.create({
      actor,
      action,
      targetType,
      targetIds: normalizedIds.slice(0, 100),
      count: typeof count === 'number' ? count : normalizedIds.length,
      meta,
      ip,
      at: new Date(),
    });
  } catch (err) {
    console.error('logAdminAction error:', err.message);
    return null;
  }
}
