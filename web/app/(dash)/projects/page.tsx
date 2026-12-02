'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useEvents } from '@/lib/ws';

type P = { id: string; topic: string; status: string; platform: string; aspect_ratio: string; duration_sec: number };

export default function Projects() {
  const [list, setList] = useState<P[]>([]);
  const [f, setF] = useState({ topic: '', language: 'en', duration_sec: '30', aspect_ratio: '9:16', platform: 'tiktok' });
  const [err, setErr] = useState('');
  const load = useCallback(() => { api<P[]>('/api/projects').then(setList).catch(e => setErr(e.message)); }, []);
  useEffect(load, [load]);
  useEvents(e => { if (e.type === 'project.updated') load(); });
  const create = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    try { await api('/api/projects', { method: 'POST', body: JSON.stringify({ ...f, duration_sec: Number(f.duration_sec) }) }); setF({ ...f, topic: '' }); load(); }
    catch (x: any) { setErr(x.message); }
  };
  const inp = 'rounded-lg border border-line bg-ink px-3 py-2 text-sm outline-none focus:border-violet-500';
  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold">Projects</h1>
      <form onSubmit={create} className="grid gap-2 rounded-2xl border border-line bg-panel p-4 sm:grid-cols-2">
        <input className={`${inp} sm:col-span-2`} placeholder="Video topic" value={f.topic} onChange={e => setF({ ...f, topic: e.target.value })} />
        <select className={inp} value={f.language} onChange={e => setF({ ...f, language: e.target.value })}><option value="en">English</option><option value="id">Indonesian</option></select>
        <select className={inp} value={f.platform} onChange={e => setF({ ...f, platform: e.target.value })}><option value="tiktok">TikTok</option><option value="youtube">YouTube</option><option value="other">Other</option></select>
        <select className={inp} value={f.aspect_ratio} onChange={e => setF({ ...f, aspect_ratio: e.target.value })}><option>9:16</option><option>16:9</option><option>1:1</option></select>
        <input className={inp} type="number" min={5} max={600} value={f.duration_sec} onChange={e => setF({ ...f, duration_sec: e.target.value })} />
        <button className="rounded-lg bg-violet-600 py-2 text-sm font-medium hover:bg-violet-500 sm:col-span-2">Create project</button>
        {err && <p className="text-sm text-red-400 sm:col-span-2">{err}</p>}
      </form>
      {list.map(p => (
        <Link key={p.id} href={`/projects/${p.id}`} className="flex items-center justify-between rounded-xl border border-line bg-panel p-4 hover:border-violet-500">
          <div><div className="font-medium">{p.topic}</div><div className="text-xs text-zinc-500">{p.platform} · {p.aspect_ratio} · {p.duration_sec}s</div></div>
          <span className="text-xs text-violet-300">{p.status}</span>
        </Link>
      ))}
    </div>
  );
}
