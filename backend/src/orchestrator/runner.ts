import { z } from 'zod';
import { query } from '../db';
import { HttpError } from '../http';
import { notifyProject } from '../notify';
import { enqueueTask } from '../queue';
import { transitionTask } from '../tasks/service';
import { getHandler, getTimeoutMs, NonRetryableError } from './handlers';
import { requestRevision, scheduleReady, setProjectStatus } from './orchestrator';
import { backoffMs, KINDS, MAX_ATTEMPTS, MAX_AUTO_REVISIONS } from './pipeline';

const STALL_MINUTES = 15;

export const qcSchema = z.object({
  passed: z.boolean(), revision_required: z.boolean(),
  revision_target: z.string().refine(k => KINDS.includes(k) && k !== 'qc', 'invalid revision_target').optional(),
  notes: z.string().optional(), score: z.number().optional(),
});

const ignoreConflict = (e: unknown) => { if (e instanceof HttpError && (e.status === 409 || e.status === 404)) return; throw e; };
const withTimeout = <T>(p: Promise<T>, ms: number) => new Promise<T>((res, rej) => {
  const t = setTimeout(() => rej(new Error(`Handler timed out after ${ms / 1000}s`)), ms);
  p.then(v => { clearTimeout(t); res(v); }, e => { clearTimeout(t); rej(e); });
});

export async function processTask(taskId: string) {
  try { await transitionTask(taskId, 'RUNNING'); } catch (e) { return ignoreConflict(e); } // cancelled/duplicate job: skip
  const [t] = await query('SELECT * FROM employee_tasks WHERE id=$1', [taskId]);
  const [project] = await query('SELECT * FROM projects WHERE id=$1', [t.project_id]);
  const [employee] = await query('SELECT * FROM ai_employees WHERE id=$1', [t.employee_id]);
  const [prompt] = await query('SELECT system_prompt FROM employee_prompts WHERE employee_id=$1 AND is_active', [t.employee_id]);
  const deps = await query(
    `SELECT d.kind,d.output,e.name AS employee_name FROM employee_tasks d JOIN ai_employees e ON e.id=d.employee_id WHERE d.id=ANY($1)`, [t.depends_on]);
  const log = (level: string, message: string, meta?: object) =>
    query('INSERT INTO employee_logs(employee_id,task_id,level,message,meta) VALUES($1,$2,$3,$4,$5)', [t.employee_id, taskId, level, message, meta ? JSON.stringify(meta) : null]);

  for (const d of deps) await log('info', `Handoff: received "${d.kind}" from ${d.employee_name}`); // communication history

  // Heartbeat so long jobs (renders) are not mistaken for stalled ones by the reaper.
  const beat = setInterval(() => { query(`UPDATE employee_tasks SET updated_at=now() WHERE id=$1 AND status='RUNNING'`, [taskId]).catch(() => {}); }, 60_000);
  let output: unknown;
  try {
    const handler = getHandler(t.kind);
    if (!handler) throw new NonRetryableError(`No handler registered for "${t.kind}" (provider integration not implemented yet)`);
    output = await withTimeout(handler({
      task: t, project, employee, systemPrompt: prompt?.system_prompt ?? '',
      inputs: Object.fromEntries(deps.map(d => [d.kind, d.output])), log: log as any,
    }), getTimeoutMs(t.kind));
    if (t.kind === 'qc') qcSchema.parse(output); // never trust an unvalidated QC verdict
  } catch (err) { return handleFailure(taskId, err); } finally { clearInterval(beat); }

  try { await transitionTask(taskId, 'COMPLETED', { output }); } catch (e) { return ignoreConflict(e); } // cancelled meanwhile: discard
  try { await onCompleted(t, output); } catch (e) {
    await log('error', `Post-completion step failed: ${(e as Error).message}`);
    await setProjectStatus(t.project_id, 'NEEDS_ATTENTION');
    await notifyProject(t.project_id, 'error', 'Pipeline needs attention', (e as Error).message);
  }
}

async function onCompleted(t: { id: string; project_id: string; kind: string }, output: unknown) {
  if (t.kind !== 'qc') return scheduleReady(t.project_id);
  const q = qcSchema.parse(output);
  if (q.revision_required) {
    const [p] = await query<{ revision_round: number }>('SELECT revision_round FROM projects WHERE id=$1', [t.project_id]);
    if (!q.revision_target || p.revision_round >= MAX_AUTO_REVISIONS) {
      await setProjectStatus(t.project_id, 'NEEDS_ATTENTION');
      return notifyProject(t.project_id, 'qc_failed', 'QC needs your decision', `Automatic revision limit reached. ${q.notes ?? ''}`);
    }
    await query('UPDATE projects SET revision_round=revision_round+1 WHERE id=$1', [t.project_id]);
    return requestRevision(t.project_id, q.revision_target, q.notes ?? 'QC requested a revision', 'qc');
  }
  if (!q.passed) {
    await setProjectStatus(t.project_id, 'NEEDS_ATTENTION');
    return notifyProject(t.project_id, 'qc_failed', 'QC failed', q.notes);
  }
  await setProjectStatus(t.project_id, 'AWAITING_APPROVAL');
  await notifyProject(t.project_id, 'approval_requested', 'Video ready for your approval');
}

export async function handleFailure(taskId: string, err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  let a: { attempts: number; project_id: string; kind: string; employee_id: string };
  try {
    const [row] = await query(`UPDATE employee_tasks SET attempts=attempts+1 WHERE id=$1 AND status='RUNNING' RETURNING attempts,project_id,kind,employee_id`, [taskId]);
    if (!row) return; // not running anymore (cancelled)
    a = row;
    await transitionTask(taskId, 'FAILED', { error: msg });
  } catch (e) { return ignoreConflict(e); }

  if (!(err instanceof NonRetryableError) && a.attempts < MAX_ATTEMPTS) {
    const delay = backoffMs(a.attempts);
    await transitionTask(taskId, 'PENDING'); // explicit retry path
    await transitionTask(taskId, 'ASSIGNED');
    await query(`INSERT INTO employee_logs(employee_id,task_id,level,message) VALUES($1,$2,'warn',$3)`,
      [a.employee_id, taskId, `Retry ${a.attempts}/${MAX_ATTEMPTS - 1} in ${delay / 1000}s after: ${msg}`]);
    return void (await enqueueTask(taskId, delay));
  }
  await notifyProject(a.project_id, 'task_failed', `Task "${a.kind}" failed`, msg);
  await scheduleReady(a.project_id); // flags dependents as blocked + project BLOCKED
}

/** Finds tasks stuck in RUNNING (worker crashed) and routes them through normal failure handling. */
export async function reapStalled() {
  const rows = await query<{ id: string }>(`SELECT id FROM employee_tasks WHERE status='RUNNING' AND updated_at < now() - ($1 || ' minutes')::interval`, [String(STALL_MINUTES)]);
  for (const r of rows) await handleFailure(r.id, new Error(`Stalled: no progress for ${STALL_MINUTES} minutes`));
}
