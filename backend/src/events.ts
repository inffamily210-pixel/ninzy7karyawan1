import IORedis from 'ioredis';
import pino from 'pino';
import { config } from './config';
import { query } from './db';

export const CHANNEL = 'studio:events';
const log = pino();
let pub: IORedis | undefined;

/** Fire-and-forget: a Redis hiccup must never break a workflow step. */
export async function publishEvent(userId: string, event: object) {
  try {
    pub ??= new IORedis(config.REDIS_URL);
    await pub.publish(CHANNEL, JSON.stringify({ userId, event }));
  } catch (e) { log.warn(e, 'event publish failed'); }
}

export async function emitToProject(projectId: string, event: object) {
  const [p] = await query<{ user_id: string }>('SELECT user_id FROM projects WHERE id=$1', [projectId]);
  if (p) await publishEvent(p.user_id, event);
}
