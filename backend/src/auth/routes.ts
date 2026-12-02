import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { NextFunction, Request, Response, Router } from 'express';
import rateLimit from 'express-rate-limit';
import { config } from '../config';
import { audit, query, tx } from '../db';
import { AuthedRequest, requireAuth } from './middleware';
import { loginSchema, refreshSchema, registerSchema } from './schemas';

export const authRouter = Router();
authRouter.use(rateLimit({ windowMs: 15 * 60_000, limit: 50 }));

const wrap = (fn: (req: any, res: Response) => Promise<any>) =>
  (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const REFRESH_DAYS = 30;

async function issueSession(userId: string, userAgent?: string) {
  const refresh = crypto.randomBytes(48).toString('base64url');
  const [s] = await query<{ id: string }>(
    `INSERT INTO user_sessions(user_id,refresh_hash,user_agent,expires_at)
     VALUES($1,$2,$3, now() + ($4 || ' days')::interval) RETURNING id`,
    [userId, sha(refresh), userAgent ?? null, String(REFRESH_DAYS)]);
  const accessToken = jwt.sign({ sub: userId, sid: s.id }, config.JWT_SECRET, { expiresIn: '15m' });
  return { accessToken, refreshToken: refresh };
}

authRouter.post('/register', wrap(async (req, res) => {
  const b = registerSchema.parse(req.body);
  const hash = await bcrypt.hash(b.password, 12);
  const [u] = await query<{ id: string }>(
    'INSERT INTO users(email,name,password_hash) VALUES($1,$2,$3) ON CONFLICT (email) DO NOTHING RETURNING id',
    [b.email, b.name, hash]);
  if (!u) return res.status(409).json({ error: 'Email already registered' });
  await audit(u.id, 'user.register', 'user', u.id);
  res.status(201).json(await issueSession(u.id, req.get('user-agent')));
}));

authRouter.post('/login', wrap(async (req, res) => {
  const b = loginSchema.parse(req.body);
  const [u] = await query<{ id: string; password_hash: string }>('SELECT id,password_hash FROM users WHERE email=$1', [b.email]);
  const ok = u && await bcrypt.compare(b.password, u.password_hash);
  if (!ok) return res.status(401).json({ error: 'Invalid credentials' });
  await audit(u.id, 'user.login', 'user', u.id);
  res.json(await issueSession(u.id, req.get('user-agent')));
}));

// Refresh-token rotation: the old session is revoked, a new one is issued.
authRouter.post('/refresh', wrap(async (req, res) => {
  const { refreshToken } = refreshSchema.parse(req.body);
  const out = await tx(async c => {
    const { rows } = await c.query(
      `UPDATE user_sessions SET revoked_at=now()
       WHERE refresh_hash=$1 AND revoked_at IS NULL AND expires_at>now() RETURNING user_id`, [sha(refreshToken)]);
    return rows[0]?.user_id as string | undefined;
  });
  if (!out) return res.status(401).json({ error: 'Invalid refresh token' });
  res.json(await issueSession(out, req.get('user-agent')));
}));

authRouter.post('/logout', requireAuth, wrap(async (req: AuthedRequest, res) => {
  await query('UPDATE user_sessions SET revoked_at=now() WHERE id=$1', [req.user!.sid]);
  res.status(204).end();
}));

authRouter.get('/me', requireAuth, wrap(async (req: AuthedRequest, res) => {
  const [u] = await query('SELECT id,email,name,created_at FROM users WHERE id=$1', [req.user!.id]);
  res.json(u);
}));
