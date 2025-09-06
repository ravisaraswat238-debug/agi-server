import 'dotenv/config';
import { app } from './app.js';

const port = process.env.PORT || 8000;

// Start HTTP server
const server = app.listen(port, () => {
  console.log(`API running on http://localhost:${port}`);
});

// Graceful shutdown (optional but nice)
function shutdown(signal) {
  console.log(`\n${signal} received. Shutting down...`);
  server.close(() => {
    console.log('HTTP server closed.');
    process.exit(0);
  });
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
