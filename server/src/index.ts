import { env } from './config/env.js';
import { createApp } from './app.js';
import { prisma } from './db.js';

const app = createApp();

// Express 5 passes listen errors (e.g. EADDRINUSE) to this callback; fail loudly instead of
// reporting success and exiting with code 0.
const server = app.listen(env.PORT, (error?: Error) => {
  if (error) {
    const inUse = (error as NodeJS.ErrnoException).code === 'EADDRINUSE';
    console.error(
      inUse
        ? `Port ${env.PORT} is already in use. Stop the other process or set PORT to a free port.`
        : `Failed to start the server: ${error.message}`,
    );
    process.exit(1);
  }
  console.log(`DraftSpace server listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});

function shutdown(signal: string) {
  console.log(`${signal} received, shutting down`);
  server.close(() => {
    void prisma.$disconnect().finally(() => process.exit(0));
  });
  // Force-exit if connections do not drain in time.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
