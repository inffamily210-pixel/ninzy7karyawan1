import { describe, expect, it } from 'vitest';
import { loginSchema, registerSchema } from '../src/auth/schemas';

describe('auth schemas', () => {
  it('rejects short passwords', () => {
    expect(registerSchema.safeParse({ email: 'a@b.com', name: 'A', password: 'short' }).success).toBe(false);
  });
  it('accepts valid registration', () => {
    expect(registerSchema.safeParse({ email: 'a@b.com', name: 'A', password: 'a-long-passphrase-1' }).success).toBe(true);
  });
  it('rejects bad email on login', () => {
    expect(loginSchema.safeParse({ email: 'nope', password: 'x' }).success).toBe(false);
  });
});
