import axios from 'axios';
import Shelter from '../models/Shelter.js';
import OverpassCache from '../models/OverpassCache.js';
import { getRoute, haversineMeters } from './routing.js';
import { SHELTER_TYPE } from '../constants/statuses.js';

const DEFAULT_OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const WALKING_SPEED_MPS = (5 * 1000) / 3600; // 5 km/h fallback

function mapOsmTagsToShelterType(tags = {}) {
  if (tags.amenity === 'hospital' || tags.amenity === 'clinic') return SHELTER_TYPE.HOSPITAL;
  if (tags.amenity === 'police') return SHELTER_TYPE.POLICE;
  if (tags.amenity === 'fire_station') return SHELTER_TYPE.FIRE_STATION;
  if (tags.amenity === 'community_centre') return SHELTER_TYPE.COMMUNITY_CENTRE;
  return SHELTER_TYPE.SHELTER;
}

function buildOsmAddress(tags = {}) {
  const parts = [tags['addr:street'], tags['addr:suburb'], tags['addr:city']].filter(Boolean);
  return parts.join(', ');
}

export async function fetchOverpassShelters(lat, lng, radius = 15000) {
  const clampedRadius = Math.min(Math.max(Number(radius) || 15000, 1000), 30000);
  const cellKey = `${lat.toFixed(2)},${lng.toFixed(2)},${Math.round(clampedRadius / 1000)}`;

  try {
    const cached = await OverpassCache.findOne({ cellKey }).lean();
    if (cached) {
      return cached.results || [];
    }
  } catch {
    // ignore cache read error
  }

  const query = `
    [out:json][timeout:8];
    (
      node["amenity"~"hospital|clinic|police|fire_station|shelter"](around:${clampedRadius},${lat},${lng});
      way["amenity"~"hospital|clinic|police|fire_station|shelter"](around:${clampedRadius},${lat},${lng});
      node["emergency"="assembly_point"](around:${clampedRadius},${lat},${lng});
      way["emergency"="assembly_point"](around:${clampedRadius},${lat},${lng});
    );
    out center tags 40;
  `;

  const overpassUrl = process.env.OVERPASS_URL || DEFAULT_OVERPASS_URL;

  try {
    const res = await axios.post(
      overpassUrl,
      `data=${encodeURIComponent(query)}`,
      {
        timeout: 8500,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'SafeGuard-Emergency-Platform/2.0',
        },
      }
    );

    const elements = res.data?.elements || [];
    const results = elements
      .map((el) => {
        const elLat = el.lat ?? el.center?.lat;
        const elLng = el.lon ?? el.center?.lon;
        if (typeof elLat !== 'number' || typeof elLng !== 'number') return null;

        const tags = el.tags || {};
        const type = mapOsmTagsToShelterType(tags);
        const name = tags.name || `${type.replace('_', ' ')} (OSM)`;

        return {
          _id: `osm-${el.type}-${el.id}`,
          osmId: `${el.type}/${el.id}`,
          name,
          type,
          location: {
            type: 'Point',
            coordinates: [elLng, elLat],
          },
          address: buildOsmAddress(tags),
          phone: tags.phone || tags['contact:phone'] || '',
          capacity: null,
          currentOccupancy: 0,
          status: 'open',
          services: type === SHELTER_TYPE.HOSPITAL ? ['medical'] : [],
          source: 'osm',
        };
      })
      .filter(Boolean);

    OverpassCache.create({ cellKey, results }).catch(() => {});
    return results;
  } catch (err) {
    console.warn('Overpass fallback skipped:', err.message);
    return [];
  }
}

export async function findNearestShelters({
  lat,
  lng,
  type,
  limit = 5,
  radius = 15000,
  openOnly = true,
}) {
  const maxLimit = Math.min(Math.max(Number(limit) || 5, 1), 20);
  const maxRadius = Math.min(Math.max(Number(radius) || 15000, 500), 50000);

  const matchQuery = {};
  if (type) matchQuery.type = type;
  if (openOnly) matchQuery.status = 'open';

  const adminResults = await Shelter.aggregate([
    {
      $geoNear: {
        near: { type: 'Point', coordinates: [lng, lat] },
        distanceField: 'distanceMeters',
        maxDistance: maxRadius,
        spherical: true,
        query: matchQuery,
      },
    },
    { $limit: maxLimit },
  ]);

  let combined = adminResults.map((s) => ({
    ...s,
    distanceMeters: Math.round(s.distanceMeters),
  }));

  if (combined.length < maxLimit) {
    const osmRaw = await fetchOverpassShelters(lat, lng, maxRadius);
    const osmFiltered = osmRaw
      .filter((item) => (!type || item.type === type))
      .map((item) => {
        const [iLng, iLat] = item.location.coordinates;
        return {
          ...item,
          distanceMeters: Math.round(haversineMeters(lat, lng, iLat, iLng)),
        };
      })
      .filter((item) => item.distanceMeters <= maxRadius);

    // Deduplicate against admin shelters within 60m
    const dedupedOsm = osmFiltered.filter((osmItem) => {
      const [oLng, oLat] = osmItem.location.coordinates;
      return !combined.some((adm) => {
        const [aLng, aLat] = adm.location.coordinates;
        return haversineMeters(oLat, oLng, aLat, aLng) < 60;
      });
    });

    combined = [...combined, ...dedupedOsm];
  }

  combined.sort((a, b) => a.distanceMeters - b.distanceMeters);
  const topResults = combined.slice(0, maxLimit);

  // Enrich top 3 only with routed distance & duration
  await Promise.all(
    topResults.slice(0, 3).map(async (item) => {
      const [destLng, destLat] = item.location.coordinates;
      const [drivingRoute, walkingRoute] = await Promise.all([
        getRoute({ lat, lng }, { lat: destLat, lng: destLng }, 'driving'),
        getRoute({ lat, lng }, { lat: destLat, lng: destLng }, 'walking'),
      ]);
      if (drivingRoute) {
        item.routedDistanceMeters = drivingRoute.distanceMeters;
        item.drivingDurationSeconds = drivingRoute.durationSeconds;
      }
      if (walkingRoute) {
        item.walkingDurationSeconds = walkingRoute.durationSeconds;
      } else {
        item.walkingDurationSeconds = Math.max(60, Math.round(item.distanceMeters / WALKING_SPEED_MPS));
      }
    })
  );

  return topResults;
}
