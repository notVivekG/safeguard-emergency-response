import { z } from 'zod';
import Incident from '../models/Incident.js';
import SOSAlert from '../models/SOSAlert.js';
import Notification from '../models/Notification.js';
import Mission from '../models/Mission.js';
import Task from '../models/Task.js';
import User from '../models/User.js';
import { bulkDelete, resolveSelectionDocs, createUndoToken } from '../utils/bulkDelete.js';
import { logAdminAction } from '../utils/auditLog.js';
import { cancelMissionsForSources } from '../services/missionService.js';
import { sendNotification } from '../services/firebase.js';
import { emitToUser, emitToAdmins, emitToRoom } from '../socket/socketHandlers.js';
import { SOS_STATUS, OPEN_MISSION_STATUSES, SOCKET_EVENTS } from '../constants/statuses.js';

const LIVE_SOS_STATUSES = new Set([
  SOS_STATUS.ACTIVE,
  SOS_STATUS.ACKNOWLEDGED,
  SOS_STATUS.ASSIGNED,
  SOS_STATUS.EN_ROUTE,
  SOS_STATUS.ON_SITE,
]);

const selectionSchema = z.object({
  ids: z.array(z.string().min(1)).max(200).optional(),
  selectAllMatching: z.boolean().optional(),
  filters: z.record(z.string(), z.any()).optional(),
  excludeIds: z.array(z.string().min(1)).max(500).optional(),
  preview: z.boolean().optional(),
  force: z.boolean().optional(),
}).refine(
  (d) => d.selectAllMatching || (Array.isArray(d.ids) && d.ids.length > 0),
  { message: 'Provide ids or selectAllMatching' }
);

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function asArray(v) {
  if (Array.isArray(v)) return v.filter(Boolean);
  if (v) return [v];
  return [];
}

function dateCutoff(range) {
  const now = Date.now();
  if (range === 'today') return new Date(now - 86400000);
  if (range === '7d') return new Date(now - 7 * 86400000);
  if (range === '30d') return new Date(now - 30 * 86400000);
  return null;
}

function searchCondition(fields, q) {
  if (!q || !String(q).trim()) return null;
  const rx = new RegExp(escapeRegex(String(q).trim()), 'i');
  return { $or: fields.map((f) => ({ [f]: rx })) };
}

function emptyArrayCondition(field) {
  return {
    $or: [
      { [field]: { $size: 0 } },
      { [field]: { $exists: false } },
    ],
  };
}

// ── Filter builders (mirror the client-side filters so "select all matching" is exact) ──

function buildIncidentFilter(f = {}) {
  const and = [];
  const status = asArray(f.status);
  if (status.length) and.push({ status: { $in: status } });
  if (f.severity) and.push({ severity: f.severity });
  if (f.type) and.push({ type: f.type });
  const search = searchCondition(['title', 'address'], f.q);
  if (search) and.push(search);
  const cutoff = dateCutoff(f.dateRange);
  if (cutoff) and.push({ createdAt: { $gte: cutoff } });
  if (f.unassigned) and.push(emptyArrayCondition('assignedVolunteers'));
  return and.length ? { $and: and } : {};
}

function buildSOSFilter(f = {}) {
  const and = [];
  const status = asArray(f.status);
  if (status.length) and.push({ status: { $in: status } });
  const search = searchCondition(['userName', 'address'], f.q);
  if (search) and.push(search);
  const cutoff = dateCutoff(f.dateRange);
  if (cutoff) and.push({ createdAt: { $gte: cutoff } });
  if (f.safeOnly) and.push({ safetyStatus: 'safe_no_help' });
  if (f.unassigned) {
    and.push(emptyArrayCondition('assignedVolunteers'));
    and.push(emptyArrayCondition('acceptedBy'));
  }
  return and.length ? { $and: and } : {};
}

function buildBroadcastFilter(f = {}) {
  const and = [{ isGlobal: true }];
  const search = searchCondition(['title', 'body'], f.q);
  if (search) and.push(search);
  const cutoff = dateCutoff(f.dateRange);
  if (cutoff) and.push({ createdAt: { $gte: cutoff } });
  return { $and: and };
}

// ── Selection resolvers (apply JS-only refinements after the DB query) ──

async function resolveIncidentDocs({ ids, selectAllMatching, filters = {}, excludeIds }) {
  const mongoFilter = buildIncidentFilter(filters);
  const result = await resolveSelectionDocs(Incident, {
    ids,
    selectAllMatching,
    filters: mongoFilter,
    excludeIds,
  });
  let { docs } = result;

  // "Unassigned" also means: no open missions and no legacy tasks
  if (filters.unassigned && docs.length > 0) {
    const docIds = docs.map((d) => d._id);
    const [missionSources, taskSources] = await Promise.all([
      Mission.distinct('sourceId', {
        sourceType: 'incident',
        sourceId: { $in: docIds },
        status: { $in: OPEN_MISSION_STATUSES },
      }),
      Task.distinct('incidentId', { incidentId: { $in: docIds } }),
    ]);
    const busy = new Set([...missionSources, ...taskSources].map(String));
    docs = docs.filter(
      (d) =>
        !busy.has(String(d._id)) &&
        !(d.assignedVolunteers && d.assignedVolunteers.length > 0)
    );
  }

  return { docs, totalMatching: result.totalMatching, capped: result.capped };
}

async function resolveSOSDocs({ ids, selectAllMatching, filters = {}, excludeIds }) {
  const mongoFilter = buildSOSFilter(filters);
  const result = await resolveSelectionDocs(SOSAlert, {
    ids,
    selectAllMatching,
    filters: mongoFilter,
    excludeIds,
  });
  let { docs } = result;

  if (filters.unassigned && docs.length > 0) {
    docs = docs.filter(
      (d) =>
        !(d.assignedVolunteers && d.assignedVolunteers.length > 0) &&
        !(d.acceptedBy && d.acceptedBy.length > 0)
    );
  }

  return { docs, totalMatching: result.totalMatching, capped: result.capped };
}

async function resolveBroadcastDocs({ ids, selectAllMatching, filters = {}, excludeIds }) {
  const mongoFilter = buildBroadcastFilter(filters);
  return resolveSelectionDocs(Notification, {
    ids,
    selectAllMatching,
    filters: mongoFilter,
    excludeIds,
  });
}

function capMessage(capped, selectAllMatching) {
  return capped ? `Operation capped at ${selectAllMatching ? 500 : 200} items.` : undefined;
}

// ── Incidents ──────────────────────────────────────────────────────

export const bulkDeleteIncidents = async (req, res) => {
  try {
    const parsed = selectionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues?.[0]?.message || 'Invalid request' });
    }
    const { ids, selectAllMatching, filters = {}, excludeIds, preview } = parsed.data;

    const { docs, totalMatching, capped } = await resolveIncidentDocs({
      ids,
      selectAllMatching,
      filters,
      excludeIds,
    });
    const docIds = docs.map((d) => d._id);

    if (preview) {
      let openMissions = 0;
      let volunteers = 0;
      if (docIds.length > 0) {
        const missions = await Mission.find({
          sourceType: 'incident',
          sourceId: { $in: docIds },
          status: { $in: OPEN_MISSION_STATUSES },
        })
          .select('volunteer assignedVolunteers')
          .lean();
        openMissions = missions.length;
        const volSet = new Set();
        for (const m of missions) {
          if (m.volunteer) volSet.add(String(m.volunteer));
          for (const v of m.assignedVolunteers || []) {
            if (v.volunteer) volSet.add(String(v.volunteer));
          }
        }
        volunteers = volSet.size;
      }
      return res.json({
        preview: true,
        matching: docs.length,
        totalMatching,
        openMissions,
        volunteers,
        capped,
      });
    }

    if (docIds.length === 0) {
      return res.json({ requested: 0, deleted: 0, deletedIds: [], skipped: [], undoToken: null });
    }

    const cascade = await cancelMissionsForSources(req.io, {
      sourceType: 'incident',
      sourceIds: docIds,
      actorId: req.user._id,
      reason: 'Incident deleted by admin',
    });

    const deletedIds = docIds.map(String);
    await Incident.softDeleteMany(docIds, req.user._id);
    const undoToken = createUndoToken('incidents', deletedIds);

    await logAdminAction(req, {
      action: 'bulk_delete',
      targetType: 'incident',
      targetIds: deletedIds,
      count: deletedIds.length,
      meta: {
        cancelledMissions: cascade.cancelledMissions,
        notifiedVolunteers: cascade.volunteerIds.length,
        capped,
      },
    });

    // Public emit so maps/feeds drop the incidents instantly
    req.io.emit('incident:deleted', { ids: deletedIds });

    res.json({
      requested: docs.length,
      deleted: deletedIds.length,
      deletedIds,
      skipped: [],
      undoToken,
      capped,
      capMessage: capMessage(capped, selectAllMatching),
      meta: {
        cancelledMissions: cascade.cancelledMissions,
        notifiedVolunteers: cascade.volunteerIds.length,
      },
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ── SOS Alerts ─────────────────────────────────────────────────────

export const bulkDeleteSOS = async (req, res) => {
  try {
    const parsed = selectionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues?.[0]?.message || 'Invalid request' });
    }
    const { ids, selectAllMatching, filters = {}, excludeIds, preview, force } = parsed.data;

    const { docs, totalMatching, capped } = await resolveSOSDocs({
      ids,
      selectAllMatching,
      filters,
      excludeIds,
    });

    const liveDocs = docs.filter((d) => LIVE_SOS_STATUSES.has(d.status));
    const closedDocs = docs.filter((d) => !LIVE_SOS_STATUSES.has(d.status));
    const deletableDocs = force ? docs : closedDocs;

    if (preview) {
      let openMissions = 0;
      let volunteers = 0;
      const deletableIds = deletableDocs.map((d) => d._id);
      if (deletableIds.length > 0) {
        const missions = await Mission.find({
          $or: [
            { sourceType: 'sos', sourceId: { $in: deletableIds } },
            { sosAlert: { $in: deletableIds } },
          ],
          status: { $in: [...OPEN_MISSION_STATUSES, 'active', 'in-progress'] },
        })
          .select('volunteer assignedVolunteers')
          .lean();
        openMissions = missions.length;
        const volSet = new Set();
        for (const m of missions) {
          if (m.volunteer) volSet.add(String(m.volunteer));
          for (const v of m.assignedVolunteers || []) {
            if (v.volunteer) volSet.add(String(v.volunteer));
          }
        }
        volunteers = volSet.size;
      }
      return res.json({
        preview: true,
        matching: docs.length,
        totalMatching,
        live: liveDocs.length,
        closed: closedDocs.length,
        openMissions,
        volunteers,
        capped,
      });
    }

    if (deletableDocs.length === 0) {
      const skipped = liveDocs.map((d) => ({
        id: String(d._id),
        label: d.userName || String(d._id),
        reason: 'Still active, resolve it first',
      }));
      return res.json({
        requested: docs.length,
        deleted: 0,
        deletedIds: [],
        skipped,
        undoToken: null,
        capped,
        capMessage: capMessage(capped, selectAllMatching),
      });
    }

    const deletableIds = deletableDocs.map((d) => d._id);
    const now = new Date();

    // Forced deletion: mark live alerts cancelled by admin before soft-deleting
    if (force) {
      await SOSAlert.updateMany(
        { _id: { $in: deletableIds } },
        {
          $set: {
            status: SOS_STATUS.CANCELLED,
            resolvedReason: 'admin_closed',
            clearedAt: now,
          },
          $push: {
            statusHistory: {
              status: SOS_STATUS.CANCELLED,
              at: now,
              by: req.user._id,
              note: 'Closed & deleted by admin',
            },
          },
        }
      );
    }

    const cascade = await cancelMissionsForSources(req.io, {
      sourceType: 'sos',
      sourceIds: deletableIds,
      actorId: req.user._id,
      reason: 'SOS alert deleted by admin',
    });

    // Notify each sender once that their SOS was closed by an administrator (forced path)
    let sendersNotified = 0;
    if (force) {
      const senderIds = [...new Set(deletableDocs.map((d) => String(d.userId)).filter(Boolean))];
      for (const sid of senderIds) {
        const alert = deletableDocs.find((d) => String(d.userId) === sid);
        try {
          await Notification.create({
            title: '🛑 SOS Closed',
            body: 'This SOS was closed by an administrator.',
            type: 'incident',
            isGlobal: false,
            user: sid,
            link: '/dashboard',
          });
          const owner = await User.findById(sid).select('fcmToken').lean();
          if (owner?.fcmToken) {
            await sendNotification(owner.fcmToken, 'SOS Closed', 'This SOS was closed by an administrator.', {
              sosClosed: 'true',
            }).catch(() => {});
          }
          const statusPayload = { sosId: alert?._id, status: SOS_STATUS.CANCELLED, at: now, resolvedReason: 'admin_closed' };
          emitToUser(req.io, sid, SOCKET_EVENTS.SOS_STATUS, statusPayload);
          emitToRoom(req.io, `sos:${alert?._id}`, SOCKET_EVENTS.SOS_STATUS, statusPayload);
          sendersNotified += 1;
        } catch (err) {
          console.error('SOS sender notify error:', err.message);
        }
      }
    }

    const deletedIds = deletableIds.map(String);
    await SOSAlert.softDeleteMany(deletableIds, req.user._id);
    const undoToken = createUndoToken('sos', deletedIds);

    const skipped = liveDocs.map((d) => ({
      id: String(d._id),
      label: d.userName || String(d._id),
      reason: 'Still active, resolve it first',
    }));

    await logAdminAction(req, {
      action: 'bulk_delete',
      targetType: 'sos',
      targetIds: deletedIds,
      count: deletedIds.length,
      meta: {
        force: Boolean(force),
        skippedCount: skipped.length,
        cancelledMissions: cascade.cancelledMissions,
        notifiedVolunteers: cascade.volunteerIds.length,
        sendersNotified,
        capped,
      },
    });

    // Admins always get the delete event; senders get it on their user room so
    // open tracking pages refresh gracefully.
    const payload = { ids: deletedIds };
    emitToAdmins(req.io, 'sos:deleted', payload);
    const senderRooms = [...new Set(deletableDocs.map((d) => String(d.userId)).filter(Boolean))];
    for (const sid of senderRooms) {
      emitToUser(req.io, sid, 'sos:deleted', payload);
    }
    for (const did of deletedIds) {
      emitToRoom(req.io, `sos:${did}`, 'sos:deleted', payload);
    }

    res.json({
      requested: docs.length,
      deleted: deletedIds.length,
      deletedIds,
      skipped,
      undoToken,
      capped,
      capMessage: capMessage(capped, selectAllMatching),
      meta: {
        cancelledMissions: cascade.cancelledMissions,
        notifiedVolunteers: cascade.volunteerIds.length,
        sendersNotified,
      },
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ── Broadcasts ─────────────────────────────────────────────────────

export const bulkDeleteBroadcasts = async (req, res) => {
  try {
    const parsed = selectionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues?.[0]?.message || 'Invalid request' });
    }
    const { ids, selectAllMatching, filters = {}, excludeIds, preview } = parsed.data;

    const { docs, totalMatching, capped } = await resolveBroadcastDocs({
      ids,
      selectAllMatching,
      filters,
      excludeIds,
    });

    if (preview) {
      return res.json({
        preview: true,
        matching: docs.length,
        totalMatching,
        capped,
      });
    }

    if (docs.length === 0) {
      return res.json({ requested: 0, deleted: 0, deletedIds: [], skipped: [], undoToken: null });
    }

    const result = await bulkDelete({
      Model: Notification,
      resource: 'broadcasts',
      ids,
      selectAllMatching,
      filters: buildBroadcastFilter(filters),
      excludeIds,
      actor: req.user,
      getLabel: (d) => d.title || String(d._id),
    });

    await logAdminAction(req, {
      action: 'bulk_delete',
      targetType: 'broadcast',
      targetIds: result.deletedIds,
      count: result.deleted,
      meta: { skippedCount: result.skipped.length, capped: result.capped },
    });

    // Public emit so open clients remove the broadcasts from bell/alerts live
    req.io.emit('broadcast:deleted', { ids: result.deletedIds });

    res.json({
      ...result,
      capMessage: capMessage(result.capped, selectAllMatching),
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
