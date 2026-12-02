import { audit, query, tx } from '../db';
import { emitToProject } from '../events';
import { HttpError } from '../http';
import { enqueueTask } from '../queue';
import { transitionTask } from '../tasks/service';
import { TaskStatus } from '../tasks/state';
import { downstreamOf, KINDS, PIPELINE, planSchedule } from './pipeline';

const JOB_STATUS: Record<string, string> = { RUNNING: 'RUNNING', AWAITING_APPROVAL: 'COMPLETED', BLOCKED: 'FAILED', NEEDS_ATTENTION: 'FAILED', CANCELLED: 'CANCELLED' };

export async function setProjectStatus(projectId: string, status: string, onlyFrom?: string[]) {
  const rows = await query(
    `UPDATE projects SET status=$2,updated_at=now() WHERE id=$1 AND status<>$2 AND ($3::text[] IS NULL OR status=ANY($3)) RETURNING id`,
    [projectId, status, onlyFrom ?? null]);
  if (!rows[0]) return;
  if (JOB_STATUS[status]) await query(`UPDATE workflow_jobs SET status=$2,updated_at=now() WHERE project_id=$1 AND kind='pipeline'`, [projectId, JOB_STATUS[status]]);
  await emitToProject(projectId, { type: 'project.updated', projectId, status });
}

export async function createPipeline(projectId: string, userId: string) {
  await tx(async c => {
    const { rows: [p] } = await c.query('SELECT status FROM projects WHERE id=$1 AND user_id=$2 FOR UPDATE', [projectId, userId]);
    if (!p) throw new HttpError(404, 'Project not found');
    if (p.status !== 'DRAFT') throw new HttpError(409, `Project is ${p.status}; only DRAFT projects can be started`);
    const slugs = [...new Set(PIPELINE.map(s => s.employee))];
    const { rows: emps } = await c.query('SELECT id,slug FROM ai_employees WHERE slug=ANY($1)', [slugs]);
    const bySlug = new Map<string, string>(emps.map(e => [e.slug, e.id]));
    const missing = slugs.filter(s => !bySlug.has(s));
    if (missing.length) throw new HttpError(409, `Missing employees: ${missing.join(', ')}. Run "npm run seed".`);
    const { rows: [job] } = await c.query(`INSERT INTO workflow_jobs(project_id,kind,status) VALUES($1,'pipeline','RUNNING') RETURNING id`, [projectId]);
    const ids = new Map<string, string>();
    for (const s of PIPELINE) { // topological order, so dependency ids already exist
      const { rows: [t] } = await c.query(
        'INSERT INTO employee_tasks(employee_id,project_id,workflow_job_id,depends_on,kind) VALUES($1,$2,$3,$4,$5) RETURNING id',
        [bySlug.get(s.employee), projectId, job.id, s.dependsOn.map(k => ids.get(k)), s.kind]);
      ids.set(s.kind, t.id);
    }
    await c.query(`UPDATE projects SET status='RUNNING',updated_at=now() WHERE id=$1`, [projectId]);
  });
  await audit(userId, 'project.start', 'project', projectId);
  await emitToProject(projectId, { type: 'project.updated', projectId, status: 'RUNNING' });
  await scheduleReady(projectId);
}

/** Called after every state change: starts every task whose dependencies are all COMPLETED. */
export async function scheduleReady(projectId: string) {
  const tasks = await query<{ id: string; kind: string; status: TaskStatus; depends_on: string[] }>(
    'SELECT id,kind,status,depends_on FROM employee_tasks WHERE project_id=$1', [projectId]);
  const { ready, blocked } = planSchedule(tasks);
  for (const id of ready) {
    try {
      await transitionTask(id, 'ASSIGNED');
      await query('UPDATE employee_tasks SET error=NULL WHERE id=$1', [id]);
      await enqueueTask(id);
    } catch (e) { if (!(e instanceof HttpError && e.status === 409)) throw e; } // another caller got it first
  }
  const byId = new Map(tasks.map(t => [t.id, t.kind]));
  for (const b of blocked) {
    await query(`UPDATE employee_tasks SET error=$2 WHERE id=$1 AND status='PENDING'`, [b.id, `Blocked: dependency ${b.by.join(', ')} failed or was cancelled`]);
  }
  void byId;
  const hasFailed = tasks.some(t => t.status === 'FAILED');
  if (hasFailed || blocked.length) await setProjectStatus(projectId, 'BLOCKED', ['RUNNING']);
  else await setProjectStatus(projectId, 'RUNNING', ['BLOCKED']);
}

/** Re-runs `target` and everything downstream of it. Used by QC and by the user's "request revision". */
export async function requestRevision(projectId: string, target: string, notes: string, by: string) {
  if (!KINDS.includes(target)) throw new HttpError(400, 'Unknown revision target');
  const kinds = [target, ...downstreamOf(target)];
  await tx(async c => {
    const { rows } = await c.query('SELECT id,kind,status,employee_id FROM employee_tasks WHERE project_id=$1 AND kind=ANY($2) FOR UPDATE', [projectId, kinds]);
    if (rows.length !== kinds.length) throw new HttpError(409, 'Project has no pipeline yet');
    const bad = rows.filter(r => !['COMPLETED', 'FAILED', 'PENDING'].includes(r.status));
    if (bad.length) throw new HttpError(409, `Cannot revise while ${bad.map(b => `${b.kind} is ${b.status}`).join(', ')}`);
    for (const r of rows) {
      // sanctioned bulk path: COMPLETED -> REVISION_REQUIRED -> PENDING, FAILED -> PENDING
      await c.query(
        `UPDATE employee_tasks SET status='PENDING',attempts=0,error=NULL,updated_at=now(),
           input=COALESCE(input,'{}'::jsonb) || CASE WHEN $2 THEN jsonb_build_object('revision_notes',$3::text) ELSE '{}'::jsonb END WHERE id=$1`,
        [r.id, r.kind === target, notes]);
      await c.query(`INSERT INTO employee_logs(employee_id,task_id,level,message,meta) VALUES($1,$2,'info',$3,$4)`,
        [r.employee_id, r.id, r.kind === target ? `Revision requested: ${notes}` : `Re-run: upstream "${target}" was revised`, JSON.stringify({ by })]);
    }
    await c.query(`UPDATE projects SET status='RUNNING',updated_at=now() WHERE id=$1`, [projectId]);
  });
  await emitToProject(projectId, { type: 'project.updated', projectId, status: 'RUNNING' });
  await scheduleReady(projectId);
}

export async function cancelProject(projectId: string, userId: string) {
  const [p] = await query('SELECT id FROM projects WHERE id=$1 AND user_id=$2', [projectId, userId]);
  if (!p) throw new HttpError(404, 'Project not found');
  const open = await query<{ id: string }>(`SELECT id FROM employee_tasks WHERE project_id=$1 AND status IN ('PENDING','ASSIGNED','WAITING','RUNNING')`, [projectId]);
  for (const t of open) {
    try { await transitionTask(t.id, 'CANCELLED', { by: userId }); } catch (e) { if (!(e instanceof HttpError && e.status === 409)) throw e; }
  }
  await setProjectStatus(projectId, 'CANCELLED');
  await audit(userId, 'project.cancel', 'project', projectId);
}

export async function retryTask(taskId: string, userId: string) {
  const [t] = await query<{ project_id: string; status: string }>(
    'SELECT t.project_id,t.status FROM employee_tasks t JOIN projects p ON p.id=t.project_id WHERE t.id=$1 AND p.user_id=$2', [taskId, userId]);
  if (!t) throw new HttpError(404, 'Task not found');
  if (t.status !== 'FAILED') throw new HttpError(409, `Only FAILED tasks can be retried (task is ${t.status})`);
  await query('UPDATE employee_tasks SET attempts=0 WHERE id=$1', [taskId]);
  await transitionTask(taskId, 'PENDING', { by: userId });
  await scheduleReady(t.project_id);
}
