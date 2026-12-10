export const SOS_STATUS = Object.freeze({
  ACTIVE: 'active',
  ACKNOWLEDGED: 'acknowledged',
  ASSIGNED: 'assigned',
  EN_ROUTE: 'en_route',
  ON_SITE: 'on_site',
  RESOLVED: 'resolved',
  CANCELLED: 'cancelled',
});

export const SOS_STATUS_VALUES = Object.values(SOS_STATUS);

export const MISSION_STATUS = Object.freeze({
  ASSIGNED: 'assigned',
  ACCEPTED: 'accepted',
  EN_ROUTE: 'en_route',
  ON_SITE: 'on_site',
  COMPLETED: 'completed',
  DECLINED: 'declined',
  CANCELLED: 'cancelled',
  STOOD_DOWN: 'stood_down',
});

export const MISSION_STATUS_VALUES = Object.values(MISSION_STATUS);

export const OPEN_MISSION_STATUSES = [
  MISSION_STATUS.ASSIGNED,
  MISSION_STATUS.ACCEPTED,
  MISSION_STATUS.EN_ROUTE,
  MISSION_STATUS.ON_SITE,
];

export const SAFETY_STATUS = Object.freeze({
  UNKNOWN: 'unknown',
  IN_DANGER: 'in_danger',
  SAFE_NO_HELP: 'safe_no_help',
  SAFE_NEEDS_HELP: 'safe_needs_help',
});

export const SAFETY_STATUS_VALUES = Object.values(SAFETY_STATUS);

export const SHELTER_TYPE = Object.freeze({
  HOSPITAL: 'hospital',
  POLICE: 'police',
  FIRE_STATION: 'fire_station',
  RELIEF_CAMP: 'relief_camp',
  SHELTER: 'shelter',
  COMMUNITY_CENTRE: 'community_centre',
});

export const SHELTER_TYPE_VALUES = Object.values(SHELTER_TYPE);

export const PRESENCE_STATUS = Object.freeze({
  ONLINE: 'online',
  AWAY: 'away',
  OFFLINE: 'offline',
});

export const PRESENCE_STATUS_VALUES = Object.values(PRESENCE_STATUS);

export const VOLUNTEER_STATE = Object.freeze({
  AVAILABLE: 'available',
  ON_MISSION: 'on_mission',
  BUSY: 'busy',
  AWAY: 'away',
  OFFLINE: 'offline',
});

export const VOLUNTEER_STATE_VALUES = Object.values(VOLUNTEER_STATE);

export const SOCKET_EVENTS = Object.freeze({
  // Presence
  PRESENCE_PING: 'presence:ping',
  PRESENCE_VISIBILITY: 'presence:visibility',
  PRESENCE_OFFLINE: 'presence:offline',
  PRESENCE_UPDATE: 'presence:update',

  // SOS
  SOS_ALERT: 'sos:alert',
  SOS_JOIN: 'sos:join',
  SOS_STATUS: 'sos:status',
  SOS_MESSAGE: 'sos:message',
  SOS_SAFETY: 'sos:safety',
  SOS_VOLUNTEER_UPDATE: 'sos:volunteer-update',
  SOS_RESOLVED: 'sos:resolved',

  // Missions
  MISSION_CREATED: 'mission:created',
  MISSION_STATUS: 'mission:status',
  MISSION_LOCATION: 'mission:location',
  MISSION_VOLUNTEER_OFFLINE: 'mission:volunteer-offline',
  MISSION_VOLUNTEER_ONLINE: 'mission:volunteer-online',
  VOLUNTEER_LOCATION: 'volunteer:location',

  // Shelters
  SHELTER_UPDATED: 'shelter:updated',
});
