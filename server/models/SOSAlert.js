import mongoose from 'mongoose';
import { SOS_STATUS_VALUES, SAFETY_STATUS_VALUES } from '../constants/statuses.js';
import softDeletePlugin from './plugins/softDelete.js';

const sosAlertSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  userName: { type: String, required: true },
  location: {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point'
    },
    coordinates: {
      type: [Number], // [longitude, latitude]
      required: true
    }
  },
  address: { type: String, default: '' },
  status: {
    type: String,
    enum: SOS_STATUS_VALUES,
    default: 'active'
  },
  safetyStatus: {
    type: String,
    enum: SAFETY_STATUS_VALUES,
    default: 'in_danger'
  },
  safetyUpdatedAt: { type: Date },
  safetyNote: { type: String, maxlength: 200 },
  statusHistory: [{
    status: { type: String },
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    note: { type: String }
  }],
  trackToken: { type: String, select: false },
  lastKnownLocation: {
    lat: { type: Number },
    lng: { type: Number },
    accuracy: { type: Number },
    updatedAt: { type: Date }
  },
  acknowledgedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  acknowledgedAt: { type: Date },
  resolvedReason: {
    type: String,
    enum: ['help_arrived', 'sender_safe', 'false_alarm', 'admin_closed']
  },
  shareVolunteerContact: { type: Boolean, default: false },
  messages: [{
    text: { type: String, maxlength: 140 },
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
  }],
  assignedVolunteers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User', default: [] }],
  acceptedBy: [{
    volunteer: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    acceptedAt: { type: Date },
    status: {
      type: String,
      enum: ['assigned', 'accepted', 'travelling', 'reached', 'helping', 'en_route', 'on_site', 'completed', 'declined', 'cancelled', 'stood_down'],
      default: 'assigned'
    },
    currentLocation: {
      lat: Number,
      lng: Number,
      updatedAt: Date
    },
    eta: String
  }],
  clearedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  clearedAt: { type: Date },
  missionId: { type: String, unique: true, sparse: true }
}, { timestamps: true });

sosAlertSchema.index({ location: '2dsphere' });
sosAlertSchema.index({ userId: 1, createdAt: -1 });
sosAlertSchema.index({ trackToken: 1 });
sosAlertSchema.plugin(softDeletePlugin);

export default mongoose.model('SOSAlert', sosAlertSchema);
