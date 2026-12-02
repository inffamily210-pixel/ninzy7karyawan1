'use client';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useEvents } from '@/lib/ws';

type Loud = { lufs: number | null; true_peak_dbtp: number | null };
type Render = {
  id: string; version: number; status: string; url: string | null; thumbnail_url: string | null; srt_url: string | null; width: number; height: number; fps: number; duration_ms: number;
  meta: { warnings?: string[]; platform_issues?: string[]; video_mode?: string; audio?: { before: Loud; after: Loud; target_lufs: number }; music?: { license: string } | null } | null;
};
type Audio = { id: string; idx: number; provider: string; duration_ms: number; url: string };
type Music = { id: string; duration_ms: number; license: string } | null;

export default function VideoPage() {
  const { id } = useParams<{ id: string }>();
  const [renders, setRenders] = useState<Render[]>([]);
  const [audio, setAudio] = useState<Audio[]>([]);
  const [music, setMusic] = useState<Music>(null);
  const [license, setLicense] = useState('');
  const [msg, setMsg] = useState('');
  const load = useCallback(async () => {
    try {
      setRenders(await api<Render[]>(`/api/video/renders?project_id=${id}`));
      setAudio(await api<Audio[]>(`/api/assets/audio?project_id=${id}`));
      setMusic(await api<Music>(`/api/video/music?project_id=${id}`));
    } catch (e: any) { setMsg(e.message); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEvents(e => { if (e.projectId === id) load(); });

  const rerender = async () => { setMsg(''); try { await api('/api/video/render', { method: 'POST', body: JSON.stringify({ project_id: id }) }); setMsg('Re-render started'); } catch (e: any) { setMsg(e.message); } };
  const upload = async (f: File | undefined) => {
    if (!f) return;
    if (license.trim().length < 3) { setMsg('Declare the music licence first (who owns it / which licence).'); return; }
    try { await api(`/api/video/music?project_id=${id}&license=${encodeURIComponent(license.trim())}`, { method: 'PUT', headers: { 'Content-Type': f.type || 'audio/mpeg' }, body: f }); setMsg('Music saved. Press Re-render to mix it in.'); load(); }
    catch (e: any) { setMsg(e.message); }
  };
  const r = renders[0];
  const issues = [...(r?.meta?.warnings ?? []), ...(r?.meta?.platform_issues ?? [])];
  return (
    <div className="max-w-2xl space-y-6">
      <h1 className="text-xl font-semibold">Video preview</h1>
      {msg && <p className="text-sm text-amber-300">{msg}</p>}
      {!r && <p className="text-sm text-zinc-500">No render yet.</p>}
      {r?.url && <>
        <video src={r.url} poster={r.thumbnail_url ?? undefined} controls className="mx-auto max-h-[70vh] rounded-xl border border-line" />
        <p className="text-center text-sm text-zinc-400">v{r.version} · {r.width}×{r.height} · {r.fps}fps · {(r.duration_ms / 1000).toFixed(1)}s</p>
        {r.meta?.audio && <p className="text-center text-xs text-zinc-500">Loudness {r.meta.audio.before.lufs} → {r.meta.audio.after.lufs} LUFS (target {r.meta.audio.target_lufs}) · peak {r.meta.audio.after.true_peak_dbtp} dBTP · video {r.meta.video_mode === 'copy' ? 'copied, not re-encoded' : 're-encoded'}</p>}
        {issues.map((w, i) => <p key={i} className="text-xs text-amber-300">⚠ {w}</p>)}
        <div className="flex items-center gap-4"><button onClick={rerender} className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium">Re-render</button>
          {r.srt_url && <a href={r.srt_url} className="text-sm underline">Download subtitles (.srt)</a>}</div>
      </>}

      <section className="space-y-2 rounded-xl border border-line bg-panel p-4">
        <h2 className="font-medium">Background music (optional)</h2>
        <p className="text-xs text-zinc-500">Upload a track you have the rights to. It is looped, faded and ducked under the voice. Nothing is generated or downloaded for you.</p>
        {music ? <div className="flex items-center justify-between text-sm"><span>{(music.duration_ms / 1000).toFixed(0)}s · {music.license}</span>
          <button className="underline" onClick={async () => { await api(`/api/video/music?project_id=${id}`, { method: 'DELETE' }); load(); }}>Remove</button></div> : <>
          <input value={license} onChange={e => setLicense(e.target.value)} placeholder="Licence / rights (e.g. 'own composition', 'CC0', 'licensed from X')" className="w-full rounded-lg border border-line bg-ink px-3 py-2 text-sm outline-none focus:border-violet-500" />
          <input type="file" accept="audio/mpeg,audio/wav,audio/ogg" onChange={e => upload(e.target.files?.[0])} className="text-sm" /></>}
      </section>

      {audio.length > 0 && <section><h2 className="mb-2 font-medium">Voiceovers</h2>
        {audio.map(a => <div key={a.id} className="mb-2 flex items-center gap-3 text-sm"><span className="w-20 text-zinc-400">Scene {a.idx}</span><audio controls src={a.url} className="h-8 flex-1" /><span className="text-xs text-zinc-500">{(a.duration_ms / 1000).toFixed(1)}s</span></div>)}</section>}
    </div>
  );
}
