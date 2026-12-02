import express, { Router } from 'express';
import { z } from 'zod';
import { AuthedRequest, requireAuth } from '../auth/middleware';
import { query } from '../db';
import { HttpError, wrap } from '../http';
import { requestRevision } from '../orchestrator/orchestrator';
import { presignGet } from '../storage';
import { saveMusic } from './store';

const uuid = z.string().uuid();
async function ownProject(id: unknown, userId: string) {
  const pid = uuid.parse(id);
  const [p] = await query('SELECT id FROM projects WHERE id=$1 AND user_id=$2', [pid, userId]);
  if (!p) throw new HttpError(404, 'Project not found');
  return pid;
}

export const storyboardsRouter = Router();
storyboardsRouter.use(requireAuth);
storyboardsRouter.get('/', wrap(async (req: AuthedRequest, res) => {
  const pid = await ownProject(req.query.project_id, req.user!.id);
  const sbs = await query('SELECT id,version,style_guide,created_at FROM storyboards WHERE project_id=$1 ORDER BY version DESC', [pid]);
  for (const sb of sbs) (sb as any).scenes = await query('SELECT * FROM scenes WHERE storyboard_id=$1 ORDER BY idx', [sb.id]);
  res.json(sbs);
}));

export const assetsRouter = Router();
assetsRouter.use(requireAuth);
assetsRouter.get('/', wrap(async (req: AuthedRequest, res) => {
  const pid = await ownProject(req.query.project_id, req.user!.id);
  const rows = await query('SELECT id,scene_id,kind,name,is_reference,version,provider,license,storage_key,created_at FROM visual_assets WHERE project_id=$1 AND approved ORDER BY created_at', [pid]);
  res.json(await Promise.all(rows.map(async ({ storage_key, ...a }: any) => ({ ...a, url: await presignGet(storage_key) }))));
}));

/** Rejecting an asset (or a reference, plus every scene image built on it) regenerates it on the next assets run. */
assetsRouter.post('/:id/reject', wrap(async (req: AuthedRequest, res) => {
  const [a] = await query('SELECT a.id,a.project_id FROM visual_assets a JOIN projects p ON p.id=a.project_id WHERE a.id=$1 AND p.user_id=$2', [uuid.parse(req.params.id), req.user!.id]);
  if (!a) throw new HttpError(404, 'Asset not found');
  const flagged = await query<{ id: string }>(
    `UPDATE visual_assets SET approved=false WHERE project_id=$1 AND approved AND (id=$2 OR meta->'reference_ids' @> to_jsonb($2::text)) RETURNING id`, [a.project_id, a.id]);
  try { await requestRevision(a.project_id, 'assets', 'An asset was rejected by the reviewer; regenerate it.', req.user!.id); }
  catch (e) { await query('UPDATE visual_assets SET approved=true WHERE id=ANY($1)', [flagged.map(f => f.id)]); throw e; }
  res.status(202).json({ rejected: flagged.length });
}));

/** Latest voiceover per scene of the current storyboard. */
assetsRouter.get('/audio', wrap(async (req: AuthedRequest, res) => {
  const pid = await ownProject(req.query.project_id, req.user!.id);
  const rows = await query(
    `SELECT DISTINCT ON (a.scene_id) a.id,a.scene_id,s.idx,a.provider,a.duration_ms,a.storage_key FROM audio_assets a JOIN scenes s ON s.id=a.scene_id
     WHERE a.project_id=$1 AND a.kind='voiceover' AND s.storyboard_id=(SELECT id FROM storyboards WHERE project_id=$1 ORDER BY version DESC LIMIT 1)
     ORDER BY a.scene_id,a.created_at DESC`, [pid]);
  rows.sort((a: any, b: any) => a.idx - b.idx);
  res.json(await Promise.all(rows.map(async ({ storage_key, ...a }: any) => ({ ...a, url: await presignGet(storage_key) }))));
}));

export const videoRouter = Router();
videoRouter.use(requireAuth);
videoRouter.get('/renders', wrap(async (req: AuthedRequest, res) => {
  const pid = await ownProject(req.query.project_id, req.user!.id);
  const rows = await query('SELECT id,version,status,storage_key,thumbnail_key,width,height,fps,duration_ms,error,meta,created_at FROM video_renders WHERE project_id=$1 ORDER BY version DESC', [pid]);
  res.json(await Promise.all(rows.map(async ({ storage_key, thumbnail_key, ...r }: any) => ({
    ...r, url: storage_key ? await presignGet(storage_key) : null, thumbnail_url: thumbnail_key ? await presignGet(thumbnail_key) : null,
    srt_url: r.meta?.srt_key ? await presignGet(r.meta.srt_key) : null }))));
}));
videoRouter.get('/status', wrap(async (req: AuthedRequest, res) => {
  const pid = await ownProject(req.query.project_id, req.user!.id);
  const [project] = await query('SELECT status FROM projects WHERE id=$1', [pid]);
  const tasks = await query('SELECT kind,status,attempts,error FROM employee_tasks WHERE project_id=$1', [pid]);
  const [latest] = await query('SELECT id,version,status FROM video_renders WHERE project_id=$1 ORDER BY version DESC LIMIT 1', [pid]);
  res.json({ status: project.status, tasks, latest_render: latest ?? null });
}));
/** Re-runs the render step (and the steps after it). */
videoRouter.post('/render', wrap(async (req: AuthedRequest, res) => {
  const pid = await ownProject(req.body?.project_id, req.user!.id);
  await requestRevision(pid, 'render', 'Manual re-render requested', req.user!.id);
  res.status(202).json({ rendering: true });
}));

/** Background music: raw audio body (Content-Type audio/*), licence declared by the user. Re-render to apply. */
videoRouter.put('/music', express.raw({ type: 'audio/*', limit: '30mb' }), wrap(async (req: AuthedRequest, res) => {
  const pid = await ownProject(req.query.project_id, req.user!.id);
  const license = z.string().min(3).max(300).parse(req.query.license);
  const body = req.body as Buffer;
  if (!Buffer.isBuffer(body) || body.length < 1000) throw new HttpError(400, 'Send the audio file as the raw request body (Content-Type audio/*)');
  res.status(201).json(await saveMusic({ projectId: pid, bytes: body, license }));
}));
videoRouter.get('/music', wrap(async (req: AuthedRequest, res) => {
  const pid = await ownProject(req.query.project_id, req.user!.id);
  const [m] = await query(`SELECT id,duration_ms,license,created_at FROM audio_assets WHERE project_id=$1 AND kind='music' ORDER BY created_at DESC LIMIT 1`, [pid]);
  res.json(m ?? null);
}));
videoRouter.delete('/music', wrap(async (req: AuthedRequest, res) => {
  const pid = await ownProject(req.query.project_id, req.user!.id);
  await query(`DELETE FROM audio_assets WHERE project_id=$1 AND kind='music'`, [pid]);
  res.status(204).end();
}));
