// Simulează rețeaua dintre client și server, numai în dezvoltare și teste:
//   X-Simulate-Network: drop-response   cererea se procesează, dar răspunsul se pierde
//   X-Simulate-Network: delay:3000      răspunsul întârzie (cel mult 60 s)
export function networkSimulator(req, res, next) {
  const mode = req.get('X-Simulate-Network');
  if (mode === 'drop-response') {
    res.end = () => { req.socket.destroy(); return res; };
  }
  const delay = /^delay:(\d{1,5})$/.exec(mode ?? '');
  if (delay) return setTimeout(next, Math.min(Number(delay[1]), 60000));
  return next();
}
