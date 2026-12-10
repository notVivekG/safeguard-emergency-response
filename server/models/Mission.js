import mongoose from 'mongoose';
import { MISSION_STATUS_VALUES } from '../constants/statuses.js';

const missionSchema = new mongoose.Schema({
  missionId: { type: String, unique: true, sparse: true },

  // Unified Phase 2 source reference
  sourceType: {
    type: String,
    enum: ['incident', 'sos'],
    index: true,
  },
  sourceId: {
    type: mongoose.Schema.Types.ObjectId,
    index: true,
  },

  // Per-volunteer assignment (Phase 2)
  volunteer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    index: true,
  },
  assignedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  },
  title: { type: String, default: '' },
  description: { type: String, default: '' },
  priority: {
    type: String,
    enum: ['low', 'medium', 'high', 'critical'],
    default: 'medium',
  },

  status: {
    type: String,
    enum: [...MISSION_STATUS_VALUES, 'active', 'in-progress', 'resolved'],
    default: 'assigned',
  },
  statusHistory: [{
    status: { type: String, required: true },
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    note: { type: String },
  }],

  acceptedAt: { type: Date },
  startedAt: { type: Date },
  arrivedAt: { type: Date },
  completedAt: { type: Date },
  declineReason: { type: String, maxlength: 300 },

  volunteerLocation: {
    lat: { type: Number },
    lng: { type: Number },
    accuracy: { type: Number },
    heading: { type: Number },
    speed: { type: Number },
    updatedAt: { type: Date },
  },
  etaSeconds: { type: Number },
  distanceMeters: { type: Number },
  etaUpdatedAt: { type: Date },

  // Legacy fields preserved for backward compatibility with Phase 0/1 SOS missions
  sosAlert: { type: mongoose.Schema.Types.ObjectId, ref: 'SOSAlert' },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  userName: String,
  location: {
    type: { type: String, default: 'Point' },
    coordinates: [Number], // [lng, lat]
  },
  address: String,
  assignedVolunteers: [{
    volunteer: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    assignedAt: { type: Date, default: Date.now },
    status: {
      type: String,
      enum: ['assigned', 'accepted', 'travelling', 'reached', 'helping', 'en_route', 'on_site', 'completed', 'declined', 'cancelled', 'stood_down'],
      default: 'assigned',
    },
    currentLocation: {
      lat: Number,
      lng: Number,
      updatedAt: Date,
    },
    eta: String,
  }],
  resolvedAt: Date,
  resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

missionSchema.index({ volunteer: 1, status: 1 });
missionSchema.index({ sourceType: 1, sourceId: 1 });
missionSchema.index({ location: '2dsphere' });

export default mongoose.model('Mission', missionSchema);
