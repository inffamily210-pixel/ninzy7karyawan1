import { Pool, PoolClient } from 'pg';
import { config } from './config';

export const pool = new Pool({ connectionString: config.DATABASE_URL });
export const query = <T = any>(text: string, params: any[] = []) => pool.query(text, params).then(r => r.rows as T[]);

export async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}

export const audit = (actor: string | null, action: string, entity?: string, entityId?: string, meta?: object) =>
  query('INSERT INTO system_logs(actor_user_id,action,entity,entity_id,meta) VALUES($1,$2,$3,$4,$5)',
    [actor, action, entity ?? null, entityId ?? null, meta ? JSON.stringify(meta) : null]);
