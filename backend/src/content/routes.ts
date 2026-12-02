import { Router } from 'express';
import { z } from 'zod';
import { AuthedRequest, requireAuth } from '../auth/middleware';
import { query } from '../db';
import { HttpError, wrap } from '../http';
import { requestRevision } from '../orchestrator/orchestrator';

const projectId = z.string().uuid();
async function ownProject(id: unknown, userId: string) {
  const pid = projectId.parse(id);
  const [p] = await query('SELECT id FROM projects WHERE id=$1 AND user_id=$2', [pid, userId]);
  if (!p) throw new HttpError(404, 'Project not found');
  return pid;
}

export const ideasRouter = Router();
ideasRouter.use(requireAuth);
ideasRouter.get('/', wrap(async (req: AuthedRequest, res) => {
  const pid = await ownProject(req.query.project_id, req.user!.id);
  res.json(await query('SELECT id,title,concept,target_audience,score,selected,created_at FROM content_ideas WHERE project_id=$1 ORDER BY created_at DESC, score DESC', [pid]));
}));

/** Choosing another idea re-runs the script (and everything after it) with that idea. */
ideasRouter.post('/:id/select', wrap(async (req: AuthedRequest, res) => {
  const [idea] = await query(
    'SELECT i.id,i.title,i.concept,i.project_id FROM content_ideas i JOIN projects p ON p.id=i.project_id WHERE i.id=$1 AND p.user_id=$2', [projectId.parse(req.params.id), req.user!.id]);
  if (!idea) throw new HttpError(404, 'Idea not found');
  const [prev] = await query('SELECT id FROM content_ideas WHERE project_id=$1 AND selected', [idea.project_id]);
  await query('UPDATE content_ideas SET selected=(id=$1) WHERE project_id=$2', [idea.id, idea.project_id]);
  try { await requestRevision(idea.project_id, 'script', `Use this idea: "${idea.title}" - ${idea.concept}`, req.user!.id); }
  catch (e) { // restore the previous choice if the revision could not start
    await query('UPDATE content_ideas SET selected=(id=$1) WHERE project_id=$2', [prev?.id ?? null, idea.project_id]);
    throw e;
  }
  res.status(202).json({ selected: idea.id });
}));

export const researchRouter = Router();
researchRouter.use(requireAuth);
researchRouter.get('/', wrap(async (req: AuthedRequest, res) => {
  const pid = await ownProject(req.query.project_id, req.user!.id);
  res.json(await query('SELECT id,body,sources,created_at FROM research_reports WHERE project_id=$1 ORDER BY created_at DESC', [pid]));
}));

export const scriptsRouter = Router();
scriptsRouter.use(requireAuth);
scriptsRouter.get('/', wrap(async (req: AuthedRequest, res) => {
  const pid = await ownProject(req.query.project_id, req.user!.id);
  res.json(await query('SELECT * FROM scripts WHERE project_id=$1 ORDER BY version DESC', [pid]));
}));
scriptsRouter.get('/:id', wrap(async (req: AuthedRequest, res) => {
  const [s] = await query('SELECT s.* FROM scripts s JOIN projects p ON p.id=s.project_id WHERE s.id=$1 AND p.user_id=$2', [projectId.parse(req.params.id), req.user!.id]);
  if (!s) throw new HttpError(404, 'Script not found');
  res.json(s);
}));
