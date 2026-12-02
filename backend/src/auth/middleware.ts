import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { query } from '../db';

export interface AuthedRequest extends Request { user?: { id: string; sid: string } }

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = req.headers.authorization?.replace(/^Bearer /, '');
  if (!token) return res.status(401).json({ error: 'Missing token' });
  try {
    const p = jwt.verify(token, config.JWT_SECRET) as { sub: string; sid: string };
    const [s] = await query('SELECT 1 FROM user_sessions WHERE id=$1 AND revoked_at IS NULL AND expires_at>now()', [p.sid]);
    if (!s) return res.status(401).json({ error: 'Session expired' });
    req.user = { id: p.sub, sid: p.sid };
    next();
  } catch { res.status(401).json({ error: 'Invalid token' }); }
}
