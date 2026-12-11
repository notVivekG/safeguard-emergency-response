import mongoose from 'mongoose';

/**
 * Reusable Mongoose soft-delete plugin.
 * Adds `deletedAt` and `deletedBy`, indexes `{ deletedAt: 1 }`,
 * filters out soft-deleted docs on find/count unless `{ withDeleted: true }`,
 * and provides `softDeleteMany` & `restoreMany` statics.
 */
export default function softDeletePlugin(schema) {
  schema.add({
    deletedAt: { type: Date, default: null },
    deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  });

  schema.index({ deletedAt: 1 });

  const excludeDeleted = function () {
    const opts = this.getOptions ? this.getOptions() : {};
    if (opts.withDeleted) return;
    const filter = this.getFilter ? this.getFilter() : {};
    if (filter.deletedAt === undefined) {
      this.where({ deletedAt: null });
    }
  };

  schema.pre('find', excludeDeleted);
  schema.pre('findOne', excludeDeleted);
  schema.pre('findOneAndUpdate', excludeDeleted);
  schema.pre('countDocuments', excludeDeleted);

  schema.statics.softDeleteMany = async function (ids, actorId) {
    const now = new Date();
    return this.updateMany(
      { _id: { $in: ids }, deletedAt: null },
      { $set: { deletedAt: now, deletedBy: actorId || null } }
    );
  };

  schema.statics.restoreMany = async function (ids) {
    return this.updateMany(
      { _id: { $in: ids }, deletedAt: { $ne: null } },
      { $set: { deletedAt: null, deletedBy: null } },
      { withDeleted: true }
    );
  };
}
