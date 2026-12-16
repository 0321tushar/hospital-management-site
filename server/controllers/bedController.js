import { Bed } from '../models/Bed.js';
import { memoryStore, getIsMongoLive } from '../config/store.js';

// Get all IPD hospital beds
export const getBeds = async (req, res) => {
  try {
    if (getIsMongoLive()) {
      const beds = await Bed.find();
      return res.json(beds);
    }
    res.json(memoryStore.beds);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Admit patient to specific bed
export const admitToBed = async (req, res) => {
  try {
    const { uhid, patientName, doctorName, diagnosis } = req.body;
    if (!uhid || !patientName) {
      return res.status(400).json({ error: 'Patient UHID and name are required for IPD admission' });
    }

    const update = {
      status: 'Occupied',
      patientUhid: uhid,
      patientName,
      doctorName: doctorName || 'Staff Physician',
      diagnosis: diagnosis || 'Observation',
      admittedOn: new Date().toISOString().split('T')[0]
    };

    if (getIsMongoLive()) {
      const existingPatientBed = await Bed.findOne({ status: 'Occupied', patientUhid: uhid });
      if (existingPatientBed) {
        return res.status(409).json({
          error: `Patient is already admitted to Bed ${existingPatientBed.id} (${existingPatientBed.ward})`
        });
      }

      const targetBed = await Bed.findOne({ id: req.params.id });
      if (!targetBed) return res.status(404).json({ error: 'Bed not found' });
      if (targetBed.status === 'Occupied') {
        return res.status(409).json({ error: `Bed ${targetBed.id} is already occupied` });
      }

      const updated = await Bed.findOneAndUpdate(
        { id: req.params.id, status: { $ne: 'Occupied' } },
        update,
        { new: true }
      );
      if (!updated) return res.status(409).json({ error: 'Bed is no longer available' });
      return res.json(updated);
    }

    const existingPatientBed = memoryStore.beds.find(b => b.status === 'Occupied' && b.patientUhid === uhid);
    if (existingPatientBed) {
      return res.status(409).json({
        error: `Patient is already admitted to Bed ${existingPatientBed.id} (${existingPatientBed.ward})`
      });
    }

    const bed = memoryStore.beds.find(b => b.id === req.params.id);
    if (!bed) return res.status(404).json({ error: 'Bed not found' });
    if (bed.status === 'Occupied') {
      return res.status(409).json({ error: `Bed ${bed.id} is already occupied` });
    }
    Object.assign(bed, update);
    res.json(bed);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Discharge patient from bed (sets status to Cleaning / Sanitizing)
export const dischargeFromBed = async (req, res) => {
  try {
    const update = {
      status: 'Cleaning',
      patientUhid: null,
      patientName: null,
      doctorName: null,
      diagnosis: null,
      admittedOn: null
    };

    if (getIsMongoLive()) {
      const updated = await Bed.findOneAndUpdate({ id: req.params.id }, update, { new: true });
      if (!updated) return res.status(404).json({ error: 'Bed not found' });
      return res.json(updated);
    }

    const bed = memoryStore.beds.find(b => b.id === req.params.id);
    if (!bed) return res.status(404).json({ error: 'Bed not found' });
    Object.assign(bed, update);
    res.json(bed);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
