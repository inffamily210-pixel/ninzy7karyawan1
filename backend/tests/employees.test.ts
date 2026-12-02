import { describe, expect, it } from 'vitest';
import { EMPLOYEES } from '../src/employees/data';
import { canTransition, dependencyState } from '../src/tasks/state';

describe('seed data', () => {
  it('has the 7 employees with unique slugs and required fields', () => {
    expect(EMPLOYEES).toHaveLength(7);
    expect(new Set(EMPLOYEES.map(e => e.slug)).size).toBe(7);
    for (const e of EMPLOYEES) for (const k of ['name', 'department', 'model', 'personality', 'job', 'prompt'] as const) expect(e[k].length).toBeGreaterThan(5);
  });
});

describe('task state machine', () => {
  it('allows valid and rejects invalid transitions', () => {
    expect(canTransition('PENDING', 'ASSIGNED')).toBe(true);
    expect(canTransition('FAILED', 'PENDING')).toBe(true);
    expect(canTransition('PENDING', 'COMPLETED')).toBe(false);
    expect(canTransition('CANCELLED', 'PENDING')).toBe(false);
  });
  it('never treats a failed dependency as satisfied', () => {
    expect(dependencyState(['COMPLETED', 'COMPLETED'])).toBe('READY');
    expect(dependencyState(['COMPLETED', 'RUNNING'])).toBe('WAITING');
    expect(dependencyState(['COMPLETED', 'FAILED'])).toBe('BLOCKED');
    expect(dependencyState(['CANCELLED'])).toBe('BLOCKED');
  });
});
