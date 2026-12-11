import axios from 'axios';

const DEFAULT_OSRM_URL = 'https://router.project-osrm.org';
const ROUTE_CACHE_TTL_MS = 60_000;
const MISSION_ETA_INTERVAL_MS = 30_000;
const FALLBACK_SPEED_MPS = (25 * 1000) / 3600; // 25 km/h

// In-memory route cache: key -> { data, expiresAt }
const routeCache = new Map();
// Per-mission ETA throttle: missionId -> { lastComputedAt, data }
const missionEtaCache = new Map();

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function buildFallbackRoute(from, to) {
  const distanceMeters = Math.round(haversineMeters(from.lat, from.lng, to.lat, to.lng));
  const durationSeconds = Math.max(30, Math.round(distanceMeters / FALLBACK_SPEED_MPS));
  return {
    distanceMeters,
    durationSeconds,
    geometry: {
      type: 'LineString',
      coordinates: [
        [from.lng, from.lat],
        [to.lng, to.lat],
      ],
    },
    fallback: true,
  };
}

/**
 * Provider abstraction returning { distanceMeters, durationSeconds, geometry, fallback }.
 */
export async function getRoute(from, to, profile = 'driving') {
  if (
    !from || !to ||
    typeof from.lat !== 'number' || typeof from.lng !== 'number' ||
    typeof to.lat !== 'number' || typeof to.lng !== 'number'
  ) {
    return null;
  }

  const osrmProfile = profile === 'walking' ? 'foot' : 'driving';
  const cacheKey = `${osrmProfile}:${from.lat.toFixed(4)},${from.lng.toFixed(4)}->${to.lat.toFixed(4)},${to.lng.toFixed(4)}`;
  const cached = routeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const baseUrl = (process.env.OSRM_BASE_URL || DEFAULT_OSRM_URL).replace(/\/+$/, '');
  const url = `${baseUrl}/route/v1/${osrmProfile}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;

  try {
    const res = await axios.get(url, {
      timeout: 5000,
      headers: {
        'User-Agent': 'SafeGuard-Emergency-Platform/2.0',
      },
    });

    const route = res.data?.routes?.[0];
    if (!route) {
      return buildFallbackRoute(from, to);
    }

    const result = {
      distanceMeters: Math.round(route.distance),
      durationSeconds: Math.round(route.duration),
      geometry: route.geometry,
      fallback: false,
    };

    routeCache.set(cacheKey, {
      data: result,
      expiresAt: Date.now() + ROUTE_CACHE_TTL_MS,
    });

    return result;
  } catch (err) {
    return buildFallbackRoute(from, to);
  }
}

/**
 * Recompute mission ETA/route at most once every 30s per mission.
 */
export async function getMissionRouteWithThrottle(missionId, from, to) {
  const key = String(missionId);
  const prev = missionEtaCache.get(key);
  const now = Date.now();

  if (prev && now - prev.lastComputedAt < MISSION_ETA_INTERVAL_MS) {
    return { ...prev.data, cached: true };
  }

  const route = await getRoute(from, to, 'driving');
  if (route) {
    missionEtaCache.set(key, { lastComputedAt: now, data: route });
  }
  return route ? { ...route, cached: false } : null;
}

export function clearMissionRouteCache(missionId) {
  missionEtaCache.delete(String(missionId));
}
