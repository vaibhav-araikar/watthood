import mongoose from 'mongoose';
import { reconcileEndedBookings } from './bookingReconciliation.service.js';
import { startReconciliationLoop } from '../utils/reconciliationScheduler.js';

let current = null;

// Explicit, bounded test runs only. Importing this file never starts a timer.
export function startTestReconciliationWorker(options) {
  const connection = mongoose.connection;
  const db = connection.db;
  const enabled = () => process.env.NODE_ENV === 'test' &&
    process.env.BOOKING_RECONCILIATION_TEST_ENABLED === 'true' &&
    process.env.RECONCILIATION_WORKER_TEST_ENABLED === 'true' &&
    connection.readyState === 1 && db && connection.db === db &&
    /^wh_test_reconcile_[a-f0-9]{16}$/.test(db.databaseName);
  if (!enabled()) throw new Error('Test recovery worker is disabled');
  if (current) throw new Error('Test recovery worker is already running');
  const worker = startReconciliationLoop({ scan:reconcileEndedBookings,enabled },options);
  current = worker;
  const clear = () => { if (current === worker) current = null; };
  worker.done.then(clear,clear);
  return worker;
}
