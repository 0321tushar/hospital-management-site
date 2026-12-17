import mongoose from 'mongoose';
import dns from 'dns';

let connectPromise = null;

export const connectDB = async () => {
  if (mongoose.connection.readyState === 1) {
    return true;
  }

  if (connectPromise) {
    return connectPromise;
  }

  const uri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/hospital_management';

  // Fail fast on Vercel if no cloud MONGO_URI is configured instead of waiting on localhost
  if (process.env.VERCEL && !process.env.MONGO_URI) {
    return false;
  }

  // Resolve SRV records reliably on local Windows networks
  if (!process.env.VERCEL && uri.startsWith('mongodb+srv://')) {
    try {
      dns.setServers(['8.8.8.8', '1.1.1.1']);
    } catch (e) {
      // Ignore if cannot set servers in current environment
    }
  }

  const cachedPromise = globalThis.__hmsConnectPromise;
  if (cachedPromise) {
    return cachedPromise;
  }

  const maskedUri = uri.replace(/\/\/([^:]+):([^@]+)@/, '//$1:****@');

  connectPromise = mongoose
    .connect(uri, {
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
      maxPoolSize: 10,
      minPoolSize: 1
    })
    .then((conn) => {
      console.log(`[MongoDB Connected]: ${conn.connection.host} / ${conn.connection.name}`);
      return true;
    })
    .catch((error) => {
      console.warn(`[MongoDB Warning]: Could not connect to MongoDB (${maskedUri}).`);
      console.warn(`[MongoDB Error Details]: ${error.message}`);
      console.warn(`[Fallback Active]: Server will run in in-memory / seed fallback mode until MongoDB connects.`);
      return false;
    })
    .finally(() => {
      if (mongoose.connection.readyState !== 1) {
        connectPromise = null;
        globalThis.__hmsConnectPromise = null;
      }
    });

  globalThis.__hmsConnectPromise = connectPromise;
  return connectPromise;
};
