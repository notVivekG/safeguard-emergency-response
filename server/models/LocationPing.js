import mongoose from 'mongoose';

const locationPingSchema = new mongoose.Schema({
  missionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Mission',
    required: true,
    index: true,
  },
  coords: {
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    accuracy: { type: Number },
    heading: { type: Number },
    speed: { type: Number },
  },
  at: {
    type: Date,
    default: Date.now,
    expires: 86400, // 24-hour TTL index
  },
});

export default mongoose.model('LocationPing', locationPingSchema);
