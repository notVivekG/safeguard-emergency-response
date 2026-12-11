import User from '../models/User.js';
import Volunteer from '../models/Volunteer.js';
import Mission from '../models/Mission.js';
import Task from '../models/Task.js';
import {
  PRESENCE_STATUS,
  VOLUNTEER_STATE,
  SOCKET_EVENTS,
} from '../constants/statuses.js';
import {
  handleVolunteerOfflineMidMission,
  handleVolunteerOnlineMidMission,
} from './missionTracking.js';

const GRACE_MS = 20_000; // 20s grace period before flipping to offline
const DB_PERSIST_INTERVAL_MS = 60_000; // persist lastSeenAt at most once per minute

// In-memory presence stores
// userId (string) -> Set<socketId>
const userSockets = new Map();
// userId (string) -> Timeout
const offlineTimers = new Map();
// userId (string) -> { presence, lastSeenAt, lastPersistedAt, away }
const presenceState = new Map();

const OPEN_MISSION_STATUSES = [
  'active',
  'in-progress',
  'assigned',
  'accepted',
  'en_route',
  'on_site',
];

/**
 * Compute effective volunteer state from live presence, volunteer flags, and open missions.
 * Never returns 'available' if the volunteer is offline.
 */
export function getEffectiveVolunteerState(volunteer, userOrPresence, hasOpenMission = false) {
  const uid =
    typeof volunteer?.user === 'object'
      ? volunteer.user?._id?.toString()
      : volunteer?.user?.toString();

  const mem = uid ? presenceState.get(uid) : null;
  const presence =
    mem?.presence ||
    userOrPresence?.presence ||
    (typeof volunteer?.user === 'object' ? volunteer.user?.presence : null) ||
    PRESENCE_STATUS.OFFLINE;

  if (presence === PRESENCE_STATUS.OFFLINE) {
    return VOLUNTEER_STATE.OFFLINE;
  }

  if (hasOpenMission) {
    return VOLUNTEER_STATE.ON_MISSION;
  }

  const isManuallyUnavailable =
    volunteer?.availability === false ||
    volunteer?.activityStatus === 'not_available';

  if (isManuallyUnavailable) {
    return VOLUNTEER_STATE.BUSY;
  }

  if (presence === PRESENCE_STATUS.AWAY) {
    return VOLUNTEER_STATE.AWAY;
  }

  return VOLUNTEER_STATE.AVAILABLE;
}

export function getPresenceSnapshot(userId, fallbackUser = null) {
  const uid = String(userId);
  const mem = presenceState.get(uid);
  if (mem) {
    return {
      presence: mem.presence,
      lastSeenAt: mem.lastSeenAt,
    };
  }
  return {
    presence: fallbackUser?.presence || PRESENCE_STATUS.OFFLINE,
    lastSeenAt: fallbackUser?.lastSeenAt || null,
  };
}

async function hasVolunteerOpenMission(userId) {
  const [openMission, openTask] = await Promise.all([
    Mission.exists({
      status: { $in: ['active', 'in-progress', 'assigned', 'accepted', 'en_route', 'on_site'] },
      $or: [
        { volunteer: userId },
        { 'assignedVolunteers.volunteer': userId },
      ],
    }),
    Task.exists({
      assignedTo: userId,
      status: { $in: OPEN_MISSION_STATUSES },
    }),
  ]);
  return Boolean(openMission || openTask);
}

async function emitPresenceToAdmins(io, userId) {
  if (!io) return;
  const uid = String(userId);
  const mem = presenceState.get(uid) || {
    presence: PRESENCE_STATUS.OFFLINE,
    lastSeenAt: new Date(),
  };

  let volunteer = null;
  let hasOpenMission = false;
  try {
    [volunteer, hasOpenMission] = await Promise.all([
      Volunteer.findOne({ user: uid }).lean(),
      hasVolunteerOpenMission(uid),
    ]);
  } catch (err) {
    console.error('emitPresenceToAdmins lookup error:', err.message);
  }

  const effectiveState = volunteer
    ? getEffectiveVolunteerState(volunteer, { presence: mem.presence }, hasOpenMission)
    : mem.presence === PRESENCE_STATUS.OFFLINE
      ? VOLUNTEER_STATE.OFFLINE
      : mem.presence === PRESENCE_STATUS.AWAY
        ? VOLUNTEER_STATE.AWAY
        : VOLUNTEER_STATE.AVAILABLE;

  const payload = {
    userId: uid,
    presence: mem.presence,
    effectiveState,
    lastSeenAt: mem.lastSeenAt,
  };

  io.to('admins').emit(SOCKET_EVENTS.PRESENCE_UPDATE, payload);
}

async function persistPresence(userId, presence, lastSeenAt, force = false) {
  const uid = String(userId);
  const mem = presenceState.get(uid);
  const now = Date.now();

  if (!force && mem?.lastPersistedAt && now - mem.lastPersistedAt < DB_PERSIST_INTERVAL_MS) {
    return;
  }

  if (mem) {
    mem.lastPersistedAt = now;
  }

  try {
    await User.findByIdAndUpdate(uid, {
      presence,
      lastSeenAt: lastSeenAt || new Date(),
    });
  } catch (err) {
    console.error('persistPresence error:', err.message);
  }
}

/**
 * Register a socket connection for a volunteer (or user).
 */
export async function registerSocketConnection(io, userId, socketId, role) {
  if (!userId) return;
  const uid = String(userId);

  // Cancel any pending offline grace timer
  if (offlineTimers.has(uid)) {
    clearTimeout(offlineTimers.get(uid));
    offlineTimers.delete(uid);
  }

  let sockets = userSockets.get(uid);
  if (!sockets) {
    sockets = new Set();
    userSockets.set(uid, sockets);
  }
  const wasDisconnected = sockets.size === 0;
  sockets.add(socketId);

  if (role !== 'volunteer') return;

  const prev = presenceState.get(uid);
  const now = new Date();
  const nextPresence = PRESENCE_STATUS.ONLINE;

  presenceState.set(uid, {
    presence: nextPresence,
    lastSeenAt: now,
    lastPersistedAt: prev?.lastPersistedAt || 0,
    away: false,
  });

  if (wasDisconnected || prev?.presence !== nextPresence) {
    await persistPresence(uid, nextPresence, now, true);
    await emitPresenceToAdmins(io, uid);
    if (wasDisconnected) {
      handleVolunteerOnlineMidMission(io, uid).catch(() => {});
    }
  }
}

/**
 * Unregister a socket connection. Uses a 20s grace timer unless immediate=true (explicit logout).
 */
export async function unregisterSocketConnection(io, userId, socketId, role, { immediate = false } = {}) {
  if (!userId) return;
  const uid = String(userId);

  const sockets = userSockets.get(uid);
  if (sockets && socketId) {
    sockets.delete(socketId);
  }

  if (immediate) {
    if (sockets) sockets.clear();
    userSockets.delete(uid);
    if (offlineTimers.has(uid)) {
      clearTimeout(offlineTimers.get(uid));
      offlineTimers.delete(uid);
    }
    if (role === 'volunteer') {
      const now = new Date();
      presenceState.set(uid, {
        presence: PRESENCE_STATUS.OFFLINE,
        lastSeenAt: now,
        lastPersistedAt: Date.now(),
        away: false,
      });
      await persistPresence(uid, PRESENCE_STATUS.OFFLINE, now, true);
      await emitPresenceToAdmins(io, uid);
      handleVolunteerOfflineMidMission(io, uid, now).catch(() => {});
    }
    return;
  }

  if (sockets && sockets.size > 0) {
    return; // Still has another active tab/device
  }

  userSockets.delete(uid);
  if (role !== 'volunteer') return;

  if (offlineTimers.has(uid)) {
    clearTimeout(offlineTimers.get(uid));
  }

  const timer = setTimeout(async () => {
    offlineTimers.delete(uid);
    const activeSockets = userSockets.get(uid);
    if (activeSockets && activeSockets.size > 0) return;

    const now = new Date();
    presenceState.set(uid, {
      presence: PRESENCE_STATUS.OFFLINE,
      lastSeenAt: now,
      lastPersistedAt: Date.now(),
      away: false,
    });
    await persistPresence(uid, PRESENCE_STATUS.OFFLINE, now, true);
    await emitPresenceToAdmins(io, uid);
    handleVolunteerOfflineMidMission(io, uid, now).catch(() => {});
  }, GRACE_MS);

  offlineTimers.set(uid, timer);
}

/**
 * Handle periodic heartbeat ping from volunteer client.
 */
export async function handlePresencePing(io, userId, role) {
  if (!userId || role !== 'volunteer') return;
  const uid = String(userId);
  const now = new Date();
  const prev = presenceState.get(uid);

  const nextPresence = prev?.away ? PRESENCE_STATUS.AWAY : PRESENCE_STATUS.ONLINE;
  const changed = !prev || prev.presence !== nextPresence;

  presenceState.set(uid, {
    presence: nextPresence,
    lastSeenAt: now,
    lastPersistedAt: prev?.lastPersistedAt || 0,
    away: Boolean(prev?.away),
  });

  await persistPresence(uid, nextPresence, now, false);
  if (changed) {
    await emitPresenceToAdmins(io, uid);
  }
}

/**
 * Handle tab visibility change (away after 3 min hidden, online when visible).
 */
export async function handlePresenceVisibility(io, userId, role, hidden) {
  if (!userId || role !== 'volunteer') return;
  const uid = String(userId);
  const sockets = userSockets.get(uid);
  if (!sockets || sockets.size === 0) return;

  const now = new Date();
  const prev = presenceState.get(uid);
  const nextPresence = hidden ? PRESENCE_STATUS.AWAY : PRESENCE_STATUS.ONLINE;

  if (prev?.presence === nextPresence) return;

  presenceState.set(uid, {
    presence: nextPresence,
    lastSeenAt: now,
    lastPersistedAt: prev?.lastPersistedAt || 0,
    away: Boolean(hidden),
  });

  await persistPresence(uid, nextPresence, now, true);
  await emitPresenceToAdmins(io, uid);
}

/**
 * Reset all volunteers to offline on server boot (e.g. Render cold starts).
 */
export async function resetAllPresenceOnBoot() {
  try {
    userSockets.clear();
    for (const timer of offlineTimers.values()) {
      clearTimeout(timer);
    }
    offlineTimers.clear();
    presenceState.clear();

    await User.updateMany(
      { role: 'volunteer' },
      { $set: { presence: PRESENCE_STATUS.OFFLINE } }
    );
    console.log('Presence: reset all volunteers to offline on boot');
  } catch (err) {
    console.error('resetAllPresenceOnBoot error:', err.message);
  }
}

/**
 * Enrich volunteer list with live presence, effectiveState, and lastSeenAt.
 */
export async function enrichVolunteersWithPresence(volunteers) {
  if (!Array.isArray(volunteers) || volunteers.length === 0) return [];

  const userIds = volunteers
    .map((v) => (typeof v.user === 'object' ? v.user?._id : v.user))
    .filter(Boolean);

  const [openMissions, openTasks] = await Promise.all([
    Mission.find({
      status: { $in: ['active', 'in-progress', 'assigned', 'accepted', 'en_route', 'on_site'] },
      $or: [
        { volunteer: { $in: userIds } },
        { 'assignedVolunteers.volunteer': { $in: userIds } },
      ],
    })
      .select('volunteer assignedVolunteers')
      .lean(),
    Task.find({
      assignedTo: { $in: userIds },
      status: { $in: OPEN_MISSION_STATUSES },
    })
      .select('assignedTo')
      .lean(),
  ]);

  const busyUserIds = new Set();
  for (const m of openMissions) {
    if (m.volunteer) busyUserIds.add(String(m.volunteer));
    for (const av of m.assignedVolunteers || []) {
      if (av?.volunteer) busyUserIds.add(String(av.volunteer));
    }
  }
  for (const t of openTasks) {
    for (const uid of t.assignedTo || []) {
      busyUserIds.add(String(uid));
    }
  }

  return volunteers.map((v) => {
    const plain = typeof v.toObject === 'function' ? v.toObject() : { ...v };
    const userObj = typeof plain.user === 'object' ? plain.user : null;
    const uid = userObj?._id ? String(userObj._id) : plain.user ? String(plain.user) : null;

    const snap = uid ? getPresenceSnapshot(uid, userObj) : { presence: PRESENCE_STATUS.OFFLINE, lastSeenAt: null };
    const hasOpen = uid ? busyUserIds.has(uid) : false;
    const effectiveState = getEffectiveVolunteerState(plain, snap, hasOpen);

    return {
      ...plain,
      presence: snap.presence,
      lastSeenAt: snap.lastSeenAt,
      effectiveState,
    };
  });
}
