import { dependencyState, TaskStatus } from '../tasks/state';

export interface Step { kind: string; employee: string; dependsOn: string[] }

export const PIPELINE: Step[] = [
  { kind: 'research',   employee: 'creative-director',    dependsOn: [] },
  { kind: 'script',     employee: 'scriptwriter',         dependsOn: ['research'] },
  { kind: 'storyboard', employee: 'video-director',       dependsOn: ['script'] },
  { kind: 'voice',      employee: 'voice-artist',         dependsOn: ['script', 'storyboard'] },
  { kind: 'assets',     employee: 'video-editor',         dependsOn: ['storyboard'] },      // parallel with voice
  { kind: 'render',     employee: 'video-editor',         dependsOn: ['assets', 'voice'] }, // needs real audio durations
  { kind: 'metadata',   employee: 'social-media-manager', dependsOn: ['script', 'render'] },
  { kind: 'qc',         employee: 'quality-control',      dependsOn: ['render', 'metadata'] },
];
export const KINDS = PIPELINE.map(s => s.kind);
export const MAX_ATTEMPTS = 3;
export const MAX_AUTO_REVISIONS = 2;
export const backoffMs = (attempt: number) => Math.min(60_000, 2_000 * 2 ** (attempt - 1));

/** Transitive dependents of a step, in pipeline order (excludes the step itself). */
export function downstreamOf(kind: string): string[] {
  const out = new Set<string>();
  const visit = (k: string) => { for (const s of PIPELINE) if (s.dependsOn.includes(k) && !out.has(s.kind)) { out.add(s.kind); visit(s.kind); } };
  visit(kind);
  return KINDS.filter(k => out.has(k));
}

export interface TaskRow { id: string; kind: string; status: TaskStatus; depends_on: string[] }

/** Decide what can start now and what is blocked. A failed/cancelled/missing dependency is never skipped. */
export function planSchedule(tasks: TaskRow[]) {
  const byId = new Map(tasks.map(t => [t.id, t]));
  const ready: string[] = [];
  const blocked: { id: string; by: string[] }[] = [];
  for (const t of tasks) {
    if (t.status !== 'PENDING') continue;
    const deps = t.depends_on.map(id => byId.get(id));
    if (deps.some(d => !d)) { blocked.push({ id: t.id, by: ['missing'] }); continue; }
    const state = dependencyState(deps.map(d => d!.status));
    if (state === 'READY') ready.push(t.id);
    else if (state === 'BLOCKED') blocked.push({ id: t.id, by: deps.filter(d => d!.status === 'FAILED' || d!.status === 'CANCELLED').map(d => d!.kind) });
  }
  return { ready, blocked };
}
