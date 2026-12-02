'use client';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useEvents } from '@/lib/ws';

type Idea = { id: string; title: string; concept: string; score: number; selected: boolean };
type Report = { body: { verified: boolean; audience_insights: string; gaps: string[]; trends: { topic: string; summary: string; source_url?: string }[] }; sources: { title: string; url: string }[] };
type Script = { id: string; version: number; hook: string; cta: string; ending: string; est_duration_sec: number; scene_breakdown: { index: number; description: string; narration_text: string; est_duration_sec: number }[] };

export default function Content() {
  const { id } = useParams<{ id: string }>();
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [script, setScript] = useState<Script | null>(null);
  const [notes, setNotes] = useState('');
  const [msg, setMsg] = useState('');
  const load = useCallback(async () => {
    try {
      setIdeas(await api<Idea[]>(`/api/ideas?project_id=${id}`));
      setReport((await api<Report[]>(`/api/research?project_id=${id}`))[0] ?? null);
      setScript((await api<Script[]>(`/api/scripts?project_id=${id}`))[0] ?? null);
    } catch (e: any) { setMsg(e.message); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEvents(e => { if (e.projectId === id) load(); });
  const post = async (path: string, body?: object) => { setMsg(''); try { await api(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined }); setMsg('Revision started'); } catch (e: any) { setMsg(e.message); } };
  const current = ideas.filter((_, i, a) => i < 10 && a[0] && true);

  return (
    <div className="max-w-3xl space-y-8">
      {msg && <p className="text-sm text-amber-300">{msg}</p>}
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Research</h2>
        {!report && <p className="text-sm text-zinc-500">No research yet.</p>}
        {report && !report.body.verified && <p className="rounded-lg border border-amber-500/40 p-2 text-sm text-amber-300">Trend data is unverified: no web search was performed.</p>}
        {report && <p className="text-sm text-zinc-300">{report.body.audience_insights}</p>}
        {current.map(i => (
          <div key={i.id} className={`rounded-xl border p-3 ${i.selected ? 'border-violet-500' : 'border-line'} bg-panel`}>
            <div className="flex items-center justify-between"><span className="font-medium">{i.title}</span><span className="text-xs text-zinc-400">score {i.score}</span></div>
            <p className="mt-1 text-sm text-zinc-400">{i.concept}</p>
            {!i.selected && <button onClick={() => post(`/api/ideas/${i.id}/select`)} className="mt-2 text-xs underline">Use this idea (re-writes script)</button>}
          </div>
        ))}
        {report && report.sources.length > 0 && <div className="text-xs text-zinc-500">Sources: {report.sources.map(s => <a key={s.url} href={s.url} target="_blank" rel="noreferrer" className="mr-2 underline">{s.title}</a>)}</div>}
        {report?.body.gaps.map((g, i) => <p key={i} className="text-xs text-amber-300">Gap: {g}</p>)}
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Script {script && <span className="text-sm text-zinc-500">v{script.version} · ~{script.est_duration_sec}s (estimated)</span>}</h2>
        {!script && <p className="text-sm text-zinc-500">No script yet.</p>}
        {script && <>
          <p className="text-violet-300">Hook: {script.hook}</p>
          {script.scene_breakdown.map(s => (
            <div key={s.index} className="rounded-xl border border-line bg-panel p-3 text-sm">
              <div className="flex justify-between text-xs text-zinc-500"><span>Scene {s.index}</span><span>~{s.est_duration_sec}s</span></div>
              <p className="text-zinc-400">{s.description}</p><p className="mt-1">{s.narration_text}</p>
            </div>
          ))}
          <p className="text-sm text-zinc-300">Ending: {script.ending}</p><p className="text-sm text-zinc-300">CTA: {script.cta}</p>
          <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={3} placeholder="Revision notes for the script (e.g. make the hook punchier)" className="w-full rounded-lg border border-line bg-panel p-3 text-sm outline-none focus:border-violet-500" />
          <button onClick={() => post(`/api/projects/${id}/revision`, { target: 'script', notes })} className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium">Request script revision</button>
        </>}
      </section>
    </div>
  );
}
