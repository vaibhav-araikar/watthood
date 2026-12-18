import express from 'express';
import { MAX_EVENT_BYTES } from '../utils/paymentSimulator.js';

// Isolated test transport. The verifier mounts this before any JSON body parser.
export function simulatedWebhookRouter(flow) {
  const router = express.Router();
  router.post('/fake', express.raw({ type: 'application/json', limit: MAX_EVENT_BYTES, inflate: false }),
    async (req, res) => {
      if (!req.is('application/json')) return res.sendStatus(415);
      try {
        await flow.receive(req.body, req.get('x-test-signature'));
        res.status(202).end();
      } catch (error) {
        res.status([400, 401, 409, 413].includes(error.status) ? error.status : 503).end();
      }
    });
  router.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    res.status([400, 413, 415].includes(error.status) ? error.status : 503).end();
  });
  return router;
}
