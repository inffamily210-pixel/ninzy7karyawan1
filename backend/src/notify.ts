import { query } from './db';
import { publishEvent } from './events';

export async function notify(userId: string, type: string, title: string, body?: string) {
  const [n] = await query('INSERT INTO notifications(user_id,type,title,body) VALUES($1,$2,$3,$4) RETURNING id,type,title,body,created_at', [userId, type, title, body ?? null]);
  await publishEvent(userId, { type: 'notification.created', notification: n });
}
export async function notifyProject(projectId: string, type: string, title: string, body?: string) {
  const [p] = await query<{ user_id: string }>('SELECT user_id FROM projects WHERE id=$1', [projectId]);
  if (p) await notify(p.user_id, type, title, body);
}
