'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { authenticate } from '@/lib/api';

export default function Login() {
  const router = useRouter();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [f, setF] = useState({ email: '', password: '', name: '' });
  const [err, setErr] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    try { await authenticate(mode, f); router.replace('/employees'); } catch (x: any) { setErr(x.message); }
  };
  const inp = 'w-full rounded-lg border border-line bg-ink px-3 py-2 outline-none focus:border-violet-500';
  return (
    <main className="min-h-screen grid place-items-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-3 rounded-2xl border border-line bg-panel p-6">
        <h1 className="text-xl font-semibold">AI Digital Employee Studio</h1>
        {mode === 'register' && <input className={inp} placeholder="Name" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} />}
        <input className={inp} type="email" placeholder="Email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} />
        <input className={inp} type="password" placeholder="Password (min 12 chars)" value={f.password} onChange={e => setF({ ...f, password: e.target.value })} />
        {err && <p className="text-sm text-red-400">{err}</p>}
        <button className="w-full rounded-lg bg-violet-600 py-2 font-medium hover:bg-violet-500">{mode === 'login' ? 'Sign in' : 'Create account'}</button>
        <button type="button" className="w-full text-sm text-zinc-400" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>
          {mode === 'login' ? 'No account? Register' : 'Have an account? Sign in'}
        </button>
      </form>
    </main>
  );
}
