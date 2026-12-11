import Mission from '../models/Mission.js';
import SOSAlert from '../models/SOSAlert.js';
import Incident from '../models/Incident.js';
import Notification from '../models/Notification.js';
import User from '../models/User.js';
import { sendNotification } from './firebase.js';
import { emitToUser, emitToAdmins, emitToRoom } from '../socket/socketHandlers.js';
import { clearTrackingStateForMission } from './missionTracking.js';
import {
  MISSION_STATUS,
  OPEN_MISSION_STATUSES,
  SOS_STATUS,
  SOCKET_EVENTS,
} from '../constants/statuses.js';

export const VOLUNTEER_TRANSITIONS = Object.freeze({
  [MISSION_STATUS.ASSIGNED]: [MISSION_STATUS.ACCEPTED, MISSION_STATUS.DECLINED],
  [MISSION_STATUS.ACCEPTED]: [MISSION_STATUS.EN_ROUTE, MISSION_STATUS.DECLINED],
  [MISSION_STATUS.EN_ROUTE]: [MISSION_STATUS.ON_SITE],
  [MISSION_STATUS.ON_SITE]: [MISSION_STATUS.COMPLETED],
});

export const ADMIN_TERMINAL_STATUSES = [
  MISSION_STATUS.CANCELLED,
  MISSION_STATUS.STOOD_DOWN,
];

function getFirstName(name) {
  if (!name || typeof name !== 'string') return 'Volunteer';
  return name.trim().split(/\s+/)[0] || 'Volunteer';
}

async function sendUserNotification(userId, { title, body, link, relatedSOS, relatedIncident, relatedMission, data = {} }) {
  if (!userId) return;
  try {
    await Notification.create({
      title,
      body,
      type: 'incident',
      isGlobal: false,
      user: userId,
      relatedSOS,
      relatedIncident,
      relatedMission,
      link,
    });
    const user = await User.findById(userId).select('fcmToken').lean();
    if (user?.fcmToken) {
      await sendNotification(user.fcmToken, title, body, {
        ...data,
        link: link || '',
      }).catch(() => {});
    }
  } catch (err) {
    console.error('sendUserNotification error:', err.message);
  }
}

export function normalizeLegacyStatus(status) {
  if (status === 'travelling' || status === 'in-progress') return MISSION_STATUS.EN_ROUTE;
  if (status === 'reached' || status === 'helping') return MISSION_STATUS.ON_SITE;
  return status;
}

export function validateMissionTransition({ currentStatus, nextStatus, isAssignedVolunteer, isAdmin }) {
  const normalizedCurrent = normalizeLegacyStatus(currentStatus);

  if (ADMIN_TERMINAL_STATUSES.includes(nextStatus)) {
    if (!isAdmin) {
      return { ok: false, code: 403, message: 'Only admins can cancel or stand down a mission' };
    }
    if (!OPEN_MISSION_STATUSES.includes(normalizedCurrent)) {
      return {
        ok: false,
        code: 409,
        message: `Cannot change mission from "${currentStatus}" to "${nextStatus}"`,
      };
    }
    return { ok: true };
  }

  // Forward volunteer transitions & decline
  if (!isAssignedVolunteer) {
    return { ok: false, code: 403, message: 'Only the assigned volunteer can update this mission status' };
  }

  const allowed = VOLUNTEER_TRANSITIONS[normalizedCurrent] || [];
  if (!allowed.includes(nextStatus)) {
    return {
      ok: false,
      code: 409,
      message: `Invalid transition from "${currentStatus}" to "${nextStatus}"`,
    };
  }

  return { ok: true };
}

export async function recomputeParentStatus(io, sourceType, sourceId, actorId, note = '') {
  if (!sourceType || !sourceId) return null;

  const missions = await Mission.find({
    sourceType,
    sourceId,
    volunteer: { $exists: true, $ne: null },
  }).lean();

  const now = new Date();

  if (sourceType === 'sos') {
    const alert = await SOSAlert.findById(sourceId);
    if (!alert) return null;

    if (missions.length === 0) return alert.status;

    const statuses = missions.map((m) => normalizeLegacyStatus(m.status));
    let nextStatus = alert.status;

    if (statuses.some((s) => s === MISSION_STATUS.ON_SITE)) {
      nextStatus = SOS_STATUS.ON_SITE;
    } else if (statuses.some((s) => s === MISSION_STATUS.EN_ROUTE)) {
      nextStatus = SOS_STATUS.EN_ROUTE;
    } else if (statuses.some((s) => s === MISSION_STATUS.ACCEPTED || s === MISSION_STATUS.ASSIGNED)) {
      nextStatus = SOS_STATUS.ASSIGNED;
    } else if (statuses.some((s) => s === MISSION_STATUS.COMPLETED) && statuses.every((s) => [MISSION_STATUS.COMPLETED, MISSION_STATUS.DECLINED, MISSION_STATUS.CANCELLED, MISSION_STATUS.STOOD_DOWN].includes(s))) {
      nextStatus = SOS_STATUS.RESOLVED;
      alert.resolvedReason = alert.resolvedReason || 'help_arrived';
    } else if (statuses.every((s) => s === MISSION_STATUS.STOOD_DOWN)) {
      nextStatus = SOS_STATUS.RESOLVED;
      alert.resolvedReason = alert.resolvedReason || 'sender_safe';
    } else if (statuses.every((s) => [MISSION_STATUS.DECLINED, MISSION_STATUS.CANCELLED].includes(s))) {
      if (![SOS_STATUS.RESOLVED, SOS_STATUS.CANCELLED].includes(alert.status)) {
        nextStatus = alert.acknowledgedAt ? SOS_STATUS.ACKNOWLEDGED : SOS_STATUS.ACTIVE;
      }
    }

    if (nextStatus !== alert.status) {
      alert.status = nextStatus;
      alert.statusHistory.push({
        status: nextStatus,
        at: now,
        by: actorId,
        note: note || `Mission status updated (${nextStatus})`,
      });
      await alert.save();

      const payload = {
        sosId: alert._id,
        status: alert.status,
        resolvedReason: alert.resolvedReason,
        at: now,
      };
      emitToUser(io, alert.userId, SOCKET_EVENTS.SOS_STATUS, payload);
      emitToRoom(io, `sos:${alert._id}`, SOCKET_EVENTS.SOS_STATUS, payload);
      emitToAdmins(io, SOCKET_EVENTS.SOS_STATUS, payload);
    }

    return alert.status;
  }

  if (sourceType === 'incident') {
    const incident = await Incident.findById(sourceId);
    if (!incident) return null;

    if (missions.length === 0) return incident.status;

    const statuses = missions.map((m) => normalizeLegacyStatus(m.status));
    let nextStatus = incident.status;

    if (statuses.some((s) => [MISSION_STATUS.ASSIGNED, MISSION_STATUS.ACCEPTED, MISSION_STATUS.EN_ROUTE, MISSION_STATUS.ON_SITE].includes(s))) {
      if (incident.status === 'active') {
        nextStatus = 'investigating';
      }
    } else if (statuses.some((s) => s === MISSION_STATUS.COMPLETED) && statuses.every((s) => [MISSION_STATUS.COMPLETED, MISSION_STATUS.DECLINED, MISSION_STATUS.CANCELLED, MISSION_STATUS.STOOD_DOWN].includes(s))) {
      nextStatus = 'resolved';
    }

    if (nextStatus !== incident.status) {
      incident.status = nextStatus;
      incident.statusHistory = incident.statusHistory || [];
      incident.statusHistory.push({
        status: nextStatus,
        at: now,
        by: actorId,
        note: note || `Mission status updated (${nextStatus})`,
      });
      incident.timeline = incident.timeline || [];
      incident.timeline.push({
        action: `Status updated to ${nextStatus}`,
        performedBy: actorId,
        timestamp: now,
      });
      await incident.save();

      emitToRoom(io, `incident:${incident._id}`, 'incident:updated', {
        incidentId: incident._id,
        status: incident.status,
        at: now,
      });
      emitToAdmins(io, 'incident:updated', {
        incidentId: incident._id,
        status: incident.status,
        at: now,
      });
    }

    return incident.status;
  }

  return null;
}

export async function createMissionsForSource({
  io,
  sourceType,
  sourceId,
  volunteerIds,
  assignedBy,
  title,
  description = '',
  priority = 'medium',
}) {
  let parent;
  let defaultTitle = title;
  let defaultPriority = priority;
  let location;
  let address = '';
  let ownerUserId;
  let ownerUserName = '';

  if (sourceType === 'sos') {
    parent = await SOSAlert.findById(sourceId);
    if (!parent) {
      const err = new Error('SOS alert not found');
      err.statusCode = 404;
      throw err;
    }
    defaultTitle = title || `SOS rescue${parent.address ? ` at ${parent.address}` : ''}`;
    defaultPriority = priority || 'critical';
    location = parent.location;
    address = parent.address || '';
    ownerUserId = parent.userId;
    ownerUserName = parent.userName;
  } else if (sourceType === 'incident') {
    parent = await Incident.findById(sourceId);
    if (!parent) {
      const err = new Error('Incident not found');
      err.statusCode = 404;
      throw err;
    }
    defaultTitle = title || parent.title;
    defaultPriority = priority || (parent.severity === 'high' ? 'high' : parent.severity === 'low' ? 'low' : 'medium');
    location = parent.location;
    address = parent.address || '';
    ownerUserId = parent.reportedBy;
  } else {
    const err = new Error('Invalid sourceType');
    err.statusCode = 400;
    throw err;
  }

  const uniqueVolIds = [...new Set(volunteerIds.map(String))];
  const now = new Date();
  const createdMissions = [];

  for (const volId of uniqueVolIds) {
    // Avoid duplicate open mission for same volunteer & source
    let mission = await Mission.findOne({
      sourceType,
      sourceId,
      volunteer: volId,
      status: { $in: OPEN_MISSION_STATUSES },
    });

    if (!mission) {
      const missionCode = `MISSION-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      mission = await Mission.create({
        missionId: missionCode,
        sourceType,
        sourceId,
        volunteer: volId,
        assignedBy,
        title: defaultTitle,
        description,
        priority: defaultPriority,
        status: MISSION_STATUS.ASSIGNED,
        statusHistory: [{
          status: MISSION_STATUS.ASSIGNED,
          at: now,
          by: assignedBy,
          note: 'Assigned by admin',
        }],
        sosAlert: sourceType === 'sos' ? sourceId : undefined,
        user: ownerUserId,
        userName: ownerUserName,
        location,
        address,
      });
    }

    // Keep parent.assignedVolunteers in sync
    if (!parent.assignedVolunteers?.some((id) => String(id) === volId)) {
      parent.assignedVolunteers = parent.assignedVolunteers || [];
      parent.assignedVolunteers.push(volId);
    }

    // Keep SOSAlert.acceptedBy in sync for backward compatibility
    if (sourceType === 'sos') {
      const hasEntry = parent.acceptedBy?.some((e) => String(e.volunteer) === volId);
      if (!hasEntry) {
        parent.acceptedBy = parent.acceptedBy || [];
        parent.acceptedBy.push({
          volunteer: volId,
          acceptedAt: now,
          status: MISSION_STATUS.ASSIGNED,
        });
      }
    }

    const populated = await Mission.findById(mission._id)
      .populate('volunteer', 'name email phone profilePhoto presence lastSeenAt')
      .populate('assignedBy', 'name')
      .populate('user', 'name email phone')
      .populate('sosAlert', 'safetyStatus safetyUpdatedAt safetyNote status address location')
      .lean();

    createdMissions.push(populated);

    // Notify volunteer
    await sendUserNotification(volId, {
      title: `New mission: ${defaultTitle}`,
      body: address ? `Location: ${address}` : 'Open SafeGuard to view mission details.',
      link: '/volunteer/missions',
      relatedSOS: sourceType === 'sos' ? sourceId : undefined,
      relatedIncident: sourceType === 'incident' ? sourceId : undefined,
      relatedMission: mission._id,
      data: {
        missionId: String(mission._id),
        sourceType,
        sourceId: String(sourceId),
      },
    });

    const eventPayload = {
      mission: populated,
      missionId: mission._id,
      sourceType,
      sourceId,
      volunteerId: volId,
      at: now,
    };

    emitToUser(io, volId, SOCKET_EVENTS.MISSION_CREATED, eventPayload);
    emitToAdmins(io, SOCKET_EVENTS.MISSION_CREATED, eventPayload);
    emitToRoom(io, `mission:${mission._id}`, SOCKET_EVENTS.MISSION_CREATED, eventPayload);
    emitToRoom(io, `${sourceType}:${sourceId}`, SOCKET_EVENTS.MISSION_CREATED, eventPayload);
  }

  // Acknowledge SOS automatically on assignment if still active
  if (sourceType === 'sos' && parent.status === SOS_STATUS.ACTIVE) {
    parent.acknowledgedBy = assignedBy;
    parent.acknowledgedAt = now;
    parent.statusHistory.push({
      status: SOS_STATUS.ACKNOWLEDGED,
      at: now,
      by: assignedBy,
      note: 'Received by team',
    });
  }

  await parent.save();
  const parentStatus = await recomputeParentStatus(io, sourceType, sourceId, assignedBy, 'Volunteer(s) assigned');

  return { missions: createdMissions, parentStatus };
}

export async function transitionMissionStatus({ io, missionId, nextStatus, actor, note }) {
  const mission = await Mission.findById(missionId);
  if (!mission) {
    const err = new Error('Mission not found');
    err.statusCode = 404;
    throw err;
  }

  const actorId = String(actor._id);
  const isAdmin = actor.role === 'admin';
  const isAssignedVolunteer = mission.volunteer && String(mission.volunteer) === actorId;

  // Support legacy Mission documents (where volunteer is in assignedVolunteers[])
  const legacyVolEntry = !mission.volunteer
    ? (mission.assignedVolunteers || []).find((v) => String(v.volunteer) === actorId)
    : null;

  const currentStatus = mission.volunteer
    ? mission.status
    : (legacyVolEntry?.status || mission.status);

  const validation = validateMissionTransition({
    currentStatus,
    nextStatus,
    isAssignedVolunteer: Boolean(isAssignedVolunteer || legacyVolEntry),
    isAdmin,
  });

  if (!validation.ok) {
    const err = new Error(validation.message);
    err.statusCode = validation.code;
    throw err;
  }

  const now = new Date();

  if (mission.volunteer) {
    mission.status = nextStatus;
    mission.statusHistory.push({
      status: nextStatus,
      at: now,
      by: actor._id,
      note: note || undefined,
    });

    if (nextStatus === MISSION_STATUS.ACCEPTED && !mission.acceptedAt) {
      mission.acceptedAt = now;
    } else if (nextStatus === MISSION_STATUS.EN_ROUTE && !mission.startedAt) {
      mission.startedAt = now;
    } else if (nextStatus === MISSION_STATUS.ON_SITE && !mission.arrivedAt) {
      mission.arrivedAt = now;
    } else if (nextStatus === MISSION_STATUS.COMPLETED && !mission.completedAt) {
      mission.completedAt = now;
    } else if (nextStatus === MISSION_STATUS.DECLINED && note) {
      mission.declineReason = note.slice(0, 300);
    }

    if ([MISSION_STATUS.COMPLETED, MISSION_STATUS.DECLINED, MISSION_STATUS.CANCELLED, MISSION_STATUS.STOOD_DOWN].includes(nextStatus)) {
      mission.resolvedAt = now;
      mission.resolvedBy = actor._id;
      mission.volunteerLocation = undefined;
      mission.etaSeconds = undefined;
      mission.distanceMeters = undefined;
      mission.etaUpdatedAt = undefined;
      clearTrackingStateForMission(mission._id);
    }
  } else if (legacyVolEntry) {
    legacyVolEntry.status = nextStatus;
    const hasActive = mission.assignedVolunteers.some((v) =>
      [MISSION_STATUS.ACCEPTED, MISSION_STATUS.EN_ROUTE, MISSION_STATUS.ON_SITE, 'travelling', 'reached', 'helping'].includes(v.status)
    );
    const allDone = mission.assignedVolunteers.every((v) =>
      [MISSION_STATUS.COMPLETED, MISSION_STATUS.DECLINED, MISSION_STATUS.CANCELLED, MISSION_STATUS.STOOD_DOWN].includes(v.status)
    );
    if (allDone) {
      mission.status = 'resolved';
      mission.resolvedAt = now;
      mission.resolvedBy = actor._id;
    } else if (hasActive) {
      mission.status = 'in-progress';
    }
  }

  await mission.save();

  const sourceType = mission.sourceType || (mission.sosAlert ? 'sos' : null);
  const sourceId = mission.sourceId || mission.sosAlert || null;

  // Keep SOSAlert.acceptedBy in sync for backward compatibility
  if (sourceType === 'sos' && sourceId && mission.volunteer) {
    const alert = await SOSAlert.findById(sourceId);
    if (alert) {
      const entry = alert.acceptedBy.find((e) => String(e.volunteer) === String(mission.volunteer));
      if (entry) {
        entry.status = nextStatus;
        await alert.save();
      }
    }
  }

  await recomputeParentStatus(
    io,
    sourceType,
    sourceId,
    actor._id,
    note || `${getFirstName(actor.name)}: ${nextStatus}`
  );

  const populated = await Mission.findById(mission._id)
    .populate('volunteer', 'name email phone profilePhoto presence lastSeenAt')
    .populate('assignedBy', 'name')
    .populate('user', 'name email phone')
    .populate('sosAlert', 'safetyStatus safetyUpdatedAt safetyNote status address location')
    .populate('statusHistory.by', 'name role')
    .lean();

  const volunteerObj = populated.volunteer || actor;
  const statusPayload = {
    missionId: mission._id,
    mission: populated,
    sourceType,
    sourceId,
    status: nextStatus,
    at: now,
    volunteer: {
      id: volunteerObj?._id || actor._id,
      firstName: getFirstName(volunteerObj?.name),
    },
  };

  emitToAdmins(io, SOCKET_EVENTS.MISSION_STATUS, statusPayload);
  emitToRoom(io, `mission:${mission._id}`, SOCKET_EVENTS.MISSION_STATUS, statusPayload);
  if (sourceType && sourceId) {
    emitToRoom(io, `${sourceType}:${sourceId}`, SOCKET_EVENTS.MISSION_STATUS, statusPayload);
  }
  if (mission.volunteer) {
    emitToUser(io, mission.volunteer, SOCKET_EVENTS.MISSION_STATUS, statusPayload);
  }

  // Legacy mission:updated for older listeners
  emitToAdmins(io, 'mission:updated', { mission: populated });
  if (mission.volunteer) {
    emitToUser(io, mission.volunteer, 'mission:updated', { mission: populated });
  }

  // Notify sender/reporter on status change
  let ownerId = mission.user;
  if (!ownerId && sourceType === 'sos' && sourceId) {
    const s = await SOSAlert.findById(sourceId).select('userId').lean();
    ownerId = s?.userId;
  } else if (!ownerId && sourceType === 'incident' && sourceId) {
    const inc = await Incident.findById(sourceId).select('reportedBy').lean();
    ownerId = inc?.reportedBy;
  }

  if (ownerId && String(ownerId) !== actorId) {
    const friendlyBody = {
      [MISSION_STATUS.ACCEPTED]: `${getFirstName(volunteerObj?.name)} accepted your mission.`,
      [MISSION_STATUS.EN_ROUTE]: `${getFirstName(volunteerObj?.name)} is on the way.`,
      [MISSION_STATUS.ON_SITE]: `${getFirstName(volunteerObj?.name)} has arrived at your location.`,
      [MISSION_STATUS.COMPLETED]: `Mission marked completed by ${getFirstName(volunteerObj?.name)}.`,
      [MISSION_STATUS.CANCELLED]: 'Mission was cancelled by admin.',
      [MISSION_STATUS.STOOD_DOWN]: 'Responders have been stood down.',
    }[nextStatus];

    if (friendlyBody) {
      await sendUserNotification(ownerId, {
        title: sourceType === 'sos' ? 'SOS Mission Update' : 'Incident Response Update',
        body: friendlyBody,
        link: sourceType === 'sos' ? `/sos/${sourceId}` : `/alerts`,
        relatedSOS: sourceType === 'sos' ? sourceId : undefined,
        relatedIncident: sourceType === 'incident' ? sourceId : undefined,
        relatedMission: mission._id,
      });
    }
  }

  return populated;
}

const CASCADE_OPEN_STATUSES = new Set([
  ...OPEN_MISSION_STATUSES,
  'active',
  'in-progress',
  'travelling',
  'reached',
  'helping',
]);

/**
 * Cancel all open missions belonging to the given source(s) (incident or SOS).
 * Notifies each assigned volunteer (bell + FCM + mission:status socket) and admins.
 * Returns { cancelledMissions, volunteerIds }.
 */
export async function cancelMissionsForSources(io, {
  sourceType,
  sourceIds = [],
  actorId,
  reason = 'Source deleted',
  notifyVolunteers = true,
}) {
  if (!sourceType || !Array.isArray(sourceIds) || sourceIds.length === 0) {
    return { cancelledMissions: 0, volunteerIds: [] };
  }

  const idList = sourceIds.map(String);
  const orClauses = [{ sourceType, sourceId: { $in: idList } }];
  if (sourceType === 'sos') {
    orClauses.push({ sosAlert: { $in: idList } });
  }

  const candidates = await Mission.find({ $or: orClauses }).lean();
  const now = new Date();
  const volunteerIds = new Set();
  let cancelledMissions = 0;

  for (const m of candidates) {
    const isOpen = CASCADE_OPEN_STATUSES.has(m.status) ||
      (m.assignedVolunteers || []).some((v) => CASCADE_OPEN_STATUSES.has(v.status));
    if (!isOpen) continue;

    const mission = await Mission.findById(m._id);
    if (!mission) continue;

    if (mission.volunteer) {
      if (!CASCADE_OPEN_STATUSES.has(mission.status)) continue;
      mission.status = MISSION_STATUS.CANCELLED;
      mission.statusHistory.push({
        status: MISSION_STATUS.CANCELLED,
        at: now,
        by: actorId,
        note: reason,
      });
      mission.resolvedAt = now;
      mission.resolvedBy = actorId;
      mission.volunteerLocation = undefined;
      mission.etaSeconds = undefined;
      mission.distanceMeters = undefined;
      mission.etaUpdatedAt = undefined;
      clearTrackingStateForMission(mission._id);
      volunteerIds.add(String(mission.volunteer));
    } else {
      // Legacy multi-volunteer mission document
      let touched = false;
      for (const v of mission.assignedVolunteers || []) {
        if (CASCADE_OPEN_STATUSES.has(v.status)) {
          v.status = 'cancelled';
          touched = true;
          if (v.volunteer) volunteerIds.add(String(v.volunteer));
        }
      }
      if (!touched) continue;
      mission.status = 'cancelled';
      mission.statusHistory.push({
        status: 'cancelled',
        at: now,
        by: actorId,
        note: reason,
      });
      mission.resolvedAt = now;
      mission.resolvedBy = actorId;
    }

    await mission.save();
    cancelledMissions += 1;

    const statusPayload = {
      missionId: mission._id,
      mission: mission.toObject ? mission.toObject() : mission,
      sourceType,
      sourceId: mission.sourceId || mission.sosAlert || null,
      status: MISSION_STATUS.CANCELLED,
      at: now,
    };
    emitToAdmins(io, SOCKET_EVENTS.MISSION_STATUS, statusPayload);
    emitToRoom(io, `mission:${mission._id}`, SOCKET_EVENTS.MISSION_STATUS, statusPayload);
    if (mission.volunteer) {
      emitToUser(io, mission.volunteer, SOCKET_EVENTS.MISSION_STATUS, statusPayload);
    }
    for (const v of mission.assignedVolunteers || []) {
      if (v.volunteer) emitToUser(io, v.volunteer, SOCKET_EVENTS.MISSION_STATUS, statusPayload);
    }
  }

  if (notifyVolunteers && volunteerIds.size > 0) {
    const body =
      sourceType === 'sos'
        ? 'An SOS alert was closed by an administrator. This mission has been cancelled.'
        : 'The incident this mission belonged to was deleted. This mission has been cancelled.';
    const title = sourceType === 'sos' ? 'SOS Mission Cancelled' : 'Mission Cancelled';
    const link = '/volunteer/missions';
    await Promise.all(
      [...volunteerIds].map((vid) =>
        sendUserNotification(vid, {
          title,
          body,
          link,
          data: { sourceType, cancelled: 'true' },
        })
      )
    );
  }

  return { cancelledMissions, volunteerIds: [...volunteerIds] };
}
