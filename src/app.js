// @ts-check
import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import multer from 'multer';

import { corsOptions } from './config/cors.js';
import reportsRouter from './routes/reports.routes.js';
import adminRoutes from './routes/auth.routes.js'
import publicRoutes from './routes/public.routes.js'
import { HttpError } from './lib/http-error.js';

export const app = express();

// --- Core middleware (keep lean, avoid duplicates) ---
app.use(cors(corsOptions));
app.use(morgan('dev'));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());

// --- Health + root ---
app.get('/healthz', (_req, res) => res.status(200).json({ ok: true }));
app.get('/', (_req, res) => res.send('Hello from Server!!'));

// --- API routes (mount only what you need) ---

app.use('/api/public/report', publicRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/reports', reportsRouter);

// --- 404 handler (after all routes) ---
app.use((req, res) => {
  res.status(404).json({ message: 'Not Found' });
});

// --- Multer-aware error handler (file size/type messages) ---
app.use((err, _req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ message: 'Specimen image too large. Max 3 MB.' });
    }
    return res.status(400).json({ message: err.message || 'Invalid image upload.' });
  }
  return next(err);
});

// --- Generic error handler ---
app.use((err, _req, res, _next) => {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ message: err.message, code: err.code });
  }
  const anyErr = /** @type {any} */ (err);
  const status = anyErr?.status ?? 500;
  const code = anyErr?.code;
  const message = err?.message || 'Internal Server Error';
  if (status >= 500) console.error(err);
  return res.status(status).json({ message, code });
});

export default app;
