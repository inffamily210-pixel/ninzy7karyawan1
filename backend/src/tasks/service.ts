import { query, tx } from '../db';
import { emitToProject } from '../events';
import { HttpError } from '../http';
import { canTransition, TaskStatus } from './state';

/** The only sanctioned way to change one task's status (row-locked, validated, logged, broadcast). */
export async function transitionTask(
  id: string, to: TaskStatus, opts: { by?: string; error?: string; output?: unknown } = {},
) {
  const r = await tx(async c => {
    const { rows } = await c.query('SELECT id,status,employee_id,project_id,kind FROM employee_tasks WHERE id=$1 FOR UPDATE', [id]);
    const t = rows[0];
    if (!t) throw new HttpError(404, 'Task not found');
    if (!canTransition(t.status, to)) throw new HttpError(409, `Cannot move task from ${t.status} to ${to}`);
    await c.query(
      'UPDATE employee_tasks SET status=$2, error=COALESCE($3,error), output=COALESCE($4,output), updated_at=now() WHERE id=$1',
      [id, to, opts.error ?? null, opts.output === undefined ? null : JSON.stringify(opts.output)]);
    await c.query(
      'INSERT INTO employee_logs(employee_id,task_id,level,message,meta) VALUES($1,$2,$3,$4,$5)',
      [t.employee_id, id, to === 'FAILED' ? 'error' : 'info', `Task ${t.status} -> ${to}`, JSON.stringify({ by: opts.by ?? 'system' })]);
    return { id, from: t.status as TaskStatus, to, projectId: t.project_id as string, kind: t.kind as string, employeeId: t.employee_id as string };
  });
  try {
    await query(`UPDATE ai_employees SET status=CASE WHEN EXISTS(SELECT 1 FROM employee_tasks WHERE employee_id=$1 AND status='RUNNING') THEN 'WORKING' ELSE 'IDLE' END WHERE id=$1`, [r.employeeId]);
  } catch { /* cosmetic */ }
  await emitToProject(r.projectId, { type: 'task.updated', taskId: id, projectId: r.projectId, kind: r.kind, status: to });
  return r;
}
