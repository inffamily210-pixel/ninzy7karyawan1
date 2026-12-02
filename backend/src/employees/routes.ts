import { Router } from 'express';
import { z } from 'zod';
import { AuthedRequest, requireAuth } from '../auth/middleware';
import { audit, query, tx } from '../db';
import { HttpError, wrap } from '../http';

export const employeesRouter = Router();
employeesRouter.use(requireAuth);

async function findEmployee(idOrSlug: string) {
  const key = z.string().min(1).max(100).parse(idOrSlug);
  const [e] = await query('SELECT * FROM ai_employees WHERE slug=$1 OR id::text=$1', [key]);
  if (!e) throw new HttpError(404, 'Employee not found');
  return e;
}

employeesRouter.get('/', wrap(async (_req, res) => {
  res.json(await query(
    `SELECT e.id,e.slug,e.name,e.avatar_url,e.department,e.job_description,e.personality,e.model,e.status,
       (SELECT version FROM employee_prompts p WHERE p.employee_id=e.id AND p.is_active) AS prompt_version,
       (SELECT count(*) FROM employee_tasks t WHERE t.employee_id=e.id
          AND t.status IN ('PENDING','ASSIGNED','RUNNING','WAITING'))::int AS open_tasks
     FROM ai_employees e ORDER BY e.created_at, e.name`));
}));

employeesRouter.get('/:id', wrap(async (req: AuthedRequest, res) => {
  const e = await findEmployee(req.params.id);
  const uid = req.user!.id;
  const [prompt] = await query('SELECT version,system_prompt FROM employee_prompts WHERE employee_id=$1 AND is_active', [e.id]);
  const [metrics] = await query(
    `SELECT count(*) FILTER (WHERE t.status='COMPLETED')::int AS completed,
            count(*) FILTER (WHERE t.status='FAILED')::int AS failed,
            count(*) FILTER (WHERE t.status IN ('PENDING','ASSIGNED','RUNNING','WAITING'))::int AS open,
            COALESCE(avg(EXTRACT(EPOCH FROM (t.updated_at-t.created_at))) FILTER (WHERE t.status='COMPLETED'),0)::float AS avg_seconds
     FROM employee_tasks t JOIN projects p ON p.id=t.project_id WHERE t.employee_id=$1 AND p.user_id=$2`, [e.id, uid]);
  const tasks = await query(
    `SELECT t.id,t.project_id,t.kind,t.status,t.updated_at FROM employee_tasks t JOIN projects p ON p.id=t.project_id
     WHERE t.employee_id=$1 AND p.user_id=$2 ORDER BY t.created_at DESC LIMIT 10`, [e.id, uid]);
  res.json({ ...e, active_prompt: prompt ?? null, metrics_live: metrics, recent_tasks: tasks });
}));

const patchSchema = z.object({
  name: z.string().min(1).max(80), avatar_url: z.string().url().nullable(),
  job_description: z.string().min(1).max(2000), personality: z.string().max(1000), model: z.string().min(1).max(100),
}).partial().strict().refine(o => Object.keys(o).length > 0, 'No fields to update');

employeesRouter.patch('/:id', wrap(async (req: AuthedRequest, res) => {
  const e = await findEmployee(req.params.id);
  const b = patchSchema.parse(req.body) as Record<string, unknown>;
  const keys = Object.keys(b); // whitelisted by the strict zod schema
  const [u] = await query(
    `UPDATE ai_employees SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(',')} WHERE id=$1 RETURNING *`,
    [e.id, ...keys.map(k => b[k])]);
  await audit(req.user!.id, 'employee.update', 'employee', e.id, { fields: keys });
  res.json(u);
}));

employeesRouter.get('/:id/prompts', wrap(async (req, res) => {
  const e = await findEmployee(req.params.id);
  res.json(await query('SELECT version,system_prompt,is_active,created_at FROM employee_prompts WHERE employee_id=$1 ORDER BY version DESC', [e.id]));
}));

employeesRouter.post('/:id/prompts', wrap(async (req: AuthedRequest, res) => {
  const e = await findEmployee(req.params.id);
  const { system_prompt } = z.object({ system_prompt: z.string().min(20).max(20000) }).parse(req.body);
  const version = await tx(async c => {
    await c.query('SELECT 1 FROM ai_employees WHERE id=$1 FOR UPDATE', [e.id]);
    const { rows } = await c.query('SELECT COALESCE(max(version),0)+1 AS v FROM employee_prompts WHERE employee_id=$1', [e.id]);
    await c.query('UPDATE employee_prompts SET is_active=false WHERE employee_id=$1', [e.id]);
    await c.query('INSERT INTO employee_prompts(employee_id,version,system_prompt,is_active) VALUES($1,$2,$3,true)', [e.id, rows[0].v, system_prompt]);
    return rows[0].v as number;
  });
  await audit(req.user!.id, 'employee.prompt.create', 'employee', e.id, { version });
  res.status(201).json({ version });
}));

employeesRouter.post('/:id/prompts/:version/activate', wrap(async (req: AuthedRequest, res) => {
  const e = await findEmployee(req.params.id);
  const version = z.coerce.number().int().min(1).parse(req.params.version);
  await tx(async c => {
    await c.query('UPDATE employee_prompts SET is_active=false WHERE employee_id=$1', [e.id]);
    const r = await c.query('UPDATE employee_prompts SET is_active=true WHERE employee_id=$1 AND version=$2', [e.id, version]);
    if (r.rowCount === 0) throw new HttpError(404, 'Prompt version not found'); // rolls back
  });
  await audit(req.user!.id, 'employee.prompt.activate', 'employee', e.id, { version });
  res.json({ version });
}));

employeesRouter.get('/:id/logs', wrap(async (req: AuthedRequest, res) => {
  const e = await findEmployee(req.params.id);
  const limit = z.coerce.number().int().min(1).max(200).default(50).parse(req.query.limit);
  res.json(await query(
    `SELECT l.id,l.task_id,l.level,l.message,l.created_at FROM employee_logs l
     LEFT JOIN employee_tasks t ON t.id=l.task_id LEFT JOIN projects p ON p.id=t.project_id
     WHERE l.employee_id=$1 AND (l.task_id IS NULL OR p.user_id=$2) ORDER BY l.id DESC LIMIT $3`, [e.id, req.user!.id, limit]));
}));
