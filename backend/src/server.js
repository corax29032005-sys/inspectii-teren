import fs from 'node:fs';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { openDatabase } from './db/index.js';
import { registryClient } from './integration/registry-client.js';
import { createSimulator } from './integration/simulator.js';
import { deliveryWorker } from './services/deliveries.js';

if (fs.existsSync('.env')) process.loadEnvFile('.env');

let config;
try {
  config = loadConfig();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const db = await openDatabase(config.dbFile);
const servers = [];
const listen = (app, port, message) => {
  const server = app.listen(port, (error) => {
    if (error) {
      console.error(`Portul ${port} nu poate fi folosit: ${error.message}`);
      process.exit(1);
    }
    console.log(message);
  });
  servers.push(server);
};

if (config.startSimulator) {
  const { port } = new URL(config.registry.url);
  listen(createSimulator(), Number(port), `Simulatorul registrului: ${config.registry.url}`);
}
listen(createApp(db, config), config.port,
  `${config.frontendDir ? `Aplicația: http://localhost:${config.port}   ` : ''}API: http://localhost:${config.port}/api   Documentație: http://localhost:${config.port}/api/docs`);

const worker = deliveryWorker(db, registryClient(config.registry), config.registry);
worker.start();

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  for (const server of servers) { server.close(); server.closeAllConnections(); }
  await worker.stop();
  await db.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
