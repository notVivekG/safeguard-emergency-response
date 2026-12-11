import mongoose from 'mongoose';

const adminAuditLogSchema = new mongoose.Schema({
  actor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  action: {
    type: String,
    required: true,
    trim: true,
  },
  targetType: {
    type: String,
    required: true,
    trim: true,
  },
  targetIds: [{
    type: mongoose.Schema.Types.ObjectId,
  }],
  count: {
    type: Number,
    default: 0,
  },
  meta: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
  ip: {
    type: String,
    default: '',
  },
  at: {
    type: Date,
    default: Date.now,
  },
});

adminAuditLogSchema.index({ targetType: 1, at: -1 });
adminAuditLogSchema.index({ at: -1 });

export default mongoose.model('AdminAuditLog', adminAuditLogSchema);
