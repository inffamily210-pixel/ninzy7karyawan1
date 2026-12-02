'use client';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useEvents } from '@/lib/ws';

type Render = { id: string; version: number; status: string; url: string | null; thumbnail_url: string | null; width: number; height: number; fps: number; duration_ms: number };
type Audio = { id: string; idx: number; provider: string; duration_ms: number; url: string };

export default function VideoPage() {
  const { id } = useParams<{ id: string }>();
  const [renders, setRenders] = useState<Render[]>([]);
  const [audio, setAudio] = useState<Audio[]>([]);
  const [msg, setMsg] = useState('');
  const load = useCallback(async () => {
    try { setRenders(await api<Render[]>(`/api/video/renders?project_id=${id}`)); setAudio(await api<Audio[]>(`/api/assets/audio?project_id=${id}`)); }
    catch (e: any) { setMsg(e.message); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEvents(e => { if (e.projectId === id) load(); });
  const rerender = async () => { setMsg(''); try { await api('/api/video/render', { method: 'POST', body: JSON.stringify({ project_id: id }) }); setMsg('Re-render started'); } catch (e: any) { setMsg(e.message); } };
  const r = renders[0];
  return (
    <div className="max-w-2xl space-y-6">
      <h1 className="text-xl font-semibold">Video preview</h1>
      {msg && <p className="text-sm text-amber-300">{msg}</p>}
      {!r && <p className="text-sm text-zinc-500">No render yet.</p>}
      {r?.url && <>
        <video src={r.url} poster={r.thumbnail_url ?? undefined} controls className="mx-auto max-h-[70vh] rounded-xl border border-line" />
        <p className="text-center text-sm text-zinc-400">v{r.version} · {r.width}×{r.height} · {r.fps}fps · {(r.duration_ms / 1000).toFixed(1)}s · Remotion master (no final FFmpeg pass yet)</p>
        <button onClick={rerender} className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium">Re-render</button>
      </>}
      {audio.length > 0 && <section><h2 className="mb-2 font-medium">Voiceovers</h2>
        {audio.map(a => <div key={a.id} className="mb-2 flex items-center gap-3 text-sm"><span className="w-20 text-zinc-400">Scene {a.idx}</span><audio controls src={a.url} className="h-8 flex-1" /><span className="text-xs text-zinc-500">{(a.duration_ms / 1000).toFixed(1)}s</span></div>)}</section>}
    </div>
  );
}
