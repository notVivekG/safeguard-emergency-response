import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import SOSAlert from '../models/SOSAlert.js';
import Task from '../models/Task.js';
import Mission from '../models/Mission.js';

const SOS_MAP = {
  ACTIVE: 'active',
  Active: 'active',
  active: 'active',
  RESOLVED: 'resolved',
  Resolved: 'resolved',
  resolved: 'resolved',
  CANCELLED: 'cancelled',
  Cancelled: 'cancelled',
  cancelled: 'cancelled',
};

const TASK_MAP = {
  assigned: 'assigned',
  ASSIGNED: 'assigned',
  'in-progress': 'en_route',
  'IN-PROGRESS': 'en_route',
  in_progress: 'en_route',
  completed: 'completed',
  COMPLETED: 'completed',
};

const MISSION_VOL_MAP = {
  assigned: 'assigned',
  accepted: 'accepted',
  travelling: 'en_route',
  reached: 'on_site',
  helping: 'on_site',
  completed: 'completed',
};

async function runMigration() {
  if (!process.env.MONGODB_URI) {
    console.error('MONGODB_URI is not set');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGODB_URI);
  console.log('Connected to MongoDB for status migration');

  const summary = {
    sosChecked: 0,
    sosUpdated: 0,
    tasksChecked: 0,
    tasksUpdated: 0,
    missionsChecked: 0,
    missionsUpdated: 0,
  };

  // 1. Migrate SOSAlert statuses
  const sosAlerts = await SOSAlert.find({}).lean();
  summary.sosChecked = sosAlerts.length;
  for (const alert of sosAlerts) {
    const mapped = SOS_MAP[alert.status];
    if (mapped && mapped !== alert.status) {
      await SOSAlert.updateOne({ _id: alert._id }, { $set: { status: mapped } });
      summary.sosUpdated += 1;
    }
  }

  // 2. Migrate Task statuses
  const tasks = await Task.find({}).lean();
  summary.tasksChecked = tasks.length;
  for (const task of tasks) {
    const mapped = TASK_MAP[task.status];
    if (mapped && mapped !== task.status) {
      await Task.updateOne({ _id: task._id }, { $set: { status: mapped } });
      summary.tasksUpdated += 1;
    }
  }

  // 3. Migrate Mission assignedVolunteers statuses
  const missions = await Mission.find({}).lean();
  summary.missionsChecked = missions.length;
  for (const mission of missions) {
    let changed = false;
    const updatedVols = (mission.assignedVolunteers || []).map((v) => {
      const mapped = MISSION_VOL_MAP[v.status];
      if (mapped && mapped !== v.status) {
        changed = true;
        return { ...v, status: mapped };
      }
      return v;
    });
    if (changed) {
      await Mission.updateOne(
        { _id: mission._id },
        { $set: { assignedVolunteers: updatedVols } }
      );
      summary.missionsUpdated += 1;
    }
  }

  console.log('Migration complete. Summary:', summary);
  await mongoose.disconnect();
  process.exit(0);
}

runMigration().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
