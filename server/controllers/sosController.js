import crypto from 'crypto';
import { z } from 'zod';
import SOSAlert from '../models/SOSAlert.js';
import Mission from '../models/Mission.js';
import Notification from '../models/Notification.js';
import User from '../models/User.js';
import Volunteer from '../models/Volunteer.js';
import { notifyTelegramSOS } from '../services/telegram.js';
import { sendNotification } from '../services/firebase.js';
import { emitToUser, emitToAdmins, emitToRoom } from '../socket/socketHandlers.js';
import { SOS_STATUS, SAFETY_STATUS, SOCKET_EVENTS } from '../constants/statuses.js';

const safeSchema = z.object({
  level: z.enum([SAFETY_STATUS.SAFE_NO_HELP, SAFETY_STATUS.SAFE_NEEDS_HELP, SAFETY_STATUS.IN_DANGER]),
  note: z.string().max(200).optional(),
  token: z.string().optional(),
});

const locationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().min(0).optional(),
  token: z.string().optional(),
});

const cancelSchema = z.object({
  reason: z.string().min(2).max(200),
  token: z.string().optional(),
});

const messageSchema = z.object({
  text: z.string().min(1).max(140),
});

async function authorizeSOSTracker(sosId, req, tokenInput) {
  const alert = await SOSAlert.findById(sosId).select('+trackToken');
  if (!alert) return { alert: null, authorized: false };

  const token = tokenInput || req.query?.token || req.body?.token;
  const isOwner = req.user && alert.userId.toString() === req.user._id.toString();
  const isAdmin = req.user && req.user.role === 'admin';
  const hasValidToken = Boolean(token && alert.trackToken && token === alert.trackToken);

  return {
    alert,
    authorized: Boolean(isOwner || isAdmin || hasValidToken),
    isOwner,
    isAdmin,
  };
}

async function buildSenderSafeView(alert) {
  const populated = await SOSAlert.findById(alert._id)
    .populate('acceptedBy.volunteer', 'name phone')
    .populate('assignedVolunteers', 'name phone')
    .lean();

  const volIds = (populated.acceptedBy || [])
    .map((v) => v.volunteer?._id)
    .filter(Boolean);

  const volProfiles = volIds.length
    ? await Volunteer.find({ user: { $in: volIds } }).select('user skills').lean()
    : [];
  const skillsByUserId = new Map(volProfiles.map((p) => [String(p.user), p.skills || []]));

  const volunteers = (populated.acceptedBy || [])
    .filter((v) => v.volunteer)
    .map((v) => {
      const fullName = v.volunteer.name || 'Responder';
      const firstName = fullName.split(/\s+/)[0];
      const allowLocation = ['travelling', 'en_route', 'reached', 'helping', 'on_site'].includes(v.status);
      return {
        id: String(v.volunteer._id),
        firstName,
        skills: skillsByUserId.get(String(v.volunteer._id)) || [],
        status: v.status,
        eta: v.eta || null,
        phone: populated.shareVolunteerContact ? v.volunteer.phone || null : null,
        location: allowLocation && v.currentLocation?.lat != null ? v.currentLocation : null,
      };
    });

  return {
    _id: populated._id,
    status: populated.status,
    safetyStatus: populated.safetyStatus || SAFETY_STATUS.IN_DANGER,
    safetyUpdatedAt: populated.safetyUpdatedAt || null,
    safetyNote: populated.safetyNote || '',
    statusHistory: populated.statusHistory || [],
    location: populated.location,
    lastKnownLocation: populated.lastKnownLocation || null,
    address: populated.address,
    createdAt: populated.createdAt,
    acknowledgedAt: populated.acknowledgedAt || null,
    resolvedReason: populated.resolvedReason || null,
    shareVolunteerContact: Boolean(populated.shareVolunteerContact),
    messages: (populated.messages || []).slice().sort((a, b) => new Date(b.at) - new Date(a.at)),
    volunteers,
    missionId: populated.missionId || null,
  };
}

async function notifySenderPush(userId, title, body, data = {}) {
  try {
    const owner = await User.findById(userId).select('fcmToken').lean();
    if (owner?.fcmToken) {
      await sendNotification(owner.fcmToken, title, body, data);
    }
  } catch (err) {
    console.error('Sender FCM push error:', err.message);
  }
}

async function notifyAdminsPush(title, body, data = {}) {
  try {
    const admins = await User.find({ role: 'admin', fcmToken: { $exists: true, $ne: '' } })
      .select('fcmToken')
      .lean();
    await Promise.all(
      admins.map((a) => sendNotification(a.fcmToken, title, body, data).catch(() => {}))
    );
  } catch (err) {
    console.error('Admin FCM push error:', err.message);
  }
}

export const sendSOS = async (req, res) => {
  try {
    const { lat, lng, address } = req.body;

    if (!lat || !lng) {
      return res.status(400).json({ message: 'Location coordinates are required' });
    }

    const missionId = `MISSION-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
    const trackToken = crypto.randomBytes(32).toString('hex');
    const now = new Date();

    const alert = await SOSAlert.create({
      userId: req.user._id,
      userName: req.user.name,
      location: {
        type: 'Point',
        coordinates: [parseFloat(lng), parseFloat(lat)]
      },
      lastKnownLocation: {
        lat: parseFloat(lat),
        lng: parseFloat(lng),
        updatedAt: now,
      },
      address: address || 'Location not available',
      status: SOS_STATUS.ACTIVE,
      safetyStatus: SAFETY_STATUS.IN_DANGER,
      statusHistory: [{
        status: SOS_STATUS.ACTIVE,
        at: now,
        by: req.user._id,
        note: 'SOS triggered',
      }],
      trackToken,
      missionId
    });

    // Create linked Mission document
    const mission = await Mission.create({
      missionId,
      sosAlert: alert._id,
      user: req.user._id,
      userName: req.user.name,
      location: {
        type: 'Point',
        coordinates: [parseFloat(lng), parseFloat(lat)]
      },
      address: address || 'Location not available',
      status: 'active'
    });

    // Create persistent notification
    await Notification.create({
      title: '🚨 Emergency SOS',
      body: `${req.user.name} needs immediate help`,
      type: 'incident',
      isGlobal: true,
      relatedSOS: alert._id,
      relatedMission: mission._id,
      link: `/dashboard?sos=${alert._id}`
    });

    const payload = {
      _id: alert._id,
      userId: req.user._id,
      userName: req.user.name,
      location: { lat: parseFloat(lat), lng: parseFloat(lng) },
      address: alert.address,
      timestamp: alert.createdAt,
      missionId
    };

    // Emit ONLY to admin_room (never global broadcast to reporting user)
    req.io.to('admin_room').emit('sos:alert', payload);
    req.io.to('admin_room').emit('mission:created', { mission });

    // Notify admins via Telegram (non-blocking)
    notifyTelegramSOS({
      userName: req.user.name,
      userPhone: req.user.phone,
      address: alert.address,
      lat: parseFloat(lat),
      lng: parseFloat(lng),
      missionId,
      alertId: alert._id
    }).catch((err) => console.error('Telegram SOS notification error:', err));

    res.status(200).json({ message: 'SOS alert sent successfully', alert, trackToken });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getSOSAlerts = async (req, res) => {
  try {
    const alerts = await SOSAlert.find()
      .sort({ createdAt: -1 })
      .populate('userId', 'name email phone')
      .populate('assignedVolunteers', 'name email phone')
      .populate('acceptedBy.volunteer', 'name email phone profilePhoto');
    
    const filteredAlerts = alerts.map(alert => ({
      ...alert.toObject(),
      assignedVolunteers: (alert.assignedVolunteers ?? []).filter(v => v !== null)
    }));
    
    res.json(filteredAlerts);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const resolveSOS = async (req, res) => {
  try {
    const alert = await SOSAlert.findById(req.params.id);
    if (!alert) {
      return res.status(404).json({ message: 'SOS alert not found' });
    }
    alert.status = 'resolved';
    await alert.save();

    // Update related notifications
    await Notification.updateMany(
      { relatedSOS: alert._id },
      { read: true }
    );

    // Notify all clients that this SOS was resolved
    req.io.emit('sos:resolved', { _id: alert._id });
    res.json(alert);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const assignVolunteersToSOS = async (req, res) => {
  try {
    const { volunteerIds } = req.body;
    const alert = await SOSAlert.findById(req.params.id);
    if (!alert) {
      return res.status(404).json({ message: 'SOS alert not found' });
    }
    if (!volunteerIds || !Array.isArray(volunteerIds) || volunteerIds.length === 0) {
      return res.status(400).json({ message: 'At least one volunteer ID is required' });
    }

    // Find or create linked Mission document
    let mission = await Mission.findOne({ sosAlert: alert._id });
    if (!mission) {
      const missionId = alert.missionId || `MISSION-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
      mission = await Mission.create({
        missionId,
        sosAlert: alert._id,
        user: alert.userId,
        userName: alert.userName,
        location: alert.location,
        address: alert.address,
        status: 'active'
      });
      alert.missionId = missionId;
    }

    const User = (await import('../models/User.js')).default;

    for (const volId of volunteerIds) {
      const volIdStr = volId.toString();

      // 1. Legacy assignedVolunteers (idempotent)
      if (!alert.assignedVolunteers.some(id => id && id.toString() === volIdStr)) {
        alert.assignedVolunteers.push(volId);
      }

      // 2. acceptedBy array (idempotent)
      const existingAccepted = alert.acceptedBy.find(
        v => (v.volunteer?._id || v.volunteer)?.toString() === volIdStr
      );
      if (!existingAccepted) {
        alert.acceptedBy.push({
          volunteer: volId,
          acceptedAt: new Date(),
          status: 'assigned'
        });
      }

      // 3. Mission assignedVolunteers (idempotent)
      const existingMissionVol = mission.assignedVolunteers.find(
        v => (v.volunteer?._id || v.volunteer)?.toString() === volIdStr
      );
      if (!existingMissionVol) {
        mission.assignedVolunteers.push({
          volunteer: volId,
          assignedAt: new Date(),
          status: 'assigned'
        });
      }

      // 4. Create Notification for assigned volunteer
      await Notification.create({
        title: '🆘 Emergency SOS Assignment',
        body: `You have been assigned to an emergency SOS at ${alert.address || 'Location captured'}`,
        type: 'incident',
        isGlobal: false,
        user: volId,
        relatedSOS: alert._id,
        relatedMission: mission._id,
        link: `/missions/${mission.missionId}`
      });

      // 5. Emit socket events to volunteer's room
      const payload = {
        _id: alert._id,
        sosId: alert._id,
        userId: alert.userId,
        userName: alert.userName,
        location: {
          lat: alert.location?.coordinates?.[1] || alert.location?.lat,
          lng: alert.location?.coordinates?.[0] || alert.location?.lng
        },
        address: alert.address,
        timestamp: alert.createdAt,
        missionId: mission.missionId,
        volunteerId: volIdStr
      };

      req.io.to(`user_${volIdStr}`).emit('sos:assigned', payload);
      req.io.to(`user_${volIdStr}`).emit('sos:alert', payload);
    }

    const now = new Date();
    if (alert.status === SOS_STATUS.ACTIVE) {
      alert.acknowledgedBy = req.user._id;
      alert.acknowledgedAt = now;
      alert.statusHistory.push({
        status: SOS_STATUS.ACKNOWLEDGED,
        at: now,
        by: req.user._id,
        note: 'Received by team',
      });
    }
    if ([SOS_STATUS.ACTIVE, SOS_STATUS.ACKNOWLEDGED].includes(alert.status)) {
      alert.status = SOS_STATUS.ASSIGNED;
      alert.statusHistory.push({
        status: SOS_STATUS.ASSIGNED,
        at: now,
        by: req.user._id,
        note: `Assigned ${volunteerIds.length} volunteer(s)`,
      });
    }

    await alert.save();
    await mission.save();

    emitToUser(req.io, alert.userId, SOCKET_EVENTS.SOS_STATUS, {
      sosId: alert._id,
      status: alert.status,
      at: now,
    });
    emitToRoom(req.io, `sos:${alert._id}`, SOCKET_EVENTS.SOS_STATUS, {
      sosId: alert._id,
      status: alert.status,
      at: now,
    });

    await Notification.create({
      title: '🛟 Help Assigned to Your SOS',
      body: 'Emergency responders have been assigned to your SOS.',
      type: 'incident',
      isGlobal: false,
      user: alert.userId,
      relatedSOS: alert._id,
      relatedMission: mission._id,
      link: `/sos/${alert._id}`,
    });
    notifySenderPush(alert.userId, 'Help Assigned', 'Responders have been assigned to your SOS.', {
      sosId: String(alert._id),
    });

    const populatedMission = await Mission.findById(mission._id)
      .populate('user', 'name email phone')
      .populate('assignedVolunteers.volunteer', 'name email phone profilePhoto');

    for (const volId of volunteerIds) {
      req.io.to(`user_${volId}`).emit('mission:created', { mission: populatedMission });
      req.io.to(`user_${volId}`).emit('mission:updated', { mission: populatedMission });
    }

    const populatedAlert = await SOSAlert.findById(alert._id)
      .populate('userId', 'name email phone')
      .populate('assignedVolunteers', 'name email phone')
      .populate('acceptedBy.volunteer', 'name email phone profilePhoto');

    // Notify admin room of updated SOS
    req.io.to('admin_room').emit('sos:updated', populatedAlert);

    res.json(populatedAlert);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const clearSOS = async (req, res) => {
  try {
    const alert = await SOSAlert.findById(req.params.id);
    if (!alert) {
      return res.status(404).json({ message: 'SOS alert not found' });
    }
    alert.status = 'resolved';
    alert.clearedBy = req.user._id;
    alert.clearedAt = new Date();
    await alert.save();

    // Update related mission
    await Mission.findOneAndUpdate(
      { sosAlert: alert._id },
      { status: 'resolved', resolvedAt: new Date(), resolvedBy: req.user._id }
    );

    // Update related notifications
    await Notification.updateMany(
      { relatedSOS: alert._id },
      { read: true }
    );

    req.io.emit('sos:cleared', { sosId: alert._id, clearedBy: req.user._id });
    res.json({ message: 'SOS alert cleared', alert });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const bulkClearSOS = async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || ids.length === 0) {
      return res.status(400).json({ message: 'No SOS IDs provided' });
    }

    await SOSAlert.updateMany(
      { _id: { $in: ids } },
      { status: 'resolved', clearedBy: req.user._id, clearedAt: new Date() }
    );

    // Update related missions
    await Mission.updateMany(
      { sosAlert: { $in: ids } },
      { status: 'resolved', resolvedAt: new Date(), resolvedBy: req.user._id }
    );

    // Update related notifications
    await Notification.updateMany(
      { relatedSOS: { $in: ids } },
      { read: true }
    );

    req.io.emit('sos:bulk-cleared', { ids });
    res.json({ message: `${ids.length} SOS alerts cleared` });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const deleteSOS = async (req, res) => {
  try {
    const alert = await SOSAlert.findByIdAndDelete(req.params.id);
    if (!alert) {
      return res.status(404).json({ message: 'SOS alert not found' });
    }

    // Delete related mission and notifications
    await Mission.deleteMany({ sosAlert: req.params.id });
    await Notification.deleteMany({ relatedSOS: req.params.id });

    req.io.emit('sos:deleted', { sosId: req.params.id });
    res.json({ message: 'SOS alert deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const updateVolunteerStatus = async (req, res) => {
  try {
    const { status, location } = req.body;
    const validStatuses = ['assigned', 'accepted', 'travelling', 'reached', 'helping', 'completed'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }

    const alert = await SOSAlert.findById(req.params.id);
    if (!alert) {
      return res.status(404).json({ message: 'SOS alert not found' });
    }

    const volunteerEntry = alert.acceptedBy.find(
      v => v.volunteer.toString() === req.user._id.toString()
    );

    if (volunteerEntry) {
      volunteerEntry.status = status;
      if (location) {
        volunteerEntry.currentLocation = {
          lat: location.lat,
          lng: location.lng,
          updatedAt: new Date()
        };
      }
    } else {
      // Add new entry if volunteer not yet in acceptedBy
      alert.acceptedBy.push({
        volunteer: req.user._id,
        acceptedAt: new Date(),
        status,
        currentLocation: location ? { lat: location.lat, lng: location.lng, updatedAt: new Date() } : undefined
      });
    }

    await alert.save();

    // Update mission too
    await Mission.findOneAndUpdate(
      { sosAlert: alert._id, 'assignedVolunteers.volunteer': req.user._id },
      { $set: { 'assignedVolunteers.$.status': status } }
    );

    const eventPayload = {
      sosId: alert._id,
      volunteerId: req.user._id,
      status,
      timestamp: new Date()
    };

    req.io.to('admin_room').emit('sos:volunteer-status-updated', eventPayload);
    req.io.to(`user_${req.user._id}`).emit('sos:volunteer-status-updated', eventPayload);

    res.json({ message: 'Volunteer status updated', alert });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getMissionBySOS = async (req, res) => {
  try {
    let mission = await Mission.findOne({ sosAlert: req.params.id })
      .populate('user', 'name email phone')
      .populate('assignedVolunteers.volunteer', 'name email phone profilePhoto');

    if (!mission) {
      // Create mission if it doesn't exist (for legacy SOS alerts)
      const alert = await SOSAlert.findById(req.params.id).populate('userId', 'name');
      if (!alert) {
        return res.status(404).json({ message: 'SOS alert not found' });
      }

      const missionId = `MISSION-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
      mission = await Mission.create({
        missionId,
        sosAlert: alert._id,
        user: alert.userId._id || alert.userId,
        userName: alert.userName,
        location: alert.location,
        address: alert.address,
        status: alert.status === 'resolved' ? 'resolved' : 'active'
      });

      alert.missionId = missionId;
      await alert.save();

      mission = await Mission.findById(mission._id)
        .populate('user', 'name email phone')
        .populate('assignedVolunteers.volunteer', 'name email phone profilePhoto');
    }

    res.json(mission);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const updateVolunteerLocation = async (req, res) => {
  try {
    const { lat, lng } = req.body;
    if (!lat || !lng) {
      return res.status(400).json({ message: 'Location coordinates required' });
    }

    const alert = await SOSAlert.findById(req.params.id);
    if (!alert) {
      return res.status(404).json({ message: 'SOS alert not found' });
    }

    const volunteerEntry = alert.acceptedBy.find(
      v => v.volunteer.toString() === req.user._id.toString()
    );

    if (volunteerEntry) {
      volunteerEntry.currentLocation = {
        lat: parseFloat(lat),
        lng: parseFloat(lng),
        updatedAt: new Date()
      };
      await alert.save();
    }

    req.io.to('admin_room').emit('sos:location-updated', {
      sosId: alert._id,
      volunteerId: req.user._id,
      location: { lat: parseFloat(lat), lng: parseFloat(lng) },
      timestamp: new Date()
    });

    res.json({ message: 'Location updated' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ── Phase 1: SOS Tracking, Safety Reporting & Admin Actions ────────────────

export const getMySOS = async (req, res) => {
  try {
    const alerts = await SOSAlert.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .select('-trackToken')
      .lean();
    res.json(alerts);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getSOSTrack = async (req, res) => {
  try {
    const { alert, authorized, isAdmin } = await authorizeSOSTracker(req.params.id, req);
    if (!alert) return res.status(404).json({ message: 'SOS alert not found' });
    if (!authorized) return res.status(403).json({ message: 'Not authorized to view this SOS' });

    // Auto-acknowledge when an admin first opens an active SOS
    if (isAdmin && alert.status === SOS_STATUS.ACTIVE) {
      const now = new Date();
      alert.status = SOS_STATUS.ACKNOWLEDGED;
      alert.acknowledgedBy = req.user._id;
      alert.acknowledgedAt = now;
      alert.statusHistory.push({
        status: SOS_STATUS.ACKNOWLEDGED,
        at: now,
        by: req.user._id,
        note: 'Received by admin',
      });
      await alert.save();

      emitToUser(req.io, alert.userId, SOCKET_EVENTS.SOS_STATUS, {
        sosId: alert._id,
        status: alert.status,
        at: now,
      });
      emitToRoom(req.io, `sos:${alert._id}`, SOCKET_EVENTS.SOS_STATUS, {
        sosId: alert._id,
        status: alert.status,
        at: now,
      });
      emitToAdmins(req.io, SOCKET_EVENTS.SOS_STATUS, {
        sosId: alert._id,
        status: alert.status,
        at: now,
      });
    }

    const view = await buildSenderSafeView(alert);
    res.json(view);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getSOSTrackByToken = async (req, res) => {
  try {
    const { token } = req.params;
    if (!token || token.length < 32) {
      return res.status(400).json({ message: 'Invalid tracking token' });
    }
    const alert = await SOSAlert.findOne({ trackToken: token }).select('+trackToken');
    if (!alert) {
      return res.status(404).json({ message: 'SOS alert not found' });
    }
    const view = await buildSenderSafeView(alert);
    res.json(view);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const reportSafety = async (req, res) => {
  try {
    const parsed = safeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: 'Invalid safety report payload', errors: parsed.error.flatten() });
    }

    const { alert, authorized } = await authorizeSOSTracker(req.params.id, req, parsed.data.token);
    if (!alert) return res.status(404).json({ message: 'SOS alert not found' });
    if (!authorized) return res.status(403).json({ message: 'Not authorized' });

    const now = new Date();
    const { level, note } = parsed.data;
    alert.safetyStatus = level;
    alert.safetyUpdatedAt = now;
    alert.safetyNote = note || '';
    alert.statusHistory.push({
      status: `safety:${level}`,
      at: now,
      by: req.user?._id || alert.userId,
      note: note || `Sender reported ${level}`,
    });
    await alert.save();

    const safetyPayload = {
      sosId: alert._id,
      safetyStatus: level,
      note: alert.safetyNote,
      at: now,
    };

    emitToAdmins(req.io, SOCKET_EVENTS.SOS_SAFETY, safetyPayload);
    emitToRoom(req.io, `sos:${alert._id}`, SOCKET_EVENTS.SOS_SAFETY, safetyPayload);
    for (const volId of alert.assignedVolunteers || []) {
      emitToUser(req.io, volId, SOCKET_EVENTS.SOS_SAFETY, safetyPayload);
    }

    const label =
      level === SAFETY_STATUS.SAFE_NO_HELP
        ? 'Sender reports SAFE (no help needed)'
        : level === SAFETY_STATUS.SAFE_NEEDS_HELP
          ? 'Sender is safe but still needs help'
          : 'Sender reports STILL IN DANGER';

    await Notification.create({
      title: level === SAFETY_STATUS.IN_DANGER ? '🚨 SOS Priority Raised' : '🟢 SOS Safety Update',
      body: `${alert.userName}: ${label}${note ? ` — "${note}"` : ''}`,
      type: 'incident',
      isGlobal: true,
      relatedSOS: alert._id,
      link: `/admin?sos=${alert._id}`,
    });
    notifyAdminsPush('SOS Safety Update', `${alert.userName}: ${label}`, {
      sosId: String(alert._id),
      safetyStatus: level,
    });

    const view = await buildSenderSafeView(alert);
    res.json(view);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const updateSenderLocation = async (req, res) => {
  try {
    const parsed = locationSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: 'Invalid coordinates' });
    }

    const { alert, authorized } = await authorizeSOSTracker(req.params.id, req, parsed.data.token);
    if (!alert) return res.status(404).json({ message: 'SOS alert not found' });
    if (!authorized) return res.status(403).json({ message: 'Not authorized' });
    if ([SOS_STATUS.RESOLVED, SOS_STATUS.CANCELLED].includes(alert.status)) {
      return res.status(400).json({ message: 'SOS is already closed' });
    }

    const now = new Date();
    alert.lastKnownLocation = {
      lat: parsed.data.lat,
      lng: parsed.data.lng,
      accuracy: parsed.data.accuracy,
      updatedAt: now,
    };
    await alert.save();

    emitToAdmins(req.io, 'sos:sender-location', {
      sosId: alert._id,
      location: alert.lastKnownLocation,
    });
    emitToRoom(req.io, `sos:${alert._id}`, 'sos:sender-location', {
      sosId: alert._id,
      location: alert.lastKnownLocation,
    });

    res.json({ ok: true, lastKnownLocation: alert.lastKnownLocation });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const cancelSOS = async (req, res) => {
  try {
    const parsed = cancelSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: 'Cancellation reason is required (min 2 chars)' });
    }

    const { alert, authorized } = await authorizeSOSTracker(req.params.id, req, parsed.data.token);
    if (!alert) return res.status(404).json({ message: 'SOS alert not found' });
    if (!authorized) return res.status(403).json({ message: 'Not authorized' });
    if ([SOS_STATUS.RESOLVED, SOS_STATUS.CANCELLED].includes(alert.status)) {
      return res.status(400).json({ message: 'SOS is already closed' });
    }

    const now = new Date();
    alert.status = SOS_STATUS.CANCELLED;
    alert.resolvedReason = 'false_alarm';
    alert.clearedAt = now;
    alert.statusHistory.push({
      status: SOS_STATUS.CANCELLED,
      at: now,
      by: req.user?._id || alert.userId,
      note: parsed.data.reason,
    });
    await alert.save();

    await Mission.updateMany(
      { sosAlert: alert._id },
      { $set: { status: 'cancelled', resolvedAt: now } }
    );

    const payload = { sosId: alert._id, status: SOS_STATUS.CANCELLED, at: now };
    emitToAdmins(req.io, SOCKET_EVENTS.SOS_STATUS, payload);
    emitToUser(req.io, alert.userId, SOCKET_EVENTS.SOS_STATUS, payload);
    emitToRoom(req.io, `sos:${alert._id}`, SOCKET_EVENTS.SOS_STATUS, payload);

    const view = await buildSenderSafeView(alert);
    res.json(view);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const acknowledgeSOS = async (req, res) => {
  try {
    const alert = await SOSAlert.findById(req.params.id);
    if (!alert) return res.status(404).json({ message: 'SOS alert not found' });

    const now = new Date();
    if (alert.status === SOS_STATUS.ACTIVE) {
      alert.status = SOS_STATUS.ACKNOWLEDGED;
    }
    if (!alert.acknowledgedAt) {
      alert.acknowledgedBy = req.user._id;
      alert.acknowledgedAt = now;
      alert.statusHistory.push({
        status: SOS_STATUS.ACKNOWLEDGED,
        at: now,
        by: req.user._id,
        note: 'Received by team',
      });
    }
    await alert.save();

    const payload = { sosId: alert._id, status: alert.status, at: now };
    emitToUser(req.io, alert.userId, SOCKET_EVENTS.SOS_STATUS, payload);
    emitToRoom(req.io, `sos:${alert._id}`, SOCKET_EVENTS.SOS_STATUS, payload);
    emitToAdmins(req.io, SOCKET_EVENTS.SOS_STATUS, payload);

    await Notification.create({
      title: '✅ SOS Received',
      body: 'Emergency team has received your SOS and is reviewing it.',
      type: 'incident',
      isGlobal: false,
      user: alert.userId,
      relatedSOS: alert._id,
      link: `/sos/${alert._id}`,
    });
    notifySenderPush(alert.userId, 'SOS Received', 'Emergency team has received your SOS.', {
      sosId: String(alert._id),
    });

    res.json(alert);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const sendSOSMessage = async (req, res) => {
  try {
    const parsed = messageSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: 'Message text is required (max 140 chars)' });
    }

    const alert = await SOSAlert.findById(req.params.id);
    if (!alert) return res.status(404).json({ message: 'SOS alert not found' });

    const now = new Date();
    const msg = { text: parsed.data.text, at: now, by: req.user._id };
    alert.messages.push(msg);
    await alert.save();

    const payload = { sosId: alert._id, text: msg.text, at: now };
    emitToUser(req.io, alert.userId, SOCKET_EVENTS.SOS_MESSAGE, payload);
    emitToRoom(req.io, `sos:${alert._id}`, SOCKET_EVENTS.SOS_MESSAGE, payload);

    await Notification.create({
      title: '💬 Message from Emergency Team',
      body: msg.text,
      type: 'incident',
      isGlobal: false,
      user: alert.userId,
      relatedSOS: alert._id,
      link: `/sos/${alert._id}`,
    });
    notifySenderPush(alert.userId, 'Message from Emergency Team', msg.text, {
      sosId: String(alert._id),
    });

    res.json(msg);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const standDownSOS = async (req, res) => {
  try {
    const alert = await SOSAlert.findById(req.params.id);
    if (!alert) return res.status(404).json({ message: 'SOS alert not found' });

    const now = new Date();
    alert.status = SOS_STATUS.RESOLVED;
    alert.resolvedReason = 'sender_safe';
    alert.clearedBy = req.user._id;
    alert.clearedAt = now;
    alert.statusHistory.push({
      status: SOS_STATUS.RESOLVED,
      at: now,
      by: req.user._id,
      note: 'Admin confirmed sender safe & stood down volunteers',
    });

    for (const entry of alert.acceptedBy || []) {
      if (!['completed', 'declined', 'cancelled', 'stood_down'].includes(entry.status)) {
        entry.status = 'stood_down';
      }
    }
    await alert.save();

    const mission = await Mission.findOne({ sosAlert: alert._id });
    if (mission) {
      mission.status = 'resolved';
      mission.resolvedAt = now;
      mission.resolvedBy = req.user._id;
      for (const mv of mission.assignedVolunteers || []) {
        if (!['completed', 'declined', 'cancelled', 'stood_down'].includes(mv.status)) {
          mv.status = 'stood_down';
        }
      }
      await mission.save();
    }

    const statusPayload = { sosId: alert._id, status: SOS_STATUS.RESOLVED, at: now, resolvedReason: 'sender_safe' };
    emitToUser(req.io, alert.userId, SOCKET_EVENTS.SOS_STATUS, statusPayload);
    emitToRoom(req.io, `sos:${alert._id}`, SOCKET_EVENTS.SOS_STATUS, statusPayload);
    emitToAdmins(req.io, SOCKET_EVENTS.SOS_STATUS, statusPayload);
    req.io.emit('sos:resolved', { _id: alert._id });

    await Notification.create({
      title: '🟢 SOS Closed — Sender Safe',
      body: 'Your SOS has been closed after confirming you are safe.',
      type: 'incident',
      isGlobal: false,
      user: alert.userId,
      relatedSOS: alert._id,
      link: `/sos/${alert._id}`,
    });
    notifySenderPush(alert.userId, 'SOS Closed', 'Your SOS has been closed. Stay safe!', {
      sosId: String(alert._id),
    });

    for (const volId of alert.assignedVolunteers || []) {
      emitToUser(req.io, volId, SOCKET_EVENTS.MISSION_STATUS, {
        missionId: mission?._id,
        sosId: alert._id,
        status: 'stood_down',
        at: now,
      });
      await Notification.create({
        title: '🛟 Mission Stood Down',
        body: `${alert.userName} is confirmed safe. You have been stood down.`,
        type: 'incident',
        isGlobal: false,
        user: volId,
        relatedSOS: alert._id,
        link: '/missions',
      });
    }

    res.json({ message: 'Volunteers stood down and SOS resolved', alert });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
