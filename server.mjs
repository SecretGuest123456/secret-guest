import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { WebSocketServer } from 'ws';

const page = readFileSync(new URL('./index.html', import.meta.url));

const server = createServer((req, res) => {
  if (req.url !== '/') {
    res.writeHead(404).end('Not found');
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(page);
});

const wss = new WebSocketServer({ server, maxPayload: 256 });
const players = new Map();
const started = Date.now();
const dayMs = 120_000;
const clamp = n => Math.max(-19, Math.min(19, n));

wss.on('connection', socket => {
  socket.on('error', () => socket.terminate());

  if (players.size >= 24) {
    socket.close(1013, 'City is full');
    return;
  }

  const id = randomUUID();
  const player = {
    x: Math.random() * 8 - 4,
    z: 8,
    dx: 0,
    dz: 0,
    inputAt: 0
  };

  players.set(id, player);
  socket.send(JSON.stringify({ type: 'welcome', id }));
  socket.on('close', () => players.delete(id));

  socket.on('message', raw => {
    try {
      const { dx, dz } = JSON.parse(raw.toString());
      if (![-1, 0, 1].includes(dx) || ![-1, 0, 1].includes(dz)) return;
      player.dx = dx;
      player.dz = dz;
      player.inputAt = Date.now();
    } catch {}
  });
});

let previous = Date.now();

setInterval(() => {
  const now = Date.now();
  const dt = Math.min((now - previous) / 1000, 0.1);
  previous = now;

  for (const p of players.values()) {
    if (now - p.inputAt > 350) continue;
    const speed = 6 * dt / Math.max(1, Math.hypot(p.dx, p.dz));
    p.x = clamp(p.x + p.dx * speed);
    p.z = clamp(p.z + p.dz * speed);
  }

  const elapsed = now - started;
  const state = JSON.stringify({
    type: 'state',
    day: 1 + Math.floor(elapsed / dayMs),
    broadcast: elapsed % dayMs < 15_000,
    players: [...players].map(([id, p]) => ({ id, x: p.x, z: p.z }))
  });

  for (const socket of wss.clients) {
    if (socket.readyState === 1 && socket.bufferedAmount < 65_536) {
      socket.send(state);
    }
  }
}, 50);

const port = Number(process.env.PORT || 3000);
server.listen(port, '0.0.0.0', () => {
  console.log(`«Секретный гость» запущен на порту ${port}`);
});
