import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { connectDB } from './config/db.js';
import { setMongoLive, getIsMongoLive } from './config/store.js';
import { seedHospitalData } from './seeder.js';
import { Hospital } from './models/Hospital.js';
import { Doctor } from './models/Doctor.js';
import { Patient } from './models/Patient.js';
import { Bed } from './models/Bed.js';
import { Medicine } from './models/Medicine.js';
import { Appointment } from './models/Appointment.js';
import { StaffUser } from './models/StaffUser.js';

// Modular Route Handlers (MVC)
import hospitalRoutes from './routes/hospitalRoutes.js';
import doctorRoutes from './routes/doctorRoutes.js';
import patientRoutes from './routes/patientRoutes.js';
import appointmentRoutes from './routes/appointmentRoutes.js';
import bedRoutes from './routes/bedRoutes.js';
import prescriptionRoutes from './routes/prescriptionRoutes.js';
import pharmacyRoutes from './routes/pharmacyRoutes.js';
import invoiceRoutes from './routes/invoiceRoutes.js';
import staffRoutes from './routes/staffRoutes.js';

import { notFoundHandler, errorHandler } from './middleware/errorHandler.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// Global Middleware
app.use(cors());
app.use(express.json());

let seedPromise = null;
let seedingComplete = false;

// Safely seed any empty collections without aborting on concurrent/partial runs
const autoSeedIfEmpty = async () => {
  if (seedingComplete) return;
  if (seedPromise) return seedPromise;

  seedPromise = (async () => {
    try {
      const seedCollection = async (Model, docs, label) => {
        if (!docs || (Array.isArray(docs) && docs.length === 0)) return;
        try {
          const count = await Model.countDocuments();
          if (count === 0) {
            if (Array.isArray(docs)) {
              await Model.insertMany(docs, { ordered: false });
            } else {
              await Model.create(docs);
            }
            console.log(`[MongoDB Auto-Seed]: Populated ${label}`);
          }
        } catch (err) {
          if (err?.code !== 11000) {
            console.warn(`[MongoDB Auto-Seed Warning - ${label}]:`, err.message);
          }
        }
      };

      await Promise.all([
        seedCollection(Hospital, seedHospitalData.hospital, 'hospital'),
        seedCollection(Doctor, seedHospitalData.doctors, 'doctors'),
        seedCollection(Patient, seedHospitalData.patients, 'patients'),
        seedCollection(Bed, seedHospitalData.beds, 'beds'),
        seedCollection(Medicine, seedHospitalData.medicines, 'medicines'),
        seedCollection(Appointment, seedHospitalData.appointments, 'appointments'),
        seedCollection(StaffUser, seedHospitalData.staffUsers, 'staffUsers')
      ]);

      seedingComplete = true;
    } finally {
      seedPromise = null;
    }
  })();

  return seedPromise;
};

const ensureDatabaseReady = async () => {
  const connected = await connectDB();
  setMongoLive(connected);
  if (connected && !seedingComplete) {
    await autoSeedIfEmpty();
  }
};

// Warm up DB connection on module load
ensureDatabaseReady();

// Serverless DB connection & seed assurance before handling requests
app.use(async (req, res, next) => {
  if (!getIsMongoLive() || !seedingComplete) {
    await ensureDatabaseReady();
  }
  next();
});

// Mount Modular API Routes
app.use('/api', hospitalRoutes); // /api/health, /api/hospital
app.use('/api/doctors', doctorRoutes);
app.use('/api/patients', patientRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/beds', bedRoutes);
app.use('/api/prescriptions', prescriptionRoutes);
app.use('/api/pharmacy', pharmacyRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api', staffRoutes); // /api/staff-users, /api/staff-auth

// Central Error Handling
app.use(notFoundHandler);
app.use(errorHandler);

// Start Express Server (when not running in Vercel Serverless environment)
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`\n======================================================`);
    console.log(`[PulseAura MERN Server] Running on http://localhost:${PORT}`);
    console.log(`[Database Status]: ${getIsMongoLive() ? 'Connected to MongoDB' : 'In-Memory / Auto-Seed Mode'}`);
    console.log(`[Architecture]: Modular MVC (Routes, Controllers & Models)`);
    console.log(`======================================================\n`);
  });
}

export default app;
