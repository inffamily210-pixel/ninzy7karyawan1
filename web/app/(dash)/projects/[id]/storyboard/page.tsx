'use client';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useEvents } from '@/lib/ws';

type Scene = { id: string; idx: number; description: string; visual_prompt: string; camera: string; camera_move: string; transition: string; planned_duration_ms: number };
type SB = { id: string; version: number; style_guide: { visual_style: string; color_palette: string[]; mood: string }; scenes: Scene[] };
type Asset = { id: string; scene_id: string | null; kind: string; name: string | null; is_reference: boolean; version: number; url: string; provider: string };

export default function Storyboard() {
  const { id } = useParams<{ id: string }>();
  const [sb, setSb] = useState<SB | null>(null);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [notes, setNotes] = useState('');
  const [msg, setMsg] = useState('');
  const load = useCallback(async () => {
    try {
      setSb((await api<SB[]>(`/api/storyboards?project_id=${id}`))[0] ?? null);
      setAssets(await api<Asset[]>(`/api/assets?project_id=${id}`));
    } catch (e: any) { setMsg(e.message); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEvents(e => { if (e.projectId === id) load(); });
  const post = async (path: string, body?: object) => { setMsg(''); try { await api(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined }); setMsg('Regeneration started'); } catch (e: any) { setMsg(e.message); } };
  const refs = assets.filter(a => a.is_reference);
  const Media = ({ a }: { a: Asset }) => a.kind === 'scene_clip' ? <video src={a.url} controls className="w-full rounded-lg" /> : <img src={a.url} alt={a.name ?? a.kind} className="w-full rounded-lg" />;

  return (
    <div className="max-w-3xl space-y-6">
      {msg && <p className="text-sm text-amber-300">{msg}</p>}
      <h1 className="text-xl font-semibold">Storyboard {sb && <span className="text-sm text-zinc-500">v{sb.version}</span>}</h1>
      {!sb && <p className="text-sm text-zinc-500">No storyboard yet.</p>}
      {sb && <div className="flex items-center gap-2 text-sm text-zinc-400">{sb.style_guide.color_palette.map(c => <span key={c} title={c} className="h-5 w-5 rounded-full border border-line" style={{ background: c }} />)}<span>{sb.style_guide.visual_style} · {sb.style_guide.mood}</span></div>}
      {refs.length > 0 && <section><h2 className="mb-2 font-medium">Visual references</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{refs.map(a => (
          <div key={a.id} className="text-xs"><Media a={a} /><div className="mt-1 flex justify-between"><span>{a.name} v{a.version}</span><button className="underline" onClick={() => confirm('Reject this reference and every scene built on it?') && post(`/api/assets/${a.id}/reject`)}>Reject</button></div></div>))}</div></section>}
      {sb?.scenes.map(s => {
        const m = assets.filter(a => a.scene_id === s.id);
        return (
          <div key={s.id} className="grid gap-3 rounded-xl border border-line bg-panel p-3 sm:grid-cols-[140px_1fr]">
            <div className="space-y-2">{m.map(a => <div key={a.id}><Media a={a} /><button className="mt-1 text-xs underline" onClick={() => confirm('Reject and regenerate?') && post(`/api/assets/${a.id}/reject`)}>Reject</button></div>)}{m.length === 0 && <div className="grid aspect-[9/16] place-items-center rounded-lg bg-ink text-xs text-zinc-600">pending</div>}</div>
            <div className="text-sm"><div className="flex justify-between text-xs text-zinc-500"><span>Scene {s.idx} · {s.camera_move} · → {s.transition}</span><span>~{(s.planned_duration_ms / 1000).toFixed(1)}s</span></div>
              <p className="mt-1">{s.visual_prompt}</p><p className="mt-1 text-zinc-500">{s.camera}</p></div>
          </div>);
      })}
      {sb && <>
        <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={3} placeholder="Revision notes for the storyboard (e.g. warmer lighting, fewer characters)" className="w-full rounded-lg border border-line bg-panel p-3 text-sm outline-none focus:border-violet-500" />
        <button onClick={() => post(`/api/projects/${id}/revision`, { target: 'storyboard', notes })} className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium">Request storyboard revision</button></>}
    </div>
  );
}
