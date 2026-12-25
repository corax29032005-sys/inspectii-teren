import { createSimulator } from './simulator.js';

const port = Number(process.env.SIMULATOR_PORT ?? 4001);
createSimulator().listen(port, () => console.log(`Simulatorul registrului rulează pe http://localhost:${port}`));
