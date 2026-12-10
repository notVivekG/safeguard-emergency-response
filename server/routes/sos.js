import express from 'express';
import rateLimit from 'express-rate-limit';
import {
  sendSOS,
  getSOSAlerts,
  resolveSOS,
  assignVolunteersToSOS,
  clearSOS,
  bulkClearSOS,
  deleteSOS,
  updateVolunteerStatus,
  getMissionBySOS,
  updateVolunteerLocation,
  getMySOS,
  getSOSTrack,
  getSOSTrackByToken,
  reportSafety,
  updateSenderLocation,
  cancelSOS,
  acknowledgeSOS,
  sendSOSMessage,
  standDownSOS,
} from '../controllers/sosController.js';
import { protect, optionalProtect } from '../middleware/auth.js';
import { admin } from '../middleware/admin.js';

const router = express.Router();

const safeRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10,
  keyGenerator: (req) => `${req.params.id}:${req.user?._id || req.ip}`,
  message: { message: 'Too many safety updates for this SOS. Please wait before trying again.' },
});

const locationRateLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 15,
  keyGenerator: (req) => `${req.params.id}:${req.user?._id || req.ip}`,
  message: { message: 'Location updates are rate-limited.' },
});

const messageRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  message: { message: 'Too many messages sent. Please wait a moment.' },
});

// Phase 1 sender & tracking routes
router.get('/mine', protect, getMySOS);
router.get('/track-by-token/:token', getSOSTrackByToken);
router.get('/:id/track', optionalProtect, getSOSTrack);
router.post('/:id/safe', optionalProtect, safeRateLimiter, reportSafety);
router.post('/:id/location', optionalProtect, locationRateLimiter, updateSenderLocation);
router.post('/:id/cancel', optionalProtect, cancelSOS);

// Phase 1 admin SOS lifecycle routes
router.post('/:id/acknowledge', protect, admin, acknowledgeSOS);
router.post('/:id/message', protect, admin, messageRateLimiter, sendSOSMessage);
router.post('/:id/stand-down', protect, admin, standDownSOS);

// Existing routes
router.post('/', protect, sendSOS);
router.get('/', protect, admin, getSOSAlerts);
router.patch('/:id/resolve', protect, admin, resolveSOS);
router.patch('/:id/assign', protect, admin, assignVolunteersToSOS);
router.patch('/:id/clear', protect, admin, clearSOS);
router.patch('/:id/bulk-clear', protect, admin, bulkClearSOS);
router.delete('/:id', protect, admin, deleteSOS);
router.patch('/:id/volunteer-status', protect, updateVolunteerStatus);
router.get('/:id/mission', protect, getMissionBySOS);
router.post('/:id/location-update', protect, updateVolunteerLocation);

export default router;
