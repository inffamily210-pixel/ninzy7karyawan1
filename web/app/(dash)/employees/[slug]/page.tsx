'use client';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';

type Detail = { id: string; name: string; avatar_url: string | null; department: string; job_description: string; personality: string; model: string; status: string;
  active_prompt: { version: number; system_prompt: string } | null;
  metrics_live: { completed: number; failed: number; open: number; avg_seconds: number };
  recent_tasks: { id: string; kind: string; status: string; updated_at: string }[] };
type Prompt = { version: number; is_active: boolean; created_at: string };

export default function EmployeeDetail() {
  const { slug } = useParams<{ slug: string }>();
  const [d, setD] = useState<Detail | null>(null);
  const [prompts, setPrompts] = useState<Prompt[]>([]);
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');
  const load = useCallback(async () => {
    try {
      const x = await api<Detail>(`/api/employees/${slug}`);
      setD(x); setText(x.active_prompt?.system_prompt ?? '');
      setPrompts(await api<Prompt[]>(`/api/employees/${slug}/prompts`));
    } catch (e: any) { setMsg(e.message); }
  }, [slug]);
  useEffect(() => { load(); }, [load]);

  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); setMsg(ok); await load(); } catch (e: any) { setMsg(e.message); } };
  if (!d) return <p className="text-zinc-400">{msg || 'Loading…'}</p>;
  const m = d.metrics_live;
  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex items-center gap-4">
        {d.avatar_url && <img src={d.avatar_url} alt="" className="h-16 w-16 rounded-full bg-panel" />}
        <div><h1 className="text-2xl font-semibold">{d.name}</h1><p className="text-violet-300">{d.department} · {d.model}</p></div>
      </div>
      <p className="text-zinc-300">{d.job_description}</p>
      <p className="text-sm text-zinc-500">Personality: {d.personality}</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[['Completed', m.completed], ['Failed', m.failed], ['Open', m.open], ['Avg sec', Math.round(m.avg_seconds)]].map(([k, v]) => (
          <div key={k as string} className="rounded-xl border border-line bg-panel p-3"><div className="text-xs text-zinc-500">{k}</div><div className="text-xl">{v}</div></div>
        ))}
      </div>
      <section className="space-y-2">
        <h2 className="font-medium">System prompt (active v{d.active_prompt?.version})</h2>
        <textarea value={text} onChange={e => setText(e.target.value)} rows={8} className="w-full rounded-lg border border-line bg-panel p-3 text-sm outline-none focus:border-violet-500" />
        <button onClick={() => run(() => api(`/api/employees/${slug}/prompts`, { method: 'POST', body: JSON.stringify({ system_prompt: text }) }), 'Saved as new version')}
          className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium hover:bg-violet-500">Save as new version</button>
        {msg && <span className="ml-3 text-sm text-zinc-400">{msg}</span>}
      </section>
      <section>
        <h2 className="mb-2 font-medium">Versions</h2>
        {prompts.map(p => (
          <div key={p.version} className="flex items-center justify-between border-b border-line py-2 text-sm">
            <span>v{p.version} · {new Date(p.created_at).toLocaleString()}</span>
            {p.is_active ? <span className="text-violet-400">active</span> :
              <button className="text-zinc-300 underline" onClick={() => run(() => api(`/api/employees/${slug}/prompts/${p.version}/activate`, { method: 'POST' }), `v${p.version} activated`)}>Activate</button>}
          </div>
        ))}
      </section>
      <section>
        <h2 className="mb-2 font-medium">Recent tasks</h2>
        {d.recent_tasks.length === 0 && <p className="text-sm text-zinc-500">None yet.</p>}
        {d.recent_tasks.map(t => <div key={t.id} className="flex justify-between border-b border-line py-2 text-sm"><span>{t.kind}</span><span className="text-zinc-400">{t.status}</span></div>)}
      </section>
    </div>
  );
}
