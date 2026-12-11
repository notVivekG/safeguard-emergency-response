import { v2 as cloudinary } from 'cloudinary';
import Incident from '../models/Incident.js';
import SOSAlert from '../models/SOSAlert.js';
import Notification from '../models/Notification.js';

const RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export async function purgeOldSoftDeletedRecords() {
  const cutoff = new Date(Date.now() - RETENTION_DAYS * DAY_MS);
  try {
    // 1. Purge old soft-deleted Incidents & their Cloudinary images
    const oldIncidents = await Incident.find(
      { deletedAt: { $ne: null, $lt: cutoff } },
      null,
      { withDeleted: true }
    ).lean();

    for (const inc of oldIncidents) {
      for (const m of inc.media || []) {
        if (m.publicId) {
          await cloudinary.uploader.destroy(m.publicId).catch(() => {});
        }
      }
    }

    const incRes = await Incident.deleteMany(
      { deletedAt: { $ne: null, $lt: cutoff } },
      { withDeleted: true }
    );

    // 2. Purge old soft-deleted SOS alerts & Broadcasts
    const [sosRes, notifRes] = await Promise.all([
      SOSAlert.deleteMany({ deletedAt: { $ne: null, $lt: cutoff } }, { withDeleted: true }),
      Notification.deleteMany({ deletedAt: { $ne: null, $lt: cutoff } }, { withDeleted: true }),
    ]);

    const total = (incRes.deletedCount || 0) + (sosRes.deletedCount || 0) + (notifRes.deletedCount || 0);
    if (total > 0) {
      console.log(`Purge job removed ${total} soft-deleted record(s) older than ${RETENTION_DAYS} days.`);
    }
  } catch (err) {
    console.error('purgeOldSoftDeletedRecords error:', err.message);
  }
}

export function schedulePurgeJob() {
  // Run once on startup, then every 24h
  purgeOldSoftDeletedRecords();
  return setInterval(purgeOldSoftDeletedRecords, DAY_MS);
}
