import http from 'http';
import IORedis from 'ioredis';
import jwt from 'jsonwebtoken';
import { WebSocket, WebSocketServer } from 'ws';
import { config } from './config';
import { query } from './db';
import { CHANNEL } from './events';

/** Auth is the first message ({type:"auth",token}); tokens never appear in URLs. */
export function attachWs(server: http.Server) {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const clients = new Map<WebSocket, string>();
  const sub = new IORedis(config.REDIS_URL);
  sub.subscribe(CHANNEL);
  sub.on('message', (_c, raw) => {
    const { userId, event } = JSON.parse(raw);
    for (const [ws, uid] of clients) if (uid === userId && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(event));
  });
  wss.on('connection', ws => {
    const timer = setTimeout(() => ws.close(4001, 'auth timeout'), 5000);
    ws.once('message', async raw => {
      try {
        const m = JSON.parse(raw.toString());
        const p = jwt.verify(m.token, config.JWT_SECRET) as { sub: string; sid: string };
        const [s] = await query('SELECT 1 FROM user_sessions WHERE id=$1 AND revoked_at IS NULL AND expires_at>now()', [p.sid]);
        if (!s) throw new Error('session');
        clients.set(ws, p.sub); clearTimeout(timer);
        ws.send(JSON.stringify({ type: 'auth.ok' }));
      } catch { ws.close(4003, 'unauthorized'); }
    });
    ws.on('close', () => { clients.delete(ws); clearTimeout(timer); });
  });
}
