import { z } from 'zod';
import mongoose from 'mongoose';
import Shelter from '../models/Shelter.js';
import { SHELTER_TYPE_VALUES, SOCKET_EVENTS } from '../constants/statuses.js';
import { findNearestShelters } from '../services/shelterService.js';
import { getRoute } from '../services/routing.js';

const createShelterSchema = z.object({
  name: z.string().min(1).max(160),
  type: z.enum(SHELTER_TYPE_VALUES).default('shelter'),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  address: z.string().max(300).optional().default(''),
  phone: z.string().max(40).optional().default(''),
  capacity: z.number().int().min(0).optional().default(100),
  currentOccupancy: z.number().int().min(0).optional().default(0),
  status: z.enum(['open', 'full', 'closed']).optional().default('open'),
  services: z.array(z.string()).optional().default([]),
  notes: z.string().max(500).optional().default(''),
});

const updateShelterSchema = createShelterSchema.partial();

const occupancySchema = z.object({
  currentOccupancy: z.number().int().min(0).optional(),
  delta: z.number().int().optional(),
});

const importSchema = z.object({
  shelters: z.array(createShelterSchema).min(1).max(200),
});

function emitShelterUpdated(req, action, shelter) {
  if (!req.io) return;
  req.io.emit(SOCKET_EVENTS.SHELTER_UPDATED, {
    action,
    shelter,
    at: new Date().toISOString(),
  });
}

export const getAllShelters = async (req, res) => {
  try {
    const query = {};
    if (req.query.type && SHELTER_TYPE_VALUES.includes(req.query.type)) {
      query.type = req.query.type;
    }
    if (req.query.status && ['open', 'full', 'closed'].includes(req.query.status)) {
      query.status = req.query.status;
    }
    const shelters = await Shelter.find(query).sort({ updatedAt: -1 }).lean();
    res.json(shelters);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getNearestShelters = async (req, res) => {
  try {
    const lat = parseFloat(req.query.lat);
    const lng = parseFloat(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return res.status(400).json({ message: 'Valid lat and lng query parameters are required' });
    }

    const type = req.query.type && SHELTER_TYPE_VALUES.includes(req.query.type)
      ? req.query.type
      : undefined;
    const limit = req.query.limit ? parseInt(req.query.limit, 10) : 5;
    const radius = req.query.radius ? parseInt(req.query.radius, 10) : 15000;
    const openOnly = req.query.openOnly !== 'false';

    const results = await findNearestShelters({ lat, lng, type, limit, radius, openOnly });
    res.json(results);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getShelterRoute = async (req, res) => {
  try {
    const fromLat = parseFloat(req.query.fromLat);
    const fromLng = parseFloat(req.query.fromLng);
    if (!Number.isFinite(fromLat) || !Number.isFinite(fromLng)) {
      return res.status(400).json({ message: 'Valid fromLat and fromLng are required' });
    }

    const mode = req.query.mode === 'walking' ? 'walking' : 'driving';
    let destLat = parseFloat(req.query.toLat);
    let destLng = parseFloat(req.query.toLng);

    if (req.query.toId && mongoose.Types.ObjectId.isValid(req.query.toId)) {
      const shelter = await Shelter.findById(req.query.toId).lean();
      if (!shelter) {
        return res.status(404).json({ message: 'Shelter not found' });
      }
      destLng = shelter.location.coordinates[0];
      destLat = shelter.location.coordinates[1];
    }

    if (!Number.isFinite(destLat) || !Number.isFinite(destLng)) {
      return res.status(400).json({ message: 'Valid destination (toId or toLat/toLng) is required' });
    }

    const route = await getRoute(
      { lat: fromLat, lng: fromLng },
      { lat: destLat, lng: destLng },
      mode
    );
    res.json(route);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const createShelter = async (req, res) => {
  try {
    const parsed = createShelterSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: parsed.error.issues?.[0]?.message || 'Invalid shelter payload',
        errors: parsed.error.issues,
      });
    }

    const { lat, lng, ...rest } = parsed.data;
    const shelter = await Shelter.create({
      ...rest,
      location: { type: 'Point', coordinates: [lng, lat] },
      source: 'admin',
    });

    emitShelterUpdated(req, 'created', shelter);
    res.status(201).json(shelter);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const updateShelter = async (req, res) => {
  try {
    const parsed = updateShelterSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: parsed.error.issues?.[0]?.message || 'Invalid update payload',
      });
    }

    const shelter = await Shelter.findById(req.params.id);
    if (!shelter) {
      return res.status(404).json({ message: 'Shelter not found' });
    }

    const { lat, lng, ...rest } = parsed.data;
    Object.assign(shelter, rest);
    if (typeof lat === 'number' && typeof lng === 'number') {
      shelter.location = { type: 'Point', coordinates: [lng, lat] };
    }
    await shelter.save();

    emitShelterUpdated(req, 'updated', shelter);
    res.json(shelter);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const updateShelterOccupancy = async (req, res) => {
  try {
    const parsed = occupancySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: 'Invalid occupancy payload' });
    }

    const shelter = await Shelter.findById(req.params.id);
    if (!shelter) {
      return res.status(404).json({ message: 'Shelter not found' });
    }

    let nextOcc = shelter.currentOccupancy || 0;
    if (typeof parsed.data.currentOccupancy === 'number') {
      nextOcc = parsed.data.currentOccupancy;
    } else if (typeof parsed.data.delta === 'number') {
      nextOcc = Math.max(0, nextOcc + parsed.data.delta);
    }

    shelter.currentOccupancy = nextOcc;
    if (shelter.capacity > 0 && nextOcc >= shelter.capacity && shelter.status === 'open') {
      shelter.status = 'full';
    } else if (shelter.capacity > 0 && nextOcc < shelter.capacity && shelter.status === 'full') {
      shelter.status = 'open';
    }
    await shelter.save();

    emitShelterUpdated(req, 'updated', shelter);
    res.json(shelter);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const deleteShelter = async (req, res) => {
  try {
    const shelter = await Shelter.findByIdAndDelete(req.params.id);
    if (!shelter) {
      return res.status(404).json({ message: 'Shelter not found' });
    }
    emitShelterUpdated(req, 'deleted', { _id: req.params.id });
    res.json({ message: 'Shelter deleted', _id: req.params.id });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const importShelters = async (req, res) => {
  try {
    const parsed = importSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: parsed.error.issues?.[0]?.message || 'Invalid CSV/JSON import payload',
      });
    }

    const docs = parsed.data.shelters.map(({ lat, lng, ...rest }) => ({
      ...rest,
      location: { type: 'Point', coordinates: [lng, lat] },
      source: 'admin',
    }));

    const inserted = await Shelter.insertMany(docs);
    emitShelterUpdated(req, 'imported', { count: inserted.length });
    res.status(201).json({ count: inserted.length, shelters: inserted });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
