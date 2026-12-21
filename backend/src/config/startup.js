import dotenv from 'dotenv';
import { startupPolicy } from './stagingPolicy.js';

// Only local development may use a .env file. A staging marker must come from the process.
function readStartup() {
  const local = process.env.WATTHOOD_ENV === undefined &&
    (process.env.NODE_ENV === undefined || process.env.NODE_ENV === 'development');
  if (local) {
    dotenv.config({quiet:true});
    if (process.env.NODE_ENV !== 'development' || process.env.WATTHOOD_ENV !== undefined) {
      throw new Error('Expected a local development environment');
    }
  }
  return startupPolicy(process.env);
}

export const startup = readStartup();
