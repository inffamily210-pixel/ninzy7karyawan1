import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import pino from 'pino';
import { ZodError } from 'zod';
import { authRouter } from './auth/routes';
import { config } from './config';
import { ideasRouter, researchRouter, scriptsRouter } from './content/routes';
import { employeesRouter } from './employees/routes';
import { HttpError } from './http';
import { assetsRouter, storyboardsRouter, videoRouter } from './production/routes';
import { projectsRouter } from './projects/routes';
import { tasksRouter } from './tasks/routes';

export const log = pino();
export const app = express();

app.use(helmet());
app.use(cors({ origin: config.CORS_ORIGINS.split(','), credentials: true }));
app.use(express.json({ limit: '1mb' }));

app.get('/health', (_req, res) => res.json({ ok: true }));
app.use('/api/auth', authRouter);
app.use('/api/employees/tasks', tasksRouter); // must be mounted before /api/employees/:id
app.use('/api/employees', employeesRouter);
app.use('/api/projects', projectsRouter);
app.use('/api/ideas', ideasRouter);
app.use('/api/research', researchRouter);
app.use('/api/scripts', scriptsRouter);
app.use('/api/storyboards', storyboardsRouter);
app.use('/api/assets', assetsRouter);
app.use('/api/video', videoRouter);

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err instanceof ZodError) return res.status(400).json({ error: 'Validation failed', issues: err.issues });
  log.error(err);
  res.status(500).json({ error: 'Internal server error' });
});
