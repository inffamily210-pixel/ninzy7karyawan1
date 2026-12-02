import { Router } from 'express';
import { z } from 'zod';
import { AuthedRequest, requireAuth } from '../auth/middleware';
import { query } from '../db';
import { HttpError, wrap } from '../http';
import { cancelProject, createPipeline, requestRevision } from '../orchestrator/orchestrator';
import { KINDS } from '../orchestrator/pipeline';

export const projectsRouter = Router();
projectsRouter.use(requireAuth);

const createSchema = z.object({
  topic: z.string().min(3).max(300),
  language: z.enum(['en', 'id']).default('en'),
  genre: z.string().max(80).optional(), visual_style: z.string().max(200).optional(),
  narrator_voice: z.string().max(80).optional(), music_pref: z.string().max(120).optional(),
  platform: z.enum(['tiktok', 'youtube', 'other']).default('tiktok'),
  aspect_ratio: z.enum(['9:16', '16:9', '1:1']).default('9:16'),
  resolution: z.enum(['720p', '1080p', '4k']).default('1080p'),
  fps: z.union([z.literal(24), z.literal(30), z.literal(60)]).default(30),
  duration_sec: z.number().int().min(5).max(600).default(30),
  voice_speed: z.number().min(0.7).max(1.3).default(1),
  voice_tone: z.string().max(200).optional(),
});

async function own(id: string, userId: string) {
  const [p] = await query('SELECT * FROM projects WHERE id=$1 AND user_id=$2', [z.string().uuid().parse(id), userId]);
  if (!p) throw new HttpError(404, 'Project not found');
  return p;
}

projectsRouter.post('/', wrap(async (req: AuthedRequest, res) => {
  const b = createSchema.parse(req.body);
  const [p] = await query(
    `INSERT INTO projects(user_id,topic,language,genre,visual_style,narrator_voice,music_pref,platform,aspect_ratio,resolution,fps,duration_sec,voice_speed,voice_tone)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
    [req.user!.id, b.topic, b.language, b.genre ?? null, b.visual_style ?? null, b.narrator_voice ?? null, b.music_pref ?? null,
     b.platform, b.aspect_ratio, b.resolution, b.fps, b.duration_sec, b.voice_speed, b.voice_tone ?? null]);
  res.status(201).json(p);
}));

projectsRouter.get('/', wrap(async (req: AuthedRequest, res) => {
  res.json(await query(
    'SELECT id,topic,status,platform,aspect_ratio,resolution,duration_sec,created_at FROM projects WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100', [req.user!.id]));
}));

projectsRouter.get('/:id', wrap(async (req: AuthedRequest, res) => {
  const project = await own(req.params.id, req.user!.id);
  const tasks = await query(
    `SELECT t.id,t.kind,t.status,t.attempts,t.error,t.depends_on,t.updated_at,e.name AS employee_name,e.slug AS employee_slug
     FROM employee_tasks t JOIN ai_employees e ON e.id=t.employee_id WHERE t.project_id=$1`, [project.id]);
  tasks.sort((a: any, b: any) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  res.json({ project, tasks });
}));

projectsRouter.post('/:id/start', wrap(async (req: AuthedRequest, res) => {
  await createPipeline(z.string().uuid().parse(req.params.id), req.user!.id);
  res.status(202).json({ started: true });
}));

projectsRouter.post('/:id/revision', wrap(async (req: AuthedRequest, res) => {
  const p = await own(req.params.id, req.user!.id);
  const b = z.object({ target: z.string().refine(k => KINDS.includes(k), 'Unknown target'), notes: z.string().min(5).max(2000) }).parse(req.body);
  await requestRevision(p.id, b.target, b.notes, req.user!.id);
  res.status(202).json({ revising: b.target });
}));

projectsRouter.post('/:id/cancel', wrap(async (req: AuthedRequest, res) => {
  await cancelProject(z.string().uuid().parse(req.params.id), req.user!.id);
  res.status(204).end();
}));
