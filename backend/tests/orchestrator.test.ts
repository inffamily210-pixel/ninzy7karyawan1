import { describe, expect, it } from 'vitest';
import { EMPLOYEES } from '../src/employees/data';
import { backoffMs, downstreamOf, KINDS, PIPELINE, planSchedule, TaskRow } from '../src/orchestrator/pipeline';
import { TaskStatus } from '../src/tasks/state';

const mk = (): TaskRow[] => PIPELINE.map(s => ({ id: s.kind, kind: s.kind, status: 'PENDING' as TaskStatus, depends_on: s.dependsOn }));
const set = (ts: TaskRow[], m: Record<string, TaskStatus>) => ts.forEach(t => { if (m[t.id]) t.status = m[t.id]; });

describe('pipeline definition', () => {
  it('is acyclic (deps come earlier), unique, and uses seeded employees', () => {
    expect(new Set(KINDS).size).toBe(KINDS.length);
    PIPELINE.forEach((s, i) => s.dependsOn.forEach(d => expect(KINDS.indexOf(d)).toBeLessThan(i)));
    const slugs = new Set(EMPLOYEES.map(e => e.slug));
    PIPELINE.forEach(s => expect(slugs.has(s.employee)).toBe(true));
    expect(new Set(PIPELINE.map(s => s.employee)).size).toBe(7);
  });
  it('computes transitive downstream steps', () => {
    expect(downstreamOf('script')).toEqual(['storyboard', 'voice', 'assets', 'render', 'metadata', 'qc']);
    expect(downstreamOf('voice')).toEqual(['render', 'metadata', 'qc']);
    expect(downstreamOf('qc')).toEqual([]);
  });
  it('backs off exponentially with a cap', () => {
    expect([1, 2, 3].map(backoffMs)).toEqual([2000, 4000, 8000]);
    expect(backoffMs(20)).toBe(60000);
  });
});

describe('workflow simulation', () => {
  it('runs in dependency order, parallelising only independent steps', () => {
    const ts = mk(); const waves: string[][] = [];
    for (let i = 0; i < 20; i++) {
      const { ready } = planSchedule(ts);
      if (!ready.length) break;
      waves.push(ready); set(ts, Object.fromEntries(ready.map(r => [r, 'COMPLETED'])));
    }
    expect(waves).toEqual([['research'], ['script'], ['storyboard'], ['voice', 'assets'], ['render'], ['metadata'], ['qc']]);
  });
  it('blocks (never skips) steps whose dependency failed, while independent branches continue', () => {
    const ts = mk();
    set(ts, { research: 'COMPLETED', script: 'COMPLETED', storyboard: 'COMPLETED', voice: 'FAILED' });
    const plan = planSchedule(ts);
    expect(plan.ready).toEqual(['assets']);
    expect(plan.blocked).toEqual([{ id: 'render', by: ['voice'] }]);
  });
  it('treats a missing dependency as blocked', () => {
    expect(planSchedule([{ id: 'a', kind: 'a', status: 'PENDING', depends_on: ['ghost'] }]).blocked).toEqual([{ id: 'a', by: ['missing'] }]);
  });
  it('re-runs revised steps in order after a revision reset', () => {
    const ts = mk();
    set(ts, { research: 'COMPLETED', script: 'COMPLETED', storyboard: 'COMPLETED', voice: 'COMPLETED', assets: 'COMPLETED' });
    // QC asks to revise "storyboard": it and everything downstream go back to PENDING
    set(ts, Object.fromEntries(['storyboard', ...downstreamOf('storyboard')].map(k => [k, 'PENDING' as TaskStatus])));
    expect(planSchedule(ts).ready).toEqual(['storyboard']);
  });
});
