import Mission from '../models/Mission.js';
import SOSAlert from '../models/SOSAlert.js';
import { emitToUser, emitToAdmins, emitToRoom } from '../socket/socketHandlers.js';
import { SOS_STATUS, SOCKET_EVENTS } from '../constants/statuses.js';

export const getMyMissions = async (req, res) => {
  try {
    const missions = await Mission.find({
      'assignedVolunteers.volunteer': req.user._id
    })
      .sort({ createdAt: -1 })
      .populate('user', 'name email phone')
      .populate('sosAlert', 'safetyStatus safetyUpdatedAt safetyNote status')
      .populate('assignedVolunteers.volunteer', 'name email phone profilePhoto');

    res.json(missions);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getMissionById = async (req, res) => {
  try {
    const mission = await Mission.findById(req.params.id)
      .populate('user', 'name email phone')
      .populate('sosAlert', 'safetyStatus safetyUpdatedAt safetyNote status')
      .populate('assignedVolunteers.volunteer', 'name email phone profilePhoto');

    if (!mission) {
      return res.status(404).json({ message: 'Mission not found' });
    }

    res.json(mission);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const updateMissionStatus = async (req, res) => {
  try {
    const { status } = req.body;
    const validStatuses = ['assigned', 'accepted', 'travelling', 'reached', 'helping', 'completed'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }

    const mission = await Mission.findById(req.params.id);
    if (!mission) {
      return res.status(404).json({ message: 'Mission not found' });
    }

    // Update the volunteer's status within assignedVolunteers
    const volEntry = mission.assignedVolunteers.find(
      v => v.volunteer.toString() === req.user._id.toString()
    );

    if (volEntry) {
      volEntry.status = status;
    }

    // If any volunteer is active, mission is in-progress
    const hasActive = mission.assignedVolunteers.some(
      v => ['accepted', 'travelling', 'reached', 'helping'].includes(v.status)
    );
    const allCompleted = mission.assignedVolunteers.length > 0 &&
      mission.assignedVolunteers.every(v => v.status === 'completed');

    if (allCompleted) {
      mission.status = 'resolved';
      mission.resolvedAt = new Date();
      mission.resolvedBy = req.user._id;
    } else if (hasActive) {
      mission.status = 'in-progress';
    }

    await mission.save();

    // Also update the linked SOS alert's acceptedBy and aggregate status
    if (mission.sosAlert) {
      const alert = await SOSAlert.findById(mission.sosAlert);
      if (alert) {
        const sosVolEntry = alert.acceptedBy.find(
          v => v.volunteer.toString() === req.user._id.toString()
        );
        if (sosVolEntry) {
          sosVolEntry.status = status;
        }

        const statuses = (alert.acceptedBy || []).map(v => v.status);
        let nextSosStatus = alert.status;
        if (statuses.length > 0 && statuses.every(s => s === 'completed')) {
          nextSosStatus = SOS_STATUS.RESOLVED;
          alert.resolvedReason = alert.resolvedReason || 'help_arrived';
        } else if (statuses.some(s => ['reached', 'helping', 'on_site'].includes(s))) {
          nextSosStatus = SOS_STATUS.ON_SITE;
        } else if (statuses.some(s => ['travelling', 'en_route'].includes(s))) {
          nextSosStatus = SOS_STATUS.EN_ROUTE;
        } else if (statuses.some(s => s === 'accepted')) {
          nextSosStatus = SOS_STATUS.ASSIGNED;
        }

        const now = new Date();
        if (nextSosStatus !== alert.status) {
          alert.status = nextSosStatus;
          alert.statusHistory.push({
            status: nextSosStatus,
            at: now,
            by: req.user._id,
            note: `Volunteer status: ${status}`,
          });
        }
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

        const volUpdate = {
          sosId: alert._id,
          volunteerId: req.user._id,
          status,
          at: now,
        };
        emitToUser(req.io, alert.userId, SOCKET_EVENTS.SOS_VOLUNTEER_UPDATE, volUpdate);
        emitToRoom(req.io, `sos:${alert._id}`, SOCKET_EVENTS.SOS_VOLUNTEER_UPDATE, volUpdate);
      }
    }

    const populatedMission = await Mission.findById(mission._id)
      .populate('user', 'name email phone')
      .populate('sosAlert', 'safetyStatus safetyUpdatedAt safetyNote status')
      .populate('assignedVolunteers.volunteer', 'name email phone profilePhoto');

    req.io.emit('mission:status-changed', {
      missionId: mission._id,
      status: mission.status,
      updatedBy: req.user._id
    });
    req.io.emit('mission:updated', { mission: populatedMission });

    // Emit to admin room for SOS tracking
    req.io.to('admin_room').emit('sos:volunteer-status-updated', {
      sosId: mission.sosAlert,
      volunteerId: req.user._id,
      status,
      timestamp: new Date()
    });

    res.json(populatedMission);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
