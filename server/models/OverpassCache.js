import mongoose from 'mongoose';

const overpassCacheSchema = new mongoose.Schema({
  cellKey: {
    type: String,
    required: true,
    unique: true,
  },
  results: {
    type: Array,
    default: [],
  },
  createdAt: {
    type: Date,
    default: Date.now,
    expires: 86400, // 24-hour TTL index
  },
});

export default mongoose.model('OverpassCache', overpassCacheSchema);
