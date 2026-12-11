import express from 'express';
import { protect } from '../middleware/auth.js';
import { admin as adminMiddleware } from '../middleware/admin.js';
import {
  createMissions,
  getMyMissions,
  getMissionsBySource,
  getActiveMissionLocations,
  getMissionById,
  updateMissionStatus,
} from '../controllers/missionController.js';

const router = express.Router();

router.post('/', protect, adminMiddleware, createMissions);
router.get('/active-locations', protect, adminMiddleware, getActiveMissionLocations);
router.get('/mine', protect, getMyMissions);
router.get('/my-missions', protect, getMyMissions);
router.get('/by-source/:sourceType/:sourceId', protect, getMissionsBySource);
router.get('/:id', protect, getMissionById);
router.patch('/:id/status', protect, updateMissionStatus);

export default router;
