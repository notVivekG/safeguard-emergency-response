import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import Shelter from '../models/Shelter.js';

const SAMPLE_SHELTERS = [
  {
    name: 'District Hospital Bareilly',
    type: 'hospital',
    location: { type: 'Point', coordinates: [79.4154, 28.3670] },
    address: 'Civil Lines, Bareilly, Uttar Pradesh',
    phone: '0581-2510000',
    capacity: 250,
    currentOccupancy: 90,
    status: 'open',
    services: ['medical', 'power', 'water'],
    notes: 'Sample seed data — District emergency medical centre',
    source: 'admin',
  },
  {
    name: 'Kotwali Police Station',
    type: 'police',
    location: { type: 'Point', coordinates: [79.4125, 28.3642] },
    address: 'Station Road, Bareilly, Uttar Pradesh',
    phone: '112',
    capacity: 40,
    currentOccupancy: 5,
    status: 'open',
    services: ['power', 'water'],
    notes: 'Sample seed data — Police help desk',
    source: 'admin',
  },
  {
    name: 'Bareilly Fire Station',
    type: 'fire_station',
    location: { type: 'Point', coordinates: [79.4238, 28.3595] },
    address: 'Civil Lines, Bareilly, Uttar Pradesh',
    phone: '101',
    capacity: 50,
    currentOccupancy: 10,
    status: 'open',
    services: ['medical', 'power'],
    notes: 'Sample seed data — Fire & rescue hub',
    source: 'admin',
  },
  {
    name: 'MJPRU Campus Relief Camp',
    type: 'relief_camp',
    location: { type: 'Point', coordinates: [79.4586, 28.3772] },
    address: 'Pilibhit Bypass Rd, MJPRU, Bareilly',
    phone: '0581-2520487',
    capacity: 400,
    currentOccupancy: 65,
    status: 'open',
    services: ['food', 'water', 'medical', 'power'],
    notes: 'Sample seed data — University relief & assembly camp',
    source: 'admin',
  },
  {
    name: 'Subhash Nagar Community Shelter',
    type: 'shelter',
    location: { type: 'Point', coordinates: [79.4061, 28.3489] },
    address: 'Subhash Nagar, Bareilly, Uttar Pradesh',
    phone: '0581-2450123',
    capacity: 150,
    currentOccupancy: 30,
    status: 'open',
    services: ['food', 'water'],
    notes: 'Sample seed data — Community emergency shelter',
    source: 'admin',
  },
];

async function seed() {
  if (!process.env.MONGODB_URI) {
    console.error('MONGODB_URI is not set');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGODB_URI);
  let created = 0;
  for (const item of SAMPLE_SHELTERS) {
    const exists = await Shelter.findOne({ name: item.name });
    if (!exists) {
      await Shelter.create(item);
      created += 1;
    }
  }
  console.log(`Shelter seed complete. Created ${created} new sample shelters.`);
  await mongoose.disconnect();
  process.exit(0);
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
