import { Queue } from 'bullmq';
import { config } from './config';

export const QUEUE_NAME = 'agent-tasks';
const u = new URL(config.REDIS_URL);
export const bullConnection = {
  host: u.hostname, port: Number(u.port || 6379), password: u.password || undefined,
  tls: u.protocol === 'rediss:' ? {} : undefined, maxRetriesPerRequest: null as null,
};
export const agentQueue = new Queue(QUEUE_NAME, { connection: bullConnection, defaultJobOptions: { removeOnComplete: true, removeOnFail: true } });
export const enqueueTask = (taskId: string, delay = 0) => agentQueue.add('run', { taskId }, { delay });
