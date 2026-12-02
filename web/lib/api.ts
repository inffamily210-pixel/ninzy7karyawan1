export const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
type Tokens = { accessToken: string; refreshToken: string };
const read = (): Tokens | null => (typeof window === 'undefined' ? null : JSON.parse(localStorage.getItem('tok') || 'null'));
export const logout = () => { localStorage.removeItem('tok'); location.href = '/login'; };

async function refresh() {
  const t = read();
  if (!t) return false;
  const r = await fetch(`${BASE}/api/auth/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: t.refreshToken }) });
  if (!r.ok) { localStorage.removeItem('tok'); return false; }
  localStorage.setItem('tok', JSON.stringify(await r.json()));
  return true;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const go = () => fetch(BASE + path, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${read()?.accessToken}`, ...(init.headers as object) } });
  let r = await go();
  if (r.status === 401 && (await refresh())) r = await go();
  if (r.status === 401) { location.href = '/login'; throw new Error('Unauthorized'); }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? r.statusText);
  return (r.status === 204 ? undefined : await r.json()) as T;
}

export async function authenticate(mode: 'login' | 'register', body: { email: string; password: string; name?: string }) {
  const r = await fetch(`${BASE}/api/auth/${mode}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? 'Failed');
  localStorage.setItem('tok', JSON.stringify(j));
}
