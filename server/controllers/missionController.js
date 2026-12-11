import { z } from 'zod';
import Mission from '../models/Mission.js';
import SOSAlert from '../models/SOSAlert.js';
import Incident from '../models/Incident.js';
import { MISSION_STATUS, MISSION_STATUS_VALUES, OPEN_MISSION_STATUSES } from '../constants/statuses.js';
import {
  createMissionsForSource,
  transitionMissionStatus,
} from '../services/missionService.js';

const TERMINAL_STATUSES = [
  MISSION_STATUS.COMPLETED,
  MISSION_STATUS.DECLINED,
  MISSION_STATUS.CANCELLED,
  MISSION_STATUS.STOOD_DOWN,
];

function sanitizeMissionLocationForViewer(mission, viewer) {
  if (!mission) return mission;
  const status = mission.status;
  if (TERMINAL_STATUSES.includes(status)) {
    const { volunteerLocation, etaSeconds, distanceMeters, etaUpdatedAt, ...rest } = mission;
    return rest;
  }
  const uid = viewer?._id ? String(viewer._id) : null;
  const isAdmin = viewer?.role === 'admin';
  const isAssignedVol = uid && mission.volunteer && String(mission.volunteer._id || mission.volunteer) === uid;

  if (isAdmin || isAssignedVol) {
    return mission;
  }

  // Sender / reporter: only sees volunteer location when status is en_route or on_site
  if ([MISSION_STATUS.EN_ROUTE, MISSION_STATUS.ON_SITE].includes(status)) {
    return mission;
  }

  const { volunteerLocation, etaSeconds, distanceMeters, etaUpdatedAt, ...rest } = mission;
  return rest;
}

const createMissionsSchema = z.object({
  sourceType: z.enum(['incident', 'sos']),
  sourceId: z.string().min(1),
  volunteerIds: z.array(z.string().min(1)).min(1, 'At least one volunteer is required'),
  title: z.string().max(200).optional(),
  description: z.string().max(2000).optional(),
  priority: z.enum(['low', 'medium', 'high', 'critical']).optional(),
});

const updateStatusSchema = z.object({
  status: z.enum(MISSION_STATUS_VALUES),
  note: z.string().max(300).optional(),
});

export const createMissions = async (req, res) => {
  try {
    const parsed = createMissionsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: parsed.error.issues?.[0]?.message || 'Invalid mission payload',
        errors: parsed.error.issues,
      });
    }

    const result = await createMissionsForSource({
      io: req.io,
      ...parsed.data,
      assignedBy: req.user._id,
    });

    res.status(201).json(result);
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message });
  }
};

export const getMyMissions = async (req, res) => {
  try {
    const missions = await Mission.find({
      $or: [
        { volunteer: req.user._id },
        { 'assignedVolunteers.volunteer': req.user._id },
      ],
    })
      .sort({ createdAt: -1 })
      .populate('user', 'name email phone')
      .populate('assignedBy', 'name')
      .populate('sosAlert', 'safetyStatus safetyUpdatedAt safetyNote status address location shareVolunteerContact')
      .populate('volunteer', 'name email phone profilePhoto presence lastSeenAt')
      .populate('assignedVolunteers.volunteer', 'name email phone profilePhoto')
      .populate('statusHistory.by', 'name role')
      .lean();

    // Enrich incident-sourced missions with incident details if needed
    const incidentIds = missions
      .filter((m) => m.sourceType === 'incident' && m.sourceId)
      .map((m) => m.sourceId);

    let incidentMap = {};
    if (incidentIds.length > 0) {
      const incidents = await Incident.find({ _id: { $in: incidentIds } })
        .select('title type severity address location status reportedBy')
        .populate('reportedBy', 'name phone')
        .lean();
      incidentMap = Object.fromEntries(incidents.map((inc) => [String(inc._id), inc]));
    }

    const enriched = missions.map((m) => {
      if (m.sourceType === 'incident' && m.sourceId) {
        return { ...m, incident: incidentMap[String(m.sourceId)] || null };
      }
      return m;
    });

    res.json(enriched);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getMissionsBySource = async (req, res) => {
  try {
    const { sourceType, sourceId } = req.params;
    if (!['incident', 'sos'].includes(sourceType)) {
      return res.status(400).json({ message: 'sourceType must be incident or sos' });
    }

    const uid = String(req.user._id);
    const isAdmin = req.user.role === 'admin';

    if (!isAdmin) {
      let isOwner = false;
      if (sourceType === 'sos') {
        const sos = await SOSAlert.findById(sourceId).select('userId assignedVolunteers').lean();
        if (!sos) return res.status(404).json({ message: 'SOS alert not found' });
        isOwner = String(sos.userId) === uid || (sos.assignedVolunteers || []).some((v) => String(v) === uid);
      } else {
        const inc = await Incident.findById(sourceId).select('reportedBy assignedVolunteers').lean();
        if (!inc) return res.status(404).json({ message: 'Incident not found' });
        isOwner = String(inc.reportedBy) === uid || (inc.assignedVolunteers || []).some((v) => String(v) === uid);
      }
      if (!isOwner) {
        return res.status(403).json({ message: 'Not authorized to view missions for this source' });
      }
    }

    const missions = await Mission.find({
      sourceType,
      sourceId,
      volunteer: { $exists: true, $ne: null },
    })
      .sort({ createdAt: -1 })
      .populate('volunteer', 'name email phone profilePhoto presence lastSeenAt')
      .populate('assignedBy', 'name')
      .populate('statusHistory.by', 'name role')
      .lean();

    res.json(missions.map((m) => sanitizeMissionLocationForViewer(m, req.user)));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getActiveMissionLocations = async (req, res) => {
  try {
    const missions = await Mission.find({
      volunteer: { $exists: true, $ne: null },
      status: { $in: [MISSION_STATUS.ACCEPTED, MISSION_STATUS.EN_ROUTE, MISSION_STATUS.ON_SITE] },
    })
      .populate('volunteer', 'name email phone profilePhoto presence lastSeenAt')
      .select('missionId sourceType sourceId title priority status location address volunteer volunteerLocation etaSeconds distanceMeters etaUpdatedAt updatedAt')
      .lean();

    res.json(missions);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getMissionById = async (req, res) => {
  try {
    const mission = await Mission.findById(req.params.id)
      .populate('user', 'name email phone')
      .populate('assignedBy', 'name')
      .populate('sosAlert', 'safetyStatus safetyUpdatedAt safetyNote status address location')
      .populate('volunteer', 'name email phone profilePhoto presence lastSeenAt')
      .populate('assignedVolunteers.volunteer', 'name email phone profilePhoto')
      .populate('statusHistory.by', 'name role')
      .lean();

    if (!mission) {
      return res.status(404).json({ message: 'Mission not found' });
    }

    const uid = String(req.user._id);
    const isAdmin = req.user.role === 'admin';
    const isAssigned =
      (mission.volunteer && String(mission.volunteer._id || mission.volunteer) === uid) ||
      (mission.assignedVolunteers || []).some((v) => String(v.volunteer?._id || v.volunteer) === uid);
    const isOwner = mission.user && String(mission.user._id || mission.user) === uid;

    if (!isAdmin && !isAssigned && !isOwner) {
      return res.status(403).json({ message: 'Not authorized to view this mission' });
    }

    res.json(sanitizeMissionLocationForViewer(mission, req.user));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const updateMissionStatus = async (req, res) => {
  try {
    const parsed = updateStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: parsed.error.issues?.[0]?.message || 'Invalid status payload',
        errors: parsed.error.issues,
      });
    }

    const updated = await transitionMissionStatus({
      io: req.io,
      missionId: req.params.id,
      nextStatus: parsed.data.status,
      actor: req.user,
      note: parsed.data.note,
    });

    res.json(updated);
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message });
  }
};
