import { z } from 'zod';
import AdminAuditLog from '../models/AdminAuditLog.js';
import Incident from '../models/Incident.js';
import SOSAlert from '../models/SOSAlert.js';
import Notification from '../models/Notification.js';
import { paginate } from '../utils/paginate.js';
import { consumeUndoToken } from '../utils/bulkDelete.js';
import { logAdminAction } from '../utils/auditLog.js';
import { emitToAdmins } from '../socket/socketHandlers.js';

const RESOURCE_MAP = {
  incidents: { Model: Incident, targetType: 'incident', event: 'incident:restored', publicEmit: true },
  sos: { Model: SOSAlert, targetType: 'sos', event: 'sos:restored', publicEmit: false },
  broadcasts: { Model: Notification, targetType: 'broadcast', event: 'broadcast:restored', publicEmit: true },
};

const restoreSchema = z.object({
  undoToken: z.string().optional(),
  ids: z.array(z.string().min(1)).max(200).optional(),
}).refine((d) => Boolean(d.undoToken) || (Array.isArray(d.ids) && d.ids.length > 0), {
  message: 'Either undoToken or ids is required',
});

export const getAuditLogs = async (req, res) => {
  try {
    const filter = {};
    if (req.query.targetType) filter.targetType = String(req.query.targetType);
    if (req.query.actor) filter.actor = String(req.query.actor);

    const result = await paginate(AdminAuditLog, filter, {
      page: req.query.page || 1,
      limit: req.query.limit || 20,
      sort: { at: -1 },
      populate: { path: 'actor', select: 'name email role' },
    });

    res.json(result);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const restoreSoftDeleted = async (req, res) => {
  try {
    const resource = req.params.resource;
    const cfg = RESOURCE_MAP[resource];
    if (!cfg) {
      return res.status(400).json({ message: `Unsupported resource: ${resource}` });
    }

    const parsed = restoreSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues?.[0]?.message || 'Invalid restore payload' });
    }

    let targetIds = parsed.data.ids || [];
    if (parsed.data.undoToken) {
      const fromToken = consumeUndoToken(parsed.data.undoToken, resource);
      if (!fromToken) {
        return res.status(410).json({ message: 'Undo token has expired or is invalid' });
      }
      targetIds = fromToken;
    }

    if (targetIds.length === 0) {
      return res.status(400).json({ message: 'No IDs to restore' });
    }

    await cfg.Model.restoreMany(targetIds);
    const restoredDocs = await cfg.Model.find({ _id: { $in: targetIds } }).lean();
    const restoredIds = restoredDocs.map((d) => String(d._id));

    await logAdminAction(req, {
      action: 'restore',
      targetType: cfg.targetType,
      targetIds: restoredIds,
      count: restoredIds.length,
    });

    const payload = { ids: restoredIds, items: restoredDocs };
    if (cfg.publicEmit) {
      req.io?.emit(cfg.event, payload);
    } else {
      emitToAdmins(req.io, cfg.event, payload);
    }

    res.json({ restored: restoredIds.length, ids: restoredIds, items: restoredDocs });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
