export const SOS_STATUS = Object.freeze({
  ACTIVE: 'active',
  ACKNOWLEDGED: 'acknowledged',
  ASSIGNED: 'assigned',
  EN_ROUTE: 'en_route',
  ON_SITE: 'on_site',
  RESOLVED: 'resolved',
  CANCELLED: 'cancelled',
});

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

export const SAFETY_STATUS = Object.freeze({
  UNKNOWN: 'unknown',
  IN_DANGER: 'in_danger',
  SAFE_NO_HELP: 'safe_no_help',
  SAFE_NEEDS_HELP: 'safe_needs_help',
});

export const SHELTER_TYPE = Object.freeze({
  HOSPITAL: 'hospital',
  POLICE: 'police',
  FIRE_STATION: 'fire_station',
  RELIEF_CAMP: 'relief_camp',
  SHELTER: 'shelter',
  COMMUNITY_CENTRE: 'community_centre',
});

export const PRESENCE_STATUS = Object.freeze({
  ONLINE: 'online',
  AWAY: 'away',
  OFFLINE: 'offline',
});

export const VOLUNTEER_STATE = Object.freeze({
  AVAILABLE: 'available',
  ON_MISSION: 'on_mission',
  BUSY: 'busy',
  AWAY: 'away',
  OFFLINE: 'offline',
});

export const SOCKET_EVENTS = Object.freeze({
  PRESENCE_PING: 'presence:ping',
  PRESENCE_VISIBILITY: 'presence:visibility',
  PRESENCE_OFFLINE: 'presence:offline',
  PRESENCE_UPDATE: 'presence:update',

  SOS_ALERT: 'sos:alert',
  SOS_JOIN: 'sos:join',
  SOS_STATUS: 'sos:status',
  SOS_MESSAGE: 'sos:message',
  SOS_SAFETY: 'sos:safety',
  SOS_VOLUNTEER_UPDATE: 'sos:volunteer-update',
  SOS_RESOLVED: 'sos:resolved',

  MISSION_CREATED: 'mission:created',
  MISSION_STATUS: 'mission:status',
  MISSION_LOCATION: 'mission:location',
  MISSION_VOLUNTEER_OFFLINE: 'mission:volunteer-offline',
  MISSION_VOLUNTEER_ONLINE: 'mission:volunteer-online',
  VOLUNTEER_LOCATION: 'volunteer:location',

  SHELTER_UPDATED: 'shelter:updated',
});

export const STATUS_META = Object.freeze({
  // SOS & Incident statuses
  active: {
    label: 'Active',
    color: 'red',
    icon: 'AlertTriangle',
    sortOrder: 1,
  },
  acknowledged: {
    label: 'Acknowledged',
    color: 'amber',
    icon: 'Eye',
    sortOrder: 2,
  },
  investigating: {
    label: 'Investigating',
    color: 'blue',
    icon: 'Search',
    sortOrder: 2,
  },
  assigned: {
    label: 'Assigned',
    color: 'indigo',
    icon: 'UserCheck',
    sortOrder: 3,
  },
  accepted: {
    label: 'Accepted',
    color: 'blue',
    icon: 'CheckCircle2',
    sortOrder: 4,
  },
  en_route: {
    label: 'En Route',
    color: 'purple',
    icon: 'Navigation',
    sortOrder: 5,
  },
  travelling: {
    label: 'En Route',
    color: 'purple',
    icon: 'Navigation',
    sortOrder: 5,
  },
  'in-progress': {
    label: 'In Progress',
    color: 'purple',
    icon: 'Navigation',
    sortOrder: 5,
  },
  on_site: {
    label: 'On Site',
    color: 'cyan',
    icon: 'MapPin',
    sortOrder: 6,
  },
  reached: {
    label: 'On Site',
    color: 'cyan',
    icon: 'MapPin',
    sortOrder: 6,
  },
  helping: {
    label: 'On Site',
    color: 'cyan',
    icon: 'MapPin',
    sortOrder: 6,
  },
  completed: {
    label: 'Completed',
    color: 'green',
    icon: 'CheckCheck',
    sortOrder: 7,
  },
  resolved: {
    label: 'Resolved',
    color: 'green',
    icon: 'CheckCircle',
    sortOrder: 8,
  },
  declined: {
    label: 'Declined',
    color: 'gray',
    icon: 'XCircle',
    sortOrder: 9,
  },
  cancelled: {
    label: 'Cancelled',
    color: 'gray',
    icon: 'Ban',
    sortOrder: 10,
  },
  stood_down: {
    label: 'Stood Down',
    color: 'teal',
    icon: 'ShieldCheck',
    sortOrder: 11,
  },

  // Safety statuses
  unknown: {
    label: 'Unknown',
    color: 'gray',
    icon: 'HelpCircle',
    sortOrder: 1,
  },
  in_danger: {
    label: 'In Danger',
    color: 'red',
    icon: 'AlertOctagon',
    sortOrder: 2,
  },
  safe_needs_help: {
    label: 'Safe · Needs Help',
    color: 'amber',
    icon: 'ShieldAlert',
    sortOrder: 3,
  },
  safe_no_help: {
    label: 'Sender Safe',
    color: 'green',
    icon: 'ShieldCheck',
    sortOrder: 4,
  },

  // Presence & volunteer states
  online: {
    label: 'Online',
    color: 'green',
    icon: 'CircleDot',
    sortOrder: 1,
  },
  available: {
    label: 'Available',
    color: 'green',
    icon: 'CheckCircle2',
    sortOrder: 1,
  },
  on_mission: {
    label: 'On Mission',
    color: 'blue',
    icon: 'Navigation',
    sortOrder: 2,
  },
  busy: {
    label: 'Busy',
    color: 'amber',
    icon: 'Clock',
    sortOrder: 3,
  },
  away: {
    label: 'Away',
    color: 'amber',
    icon: 'Moon',
    sortOrder: 4,
  },
  offline: {
    label: 'Offline',
    color: 'gray',
    icon: 'WifiOff',
    sortOrder: 5,
  },

  // Shelter types
  hospital: {
    label: 'Hospital',
    color: 'red',
    icon: 'Cross',
    sortOrder: 1,
  },
  police: {
    label: 'Police',
    color: 'blue',
    icon: 'Shield',
    sortOrder: 2,
  },
  fire_station: {
    label: 'Fire Station',
    color: 'amber',
    icon: 'Flame',
    sortOrder: 3,
  },
  relief_camp: {
    label: 'Relief Camp',
    color: 'green',
    icon: 'Tent',
    sortOrder: 4,
  },
  shelter: {
    label: 'Shelter',
    color: 'indigo',
    icon: 'Home',
    sortOrder: 5,
  },
  community_centre: {
    label: 'Community Centre',
    color: 'purple',
    icon: 'Building2',
    sortOrder: 6,
  },
});

export const getStatusMeta = (status) => {
  const key = typeof status === 'string' ? status.toLowerCase() : '';
  return (
    STATUS_META[key] || {
      label: status || 'Unknown',
      color: 'gray',
      icon: 'Circle',
      sortOrder: 99,
    }
  );
};
