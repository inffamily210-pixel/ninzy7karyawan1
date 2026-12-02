import { Worker } from 'bullmq';
import pino from 'pino';
import { config } from './config';
import './content/handlers'; // Phase 4: research + script
import './production/storyboard-handler'; // Phase 5
import './production/assets-handler'; // Phase 5
import './production/voice-handler'; // Phase 6
import './render/render-handler'; // Phase 6 (Remotion)
import { registerDryRun } from './orchestrator/dryrun';
import { processTask, reapStalled } from './orchestrator/runner';
import { bullConnection, QUEUE_NAME } from './queue';
import { ensureBucket } from './storage';

const log = pino();
// Phases 7-8 add more real handlers (metadata, qc) and FFmpeg post-processing via imports like the ones above.
ensureBucket().catch(e => log.error(e, 'object storage not reachable'));
if (config.DRY_RUN !== 'false') { registerDryRun(config.DRY_RUN); log.warn(`DRY_RUN=${config.DRY_RUN}: stub handlers active, nothing is generated for stubbed steps`); }

const worker = new Worker(QUEUE_NAME, job => processTask(job.data.taskId), { connection: bullConnection, concurrency: config.WORKER_CONCURRENCY });
worker.on('failed', (job, err) => log.error({ jobId: job?.id, err: err.message }, 'job crashed'));
const reaper = setInterval(() => reapStalled().catch(e => log.error(e, 'reaper failed')), 60_000);

const stop = async () => { clearInterval(reaper); await worker.close(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
log.info(`Worker started (concurrency ${config.WORKER_CONCURRENCY})`);
