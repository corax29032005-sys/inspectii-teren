// Serverul real, care raportează în plus procesorul și memoria folosite.
process.on('message', () => process.send({ cpu: process.cpuUsage(), rss: process.memoryUsage().rss }));
await import('../src/server.js');
