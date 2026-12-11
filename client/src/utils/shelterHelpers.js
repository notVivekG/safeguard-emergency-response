import { SHELTER_TYPE } from '../constants/statuses';

export const SHELTER_TYPE_META = {
  [SHELTER_TYPE.HOSPITAL]: {
    label: 'Hospital',
    color: '#EF4444',
    badgeClass: 'bg-red-500/15 text-red-600 dark:text-red-400',
    emoji: '🏥',
  },
  [SHELTER_TYPE.POLICE]: {
    label: 'Police',
    color: '#3B82F6',
    badgeClass: 'bg-blue-500/15 text-blue-600 dark:text-blue-400',
    emoji: '🚓',
  },
  [SHELTER_TYPE.FIRE_STATION]: {
    label: 'Fire Station',
    color: '#F97316',
    badgeClass: 'bg-orange-500/15 text-orange-600 dark:text-orange-400',
    emoji: '🚒',
  },
  [SHELTER_TYPE.RELIEF_CAMP]: {
    label: 'Relief Camp',
    color: '#10B981',
    badgeClass: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
    emoji: '⛺',
  },
  [SHELTER_TYPE.SHELTER]: {
    label: 'Shelter',
    color: '#8B5CF6',
    badgeClass: 'bg-purple-500/15 text-purple-600 dark:text-purple-400',
    emoji: '🏠',
  },
  [SHELTER_TYPE.COMMUNITY_CENTRE]: {
    label: 'Community Centre',
    color: '#14B8A6',
    badgeClass: 'bg-teal-500/15 text-teal-600 dark:text-teal-400',
    emoji: '🏛️',
  },
};

export function formatShelterDistance(meters) {
  if (meters == null) return '';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatShelterEta(seconds) {
  if (seconds == null) return '';
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem ? `${hrs}h ${rem}m` : `${hrs}h`;
}

export function buildGoogleMapsDirectionsUrl({ fromLat, fromLng, toLat, toLng, mode = 'driving' }) {
  const travelmode = mode === 'walking' ? 'walking' : 'driving';
  const params = new URLSearchParams({
    api: '1',
    destination: `${toLat},${toLng}`,
    travelmode,
  });
  if (typeof fromLat === 'number' && typeof fromLng === 'number') {
    params.set('origin', `${fromLat},${fromLng}`);
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}
