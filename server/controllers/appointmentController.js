import { Appointment } from '../models/Appointment.js';
import { Counter } from '../models/Counter.js';
import { memoryStore, getIsMongoLive } from '../config/store.js';

const COUNTER_ID = 'appointment_token';

const extractMaxTokenNumber = (docs = []) => {
  let max = 0;
  for (const doc of docs) {
    const match = String(doc?.tokenNumber || '').match(/(\d+)/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > max) max = n;
    }
  }
  return max;
};

const getNextTokenSeq = async () => {
  if (!getIsMongoLive()) {
    return extractMaxTokenNumber(memoryStore.appointments || []) + 1;
  }

  // Fast-path atomic increment when counter already exists
  const updated = await Counter.findByIdAndUpdate(
    COUNTER_ID,
    { $inc: { seq: 1 } },
    { new: true }
  );
  if (updated) return updated.seq;

  // First-time initialization: seed counter from current highest token without race conditions
  const existing = await Appointment.find({}, { tokenNumber: 1 }).lean();
  const baseSeq = Math.max(existing.length, extractMaxTokenNumber(existing));
  try {
    await Counter.updateOne(
      { _id: COUNTER_ID },
      { $setOnInsert: { seq: baseSeq } },
      { upsert: true }
    );
  } catch (err) {
    if (err?.code !== 11000) throw err;
  }

  const next = await Counter.findByIdAndUpdate(
    COUNTER_ID,
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  return next.seq;
};

// Get appointments (optional filter by doctorId)
export const getAppointments = async (req, res) => {
  try {
    const { doctorId, live } = req.query;
    if (live === '1') {
      res.setHeader('Cache-Control', 'public, s-maxage=5, stale-while-revalidate=10');
    } else {
      res.setHeader('Cache-Control', 'no-store');
    }
    if (getIsMongoLive()) {
      const filter = doctorId && doctorId !== 'ALL' ? { doctorId } : {};
      const apts = await Appointment.find(filter).sort({ createdAt: -1 });
      return res.json(apts);
    }
    let apts = memoryStore.appointments || [];
    if (doctorId && doctorId !== 'ALL') {
      apts = apts.filter(a => a.doctorId === doctorId);
    }
    res.json(apts);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Book appointment and generate live OPD Token
export const bookAppointment = async (req, res) => {
  try {
    const { uhid, doctorId, timeSlot } = req.body;
    if (!uhid || !doctorId || !timeSlot) {
      return res.status(400).json({ error: 'UHID, doctorId and timeSlot are required' });
    }

    const seq = await getNextTokenSeq();
    const tokenNumber = `TK-${seq.toString().padStart(2, '0')}`;
    const randSuffix = Math.random().toString(36).slice(2, 5).toUpperCase();
    const id = `APT-${seq.toString().padStart(4, '0')}-${randSuffix}`;

    const date = req.body.date || new Date().toISOString().split('T')[0];
    const newApt = { id, tokenNumber, date, ...req.body, status: 'Waiting' };

    if (getIsMongoLive()) {
      const created = await Appointment.create(newApt);
      return res.status(201).json(created);
    }

    if (!memoryStore.appointments) memoryStore.appointments = [];
    memoryStore.appointments.unshift(newApt);
    res.status(201).json(newApt);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Update appointment token status (Waiting, Consulting, Completed, Cancelled)
export const updateAppointmentStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!status) return res.status(400).json({ error: 'Status is required' });

    if (getIsMongoLive()) {
      const updated = await Appointment.findOneAndUpdate({ id: req.params.id }, { status }, { new: true });
      if (!updated) return res.status(404).json({ error: 'Appointment not found' });
      return res.json(updated);
    }

    const apt = memoryStore.appointments?.find(a => a.id === req.params.id);
    if (!apt) return res.status(404).json({ error: 'Appointment not found' });
    apt.status = status;
    res.json(apt);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Delete / Cancel appointment by ID
export const deleteAppointment = async (req, res) => {
  try {
    if (getIsMongoLive()) {
      const deleted = await Appointment.findOneAndDelete({ id: req.params.id });
      if (!deleted) return res.status(404).json({ error: 'Appointment not found' });
      return res.json({ message: 'Appointment cancelled and deleted', id: req.params.id });
    }
    const initialLen = (memoryStore.appointments || []).length;
    memoryStore.appointments = (memoryStore.appointments || []).filter(a => a.id !== req.params.id);
    if ((memoryStore.appointments || []).length === initialLen) {
      return res.status(404).json({ error: 'Appointment not found' });
    }
    res.json({ message: 'Appointment cancelled and deleted', id: req.params.id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
