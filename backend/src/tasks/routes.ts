import { Router } from 'express';
import { z } from 'zod';
import { AuthedRequest, requireAuth } from '../auth/middleware';
import { query } from '../db';
import { HttpError, wrap } from '../http';
import { retryTask } from '../orchestrator/orchestrator';
import { transitionTask } from './service';

export const tasksRouter = Router();
tasksRouter.use(requireAuth);

const listSchema = z.object({
  project_id: z.string().uuid().optional(),
  employee_id: z.string().uuid().optional(),
  status: z.enum(['PENDING', 'ASSIGNED', 'RUNNING', 'WAITING', 'COMPLETED', 'FAILED', 'REVISION_REQUIRED', 'CANCELLED']).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

tasksRouter.get('/', wrap(async (req: AuthedRequest, res) => {
  const f = listSchema.parse(req.query);
  res.json(await query(
    `SELECT t.id,t.employee_id,t.project_id,t.kind,t.status,t.depends_on,t.attempts,t.error,t.created_at,t.updated_at
     FROM employee_tasks t JOIN projects p ON p.id=t.project_id
     WHERE p.user_id=$1 AND ($2::uuid IS NULL OR t.project_id=$2) AND ($3::uuid IS NULL OR t.employee_id=$3)
       AND ($4::task_status IS NULL OR t.status=$4)
     ORDER BY t.created_at DESC LIMIT $5`,
    [req.user!.id, f.project_id ?? null, f.employee_id ?? null, f.status ?? null, f.limit]));
}));

async function ownTask(id: string, userId: string) {
  const [t] = await query(
    `SELECT t.* FROM employee_tasks t JOIN projects p ON p.id=t.project_id WHERE t.id=$1 AND p.user_id=$2`, [id, userId]);
  if (!t) throw new HttpError(404, 'Task not found');
  return t;
}

tasksRouter.get('/:id', wrap(async (req: AuthedRequest, res) => {
  res.json(await ownTask(z.string().uuid().parse(req.params.id), req.user!.id));
}));

tasksRouter.post('/:id/cancel', wrap(async (req: AuthedRequest, res) => {
  const id = z.string().uuid().parse(req.params.id);
  await ownTask(id, req.user!.id);
  // Phase 3: the orchestrator will also abort the running queue job.
  res.json(await transitionTask(id, 'CANCELLED', { by: req.user!.id }));
}));

tasksRouter.post('/:id/retry', wrap(async (req: AuthedRequest, res) => {
  await retryTask(z.string().uuid().parse(req.params.id), req.user!.id);
  res.status(202).json({ retrying: true });
}));
