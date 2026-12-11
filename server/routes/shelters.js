import express from 'express';
import { protect } from '../middleware/auth.js';
import { admin as adminMiddleware } from '../middleware/admin.js';
import {
  getAllShelters,
  getNearestShelters,
  getShelterRoute,
  createShelter,
  updateShelter,
  updateShelterOccupancy,
  deleteShelter,
  importShelters,
} from '../controllers/shelterController.js';

const router = express.Router();

router.get('/', getAllShelters);
router.get('/nearest', getNearestShelters);
router.get('/route', getShelterRoute);

router.post('/', protect, adminMiddleware, createShelter);
router.post('/import', protect, adminMiddleware, importShelters);
router.patch('/:id', protect, adminMiddleware, updateShelter);
router.patch('/:id/occupancy', protect, adminMiddleware, updateShelterOccupancy);
router.delete('/:id', protect, adminMiddleware, deleteShelter);

export default router;
