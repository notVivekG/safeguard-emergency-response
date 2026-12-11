import Mission from '../models/Mission.js';
import LocationPing from '../models/LocationPing.js';
import User from '../models/User.js';
import SOSAlert from '../models/SOSAlert.js';
import Incident from '../models/Incident.js';
import { sendNotification } from './firebase.js';
import { getMissionRouteWithThrottle, clearMissionRouteCache } from './routing.js';
import { emitToAdmins, emitToRoom, emitToUser } from '../socket/socketHandlers.js';
import { MISSION_STATUS, SOCKET_EVENTS } from '../constants/statuses.js';

const RATE_LIMIT_MS = 2_000;
const DB_WRITE_INTERVAL_MS = 10_000;
const OFFLINE_PUSH_DELAY_MS = 60_000; // 1 min
const OFFLINE_ESCALATE_DELAY_MS = 5 * 60_000; // 5 min

// volunteerId -> timestamp of last accepted update
const lastEmitByVolunteer = new Map();
// missionId -> timestamp of last DB write
const lastDbWriteByMission = new Map();
// volunteerId -> { pushTimer, escalateTimer, wasNotifiedOffline }
const offlineMissionTimers = new Map();

function isFiniteCoord(val, min, max) {
  return typeof val === 'number' && Number.isFinite(val) && val >= min && val <= max;
}

async function resolveMissionDestination(mission) {
  const coords = mission.location?.coordinates;
  if (Array.isArray(coords) && coords.length === 2 && isFiniteCoord(coords[1], -90, 90) && isFiniteCoord(coords[0], -180, 180)) {
    return { lat: coords[1], lng: coords[0] };
  }
  if (mission.sourceType === 'sos' && mission.sourceId) {
    const sos = await SOSAlert.findById(mission.sourceId).select('location lastKnownLocation').lean();
    if (sos?.lastKnownLocation?.lat != null) {
      return { lat: sos.lastKnownLocation.lat, lng: sos.lastKnownLocation.lng };
    }
    if (sos?.location?.coordinates?.length === 2) {
      return { lat: sos.location.coordinates[1], lng: sos.location.coordinates[0] };
    }
  }
  if (mission.sourceType === 'incident' && mission.sourceId) {
    const inc = await Incident.findById(mission.sourceId).select('location').lean();
    if (inc?.location?.coordinates?.length === 2) {
      return { lat: inc.location.coordinates[1], lng: inc.location.coordinates[0] };
    }
  }
  return null;
}

export async function handleVolunteerLocation(io, socket, data) {
  if (!socket.user || !data || typeof data !== 'object') return;

  const { missionId, lat, lng, accuracy, heading, speed } = data;
  if (!missionId || !isFiniteCoord(lat, -90, 90) || !isFiniteCoord(lng, -180, 180)) {
    return;
  }

  const volId = String(socket.user._id);
  const nowMs = Date.now();
  const lastEmit = lastEmitByVolunteer.get(volId) || 0;
  if (nowMs - lastEmit < RATE_LIMIT_MS) {
    return; // Server-side rate limit
  }

  try {
    const mission = await Mission.findById(missionId);
    if (!mission) return;

    const isOwner = mission.volunteer && String(mission.volunteer) === volId;
    if (!isOwner) return;

    if (![MISSION_STATUS.EN_ROUTE, MISSION_STATUS.ON_SITE].includes(mission.status)) {
      return;
    }

    lastEmitByVolunteer.set(volId, nowMs);
    const now = new Date(nowMs);

    const dest = await resolveMissionDestination(mission);
    const route = dest ? await getMissionRouteWithThrottle(mission._id, { lat, lng }, dest) : null;

    const locationObj = {
      lat,
      lng,
      accuracy: typeof accuracy === 'number' && Number.isFinite(accuracy) ? accuracy : undefined,
      heading: typeof heading === 'number' && Number.isFinite(heading) ? heading : undefined,
      speed: typeof speed === 'number' && Number.isFinite(speed) ? speed : undefined,
      updatedAt: now,
    };

    const lastDbWrite = lastDbWriteByMission.get(String(mission._id)) || 0;
    const shouldWriteDb = nowMs - lastDbWrite >= DB_WRITE_INTERVAL_MS || (route && !route.cached);

    if (shouldWriteDb) {
      lastDbWriteByMission.set(String(mission._id), nowMs);
      const updateSet = { volunteerLocation: locationObj };
      if (route && !route.cached) {
        updateSet.etaSeconds = route.durationSeconds;
        updateSet.distanceMeters = route.distanceMeters;
        updateSet.etaUpdatedAt = now;
      }
      await Mission.updateOne({ _id: mission._id }, { $set: updateSet });

      if (process.env.ENABLE_BREADCRUMBS === 'true') {
        LocationPing.create({
          missionId: mission._id,
          coords: {
            lat,
            lng,
            accuracy: locationObj.accuracy,
            heading: locationObj.heading,
            speed: locationObj.speed,
          },
          at: now,
        }).catch(() => {});
      }
    }

    const payload = {
      missionId: String(mission._id),
      sourceType: mission.sourceType,
      sourceId: mission.sourceId ? String(mission.sourceId) : null,
      volunteerId: volId,
      volunteerName: socket.user.name,
      lat,
      lng,
      accuracy: locationObj.accuracy,
      heading: locationObj.heading,
      speed: locationObj.speed,
      updatedAt: now.toISOString(),
      etaSeconds: route?.durationSeconds ?? mission.etaSeconds ?? null,
      distanceMeters: route?.distanceMeters ?? mission.distanceMeters ?? null,
      etaUpdatedAt: (route && !route.cached ? now : mission.etaUpdatedAt) || null,
      routeGeometry: route?.geometry || null,
    };

    emitToAdmins(io, SOCKET_EVENTS.MISSION_LOCATION, payload);
    emitToRoom(io, `mission:${mission._id}`, SOCKET_EVENTS.MISSION_LOCATION, payload);
    if (mission.sourceType && mission.sourceId) {
      emitToRoom(io, `${mission.sourceType}:${mission.sourceId}`, SOCKET_EVENTS.MISSION_LOCATION, payload);
    }
    if (mission.user) {
      emitToUser(io, mission.user, SOCKET_EVENTS.MISSION_LOCATION, payload);
    }
  } catch (err) {
    console.error('handleVolunteerLocation error:', err.message);
  }
}

export function clearTrackingStateForMission(missionId) {
  const id = String(missionId);
  lastDbWriteByMission.delete(id);
  clearMissionRouteCache(id);
}

export async function handleVolunteerOfflineMidMission(io, userId, lastSeenAt) {
  const uid = String(userId);
  try {
    const activeMissions = await Mission.find({
      volunteer: uid,
      status: { $in: [MISSION_STATUS.ACCEPTED, MISSION_STATUS.EN_ROUTE, MISSION_STATUS.ON_SITE] },
    })
      .populate('volunteer', 'name')
      .lean();

    if (activeMissions.length === 0) return;

    for (const m of activeMissions) {
      const payload = {
        missionId: String(m._id),
        sourceType: m.sourceType,
        sourceId: m.sourceId ? String(m.sourceId) : null,
        userId: uid,
        volunteerName: m.volunteer?.name || 'Volunteer',
        lastSeenAt: lastSeenAt || new Date(),
      };
      emitToAdmins(io, SOCKET_EVENTS.MISSION_VOLUNTEER_OFFLINE, payload);
      emitToRoom(io, `mission:${m._id}`, SOCKET_EVENTS.MISSION_VOLUNTEER_OFFLINE, payload);
      if (m.sourceType && m.sourceId) {
        emitToRoom(io, `${m.sourceType}:${m.sourceId}`, SOCKET_EVENTS.MISSION_VOLUNTEER_OFFLINE, payload);
      }
      if (m.user) {
        emitToUser(io, m.user, SOCKET_EVENTS.MISSION_VOLUNTEER_OFFLINE, payload);
      }
    }

    // Clear existing timers if any
    const prev = offlineMissionTimers.get(uid);
    if (prev?.pushTimer) clearTimeout(prev.pushTimer);
    if (prev?.escalateTimer) clearTimeout(prev.escalateTimer);

    const pushTimer = setTimeout(async () => {
      try {
        const user = await User.findById(uid).select('fcmToken').lean();
        if (user?.fcmToken) {
          await sendNotification(
            user.fcmToken,
            'Active Mission Reminder',
            'You have an active mission. Open SafeGuard to continue.',
            { link: '/volunteer/missions' }
          );
        }
      } catch (err) {
        console.error('offline mission FCM push error:', err.message);
      }
    }, OFFLINE_PUSH_DELAY_MS);

    const escalateTimer = setTimeout(async () => {
      try {
        const stillOpen = await Mission.find({
          volunteer: uid,
          status: { $in: [MISSION_STATUS.ACCEPTED, MISSION_STATUS.EN_ROUTE, MISSION_STATUS.ON_SITE] },
        })
          .populate('volunteer', 'name')
          .lean();
        for (const m of stillOpen) {
          emitToAdmins(io, 'mission:volunteer-offline-escalated', {
            missionId: String(m._id),
            sourceType: m.sourceType,
            sourceId: m.sourceId ? String(m.sourceId) : null,
            userId: uid,
            volunteerName: m.volunteer?.name || 'Volunteer',
            lastSeenAt: lastSeenAt || new Date(),
          });
        }
      } catch (err) {
        console.error('offline mission escalation error:', err.message);
      }
    }, OFFLINE_ESCALATE_DELAY_MS);

    offlineMissionTimers.set(uid, {
      pushTimer,
      escalateTimer,
      wasNotifiedOffline: true,
    });
  } catch (err) {
    console.error('handleVolunteerOfflineMidMission error:', err.message);
  }
}

export async function handleVolunteerOnlineMidMission(io, userId) {
  const uid = String(userId);
  const prev = offlineMissionTimers.get(uid);
  if (prev) {
    if (prev.pushTimer) clearTimeout(prev.pushTimer);
    if (prev.escalateTimer) clearTimeout(prev.escalateTimer);
    offlineMissionTimers.delete(uid);
  }

  try {
    const activeMissions = await Mission.find({
      volunteer: uid,
      status: { $in: [MISSION_STATUS.ACCEPTED, MISSION_STATUS.EN_ROUTE, MISSION_STATUS.ON_SITE] },
    }).lean();

    for (const m of activeMissions) {
      const payload = {
        missionId: String(m._id),
        sourceType: m.sourceType,
        sourceId: m.sourceId ? String(m.sourceId) : null,
        userId: uid,
      };
      emitToAdmins(io, SOCKET_EVENTS.MISSION_VOLUNTEER_ONLINE, payload);
      emitToRoom(io, `mission:${m._id}`, SOCKET_EVENTS.MISSION_VOLUNTEER_ONLINE, payload);
      if (m.sourceType && m.sourceId) {
        emitToRoom(io, `${m.sourceType}:${m.sourceId}`, SOCKET_EVENTS.MISSION_VOLUNTEER_ONLINE, payload);
      }
      if (m.user) {
        emitToUser(io, m.user, SOCKET_EVENTS.MISSION_VOLUNTEER_ONLINE, payload);
      }
    }
  } catch (err) {
    console.error('handleVolunteerOnlineMidMission error:', err.message);
  }
}
