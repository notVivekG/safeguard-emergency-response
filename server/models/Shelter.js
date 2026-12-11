import mongoose from 'mongoose';
import { SHELTER_TYPE_VALUES } from '../constants/statuses.js';

const shelterSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 160 },
  type: {
    type: String,
    enum: SHELTER_TYPE_VALUES,
    required: true,
    default: 'shelter',
  },
  location: {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point',
    },
    coordinates: {
      type: [Number], // [lng, lat]
      required: true,
    },
  },
  address: { type: String, default: '', maxlength: 300 },
  phone: { type: String, default: '', maxlength: 40 },
  capacity: { type: Number, default: 100, min: 0 },
  currentOccupancy: { type: Number, default: 0, min: 0 },
  status: {
    type: String,
    enum: ['open', 'full', 'closed'],
    default: 'open',
  },
  services: [{ type: String }],
  notes: { type: String, default: '', maxlength: 500 },
  source: {
    type: String,
    enum: ['admin', 'osm'],
    default: 'admin',
  },
  osmId: { type: String },
}, { timestamps: true });

shelterSchema.index({ location: '2dsphere' });
shelterSchema.index({ type: 1, status: 1 });

export default mongoose.model('Shelter', shelterSchema);
