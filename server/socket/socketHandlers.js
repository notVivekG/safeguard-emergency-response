import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import SOSAlert from '../models/SOSAlert.js';
import Mission from '../models/Mission.js';
import { SOCKET_EVENTS } from '../constants/statuses.js';
import {
  registerSocketConnection,
  unregisterSocketConnection,
  handlePresencePing,
  handlePresenceVisibility,
} from '../services/presence.js';
import { handleVolunteerLocation } from '../services/missionTracking.js';

export function emitToUser(io, userId, event, data) {
  if (!io || !userId) return;
  const uid = String(userId);
  io.to(`user:${uid}`).emit(event, data);
  // Keep legacy room name in sync for existing listeners
  io.to(`user_${uid}`).emit(event, data);
}

export function emitToAdmins(io, event, data) {
  if (!io) return;
  io.to('admins').emit(event, data);
  io.to('admin_room').emit(event, data);
}

export function emitToRoom(io, room, event, data) {
  if (!io || !room) return;
  io.to(room).emit(event, data);
}

export default function setupSocketHandlers(io) {
  // Authenticate JWT in handshake if provided
  io.use(async (socket, next) => {
    try {
      const authToken =
        socket.handshake.auth?.token ||
        (socket.handshake.headers?.authorization?.startsWith('Bearer ')
          ? socket.handshake.headers.authorization.split(' ')[1]
          : null);

      if (!authToken) {
        socket.user = null;
        return next();
      }

      const decoded = jwt.verify(authToken, process.env.JWT_SECRET);
      const user = await User.findById(decoded.id).select('-password').lean();
      if (!user) {
        return next(new Error('Authentication error: user not found'));
      }

      socket.user = user;
      return next();
    } catch (err) {
      return next(new Error('Authentication error: invalid token'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.user;
    console.log(`Socket connected: ${socket.id}${user ? ` (${user.role}:${user._id})` : ' (guest)'}`);

    if (user) {
      const uid = String(user._id);
      socket.join(`user:${uid}`);
      socket.join(`user_${uid}`);

      if (user.role === 'admin') {
        socket.join('admins');
        socket.join('admin_room');
      }

      registerSocketConnection(io, uid, socket.id, user.role);
    }

    // Legacy join handlers — strictly authorized using socket.user
    socket.on('join:admin', () => {
      if (socket.user?.role !== 'admin') return;
      socket.join('admins');
      socket.join('admin_room');
    });

    socket.on('join:user', (userId) => {
      if (!socket.user) return;
      if (String(socket.user._id) !== String(userId) && socket.user.role !== 'admin') return;
      socket.join(`user:${userId}`);
      socket.join(`user_${userId}`);
    });

    socket.on('join:incident', (incidentId) => {
      if (!incidentId) return;
      socket.join(`incident:${incidentId}`);
      socket.join(`incident_${incidentId}`);
    });

    // Phase 1: Join SOS room (validates owner, admin, assigned volunteer, or trackToken)
    socket.on(SOCKET_EVENTS.SOS_JOIN, async ({ sosId, token } = {}) => {
      if (!sosId) return;
      try {
        const alert = await SOSAlert.findById(sosId).select('+trackToken').lean();
        if (!alert) return;

        const uid = socket.user ? String(socket.user._id) : null;
        const isOwner = uid && String(alert.userId) === uid;
        const isAdmin = socket.user?.role === 'admin';
        const isAssigned = uid && (alert.assignedVolunteers || []).some((v) => String(v) === uid);
        const hasValidToken = Boolean(token && alert.trackToken && token === alert.trackToken);

        if (isOwner || isAdmin || isAssigned || hasValidToken) {
          socket.join(`sos:${sosId}`);
        }
      } catch (err) {
        console.error('sos:join error:', err.message);
      }
    });

    // Phase 2: Join Mission room (validates admin, assigned volunteer, or parent owner)
    socket.on('mission:join', async ({ missionId } = {}) => {
      if (!socket.user || !missionId) return;
      try {
        const mission = await Mission.findById(missionId).lean();
        if (!mission) return;

        const uid = String(socket.user._id);
        const isAdmin = socket.user.role === 'admin';
        const isAssigned =
          (mission.volunteer && String(mission.volunteer) === uid) ||
          (mission.assignedVolunteers || []).some((v) => String(v.volunteer) === uid);
        const isOwner = mission.user && String(mission.user) === uid;

        if (isAdmin || isAssigned || isOwner) {
          socket.join(`mission:${missionId}`);
        }
      } catch (err) {
        console.error('mission:join error:', err.message);
      }
    });

    // Presence events (authenticated volunteers only)
    socket.on(SOCKET_EVENTS.PRESENCE_PING, () => {
      if (!socket.user) return;
      handlePresencePing(io, socket.user._id, socket.user.role);
    });

    // Phase 3: Live volunteer location update
    socket.on(SOCKET_EVENTS.VOLUNTEER_LOCATION, (data) => {
      handleVolunteerLocation(io, socket, data);
    });

    socket.on(SOCKET_EVENTS.PRESENCE_VISIBILITY, (data) => {
      if (!socket.user) return;
      handlePresenceVisibility(io, socket.user._id, socket.user.role, Boolean(data?.hidden));
    });

    socket.on(SOCKET_EVENTS.PRESENCE_OFFLINE, () => {
      if (!socket.user) return;
      unregisterSocketConnection(io, socket.user._id, socket.id, socket.user.role, { immediate: true });
    });

    socket.on('location:update', (data) => {
      if (!socket.user) return;
      emitToAdmins(io, 'location:updated', {
        ...data,
        userId: String(socket.user._id),
        role: socket.user.role,
      });
    });

    socket.on('chat:send', (data) => {
      if (!socket.user || !data?.incidentId) return;
      io.to(`incident:${data.incidentId}`).emit('chat:received', data);
      io.to(`incident_${data.incidentId}`).emit('chat:received', data);
    });

    // ── Legacy SOS & Mission Socket Handlers (preserved for backward compatibility) ──
    socket.on('sos:volunteer-location', async (data) => {
      if (!socket.user || !data?.sosId) return;
      const volunteerId = String(socket.user._id);
      try {
        const alert = await SOSAlert.findById(data.sosId);
        if (alert) {
          const entry = alert.acceptedBy.find(
            (v) => v.volunteer.toString() === volunteerId
          );
          if (entry) {
            entry.currentLocation = {
              lat: data.lat,
              lng: data.lng,
              updatedAt: new Date(),
            };
            await alert.save();
          }
        }

        emitToAdmins(io, 'sos:location-updated', {
          sosId: data.sosId,
          volunteerId,
          location: { lat: data.lat, lng: data.lng },
          timestamp: new Date(),
        });
      } catch (error) {
        console.error('sos:volunteer-location error:', error);
      }
    });

    socket.on('mission:accept', async (data) => {
      if (!socket.user || !data?.sosId) return;
      const volunteerId = String(socket.user._id);
      try {
        const alert = await SOSAlert.findById(data.sosId);
        if (!alert) return;

        const existing = alert.acceptedBy.find(
          (v) => v.volunteer.toString() === volunteerId
        );

        if (!existing) {
          alert.acceptedBy.push({
            volunteer: volunteerId,
            acceptedAt: new Date(),
            status: 'accepted',
          });
          if (!alert.assignedVolunteers.some((v) => v.toString() === volunteerId)) {
            alert.assignedVolunteers.push(volunteerId);
          }
          await alert.save();
        } else {
          existing.status = 'accepted';
          existing.acceptedAt = new Date();
          await alert.save();
        }

        const mission = await Mission.findOne({ sosAlert: data.sosId });
        if (mission) {
          const missionVol = mission.assignedVolunteers.find(
            (v) => v.volunteer.toString() === volunteerId
          );
          if (missionVol) {
            missionVol.status = 'accepted';
          } else {
            mission.assignedVolunteers.push({
              volunteer: volunteerId,
              assignedAt: new Date(),
              status: 'accepted',
            });
          }
          if (mission.status === 'active') {
            mission.status = 'in-progress';
          }
          await mission.save();

          const populatedMission = await Mission.findById(mission._id)
            .populate('user', 'name email phone')
            .populate('assignedVolunteers.volunteer', 'name email phone profilePhoto');

          io.emit('mission:updated', { mission: populatedMission });
        }

        emitToAdmins(io, 'sos:volunteer-status-updated', {
          sosId: data.sosId,
          volunteerId,
          status: 'accepted',
          timestamp: new Date(),
        });
      } catch (error) {
        console.error('mission:accept error:', error);
      }
    });

    socket.on('mission:status-update', async (data) => {
      if (!socket.user || !data?.missionId) return;
      const volunteerId = String(socket.user._id);
      try {
        const mission = await Mission.findById(data.missionId);
        if (!mission) return;

        const volEntry = mission.assignedVolunteers.find(
          (v) => v.volunteer.toString() === volunteerId
        );

        if (volEntry) {
          volEntry.status = data.status;
        }

        const hasActive = mission.assignedVolunteers.some((v) =>
          ['accepted', 'travelling', 'reached', 'helping'].includes(v.status)
        );
        const allCompleted =
          mission.assignedVolunteers.length > 0 &&
          mission.assignedVolunteers.every((v) => v.status === 'completed');

        if (allCompleted) {
          mission.status = 'resolved';
          mission.resolvedAt = new Date();
          mission.resolvedBy = volunteerId;
        } else if (hasActive) {
          mission.status = 'in-progress';
        }

        await mission.save();

        if (mission.sosAlert) {
          const alert = await SOSAlert.findById(mission.sosAlert);
          if (alert) {
            const sosVolEntry = alert.acceptedBy.find(
              (v) => v.volunteer.toString() === volunteerId
            );
            if (sosVolEntry) {
              sosVolEntry.status = data.status;
              await alert.save();
            }
          }
        }

        const populatedMission = await Mission.findById(mission._id)
          .populate('user', 'name email phone')
          .populate('assignedVolunteers.volunteer', 'name email phone profilePhoto');

        io.emit('mission:updated', { mission: populatedMission });
        io.emit('mission:status-changed', {
          missionId: mission._id,
          status: mission.status,
          updatedBy: volunteerId,
        });

        emitToAdmins(io, 'sos:volunteer-status-updated', {
          sosId: mission.sosAlert,
          volunteerId,
          status: data.status,
          timestamp: new Date(),
        });
      } catch (error) {
        console.error('mission:status-update error:', error);
      }
    });

    socket.on('disconnect', () => {
      console.log(`Socket disconnected: ${socket.id}`);
      if (socket.user) {
        unregisterSocketConnection(io, socket.user._id, socket.id, socket.user.role, {
          immediate: false,
        });
      }
    });
  });
}
