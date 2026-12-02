export type TaskStatus = 'PENDING' | 'ASSIGNED' | 'RUNNING' | 'WAITING' | 'COMPLETED' | 'FAILED' | 'REVISION_REQUIRED' | 'CANCELLED';

const TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  PENDING: ['ASSIGNED', 'CANCELLED'],
  ASSIGNED: ['RUNNING', 'PENDING', 'CANCELLED'],
  RUNNING: ['COMPLETED', 'FAILED', 'WAITING', 'REVISION_REQUIRED', 'CANCELLED'],
  WAITING: ['RUNNING', 'FAILED', 'CANCELLED'],
  COMPLETED: ['REVISION_REQUIRED'],
  FAILED: ['PENDING', 'CANCELLED'], // PENDING = explicit retry
  REVISION_REQUIRED: ['PENDING', 'CANCELLED'],
  CANCELLED: [],
};

export const canTransition = (from: TaskStatus, to: TaskStatus) => TRANSITIONS[from].includes(to);

/** READY: every dependency completed. BLOCKED: a dependency failed/was cancelled (never skipped silently). */
export function dependencyState(deps: TaskStatus[]): 'READY' | 'WAITING' | 'BLOCKED' {
  if (deps.some(d => d === 'FAILED' || d === 'CANCELLED')) return 'BLOCKED';
  return deps.every(d => d === 'COMPLETED') ? 'READY' : 'WAITING';
}
