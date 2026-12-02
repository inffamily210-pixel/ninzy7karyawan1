'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useEvents } from '@/lib/ws';

type Task = { id: string; kind: string; status: string; attempts: number; error: string | null; employee_name: string };
type Detail = { project: { id: string; topic: string; status: string; revision_round: number }; tasks: Task[] };
const color: Record<string, string> = { PENDING: 'text-zinc-400', ASSIGNED: 'text-sky-300', RUNNING: 'text-violet-300', WAITING: 'text-amber-300',
  COMPLETED: 'text-emerald-400', FAILED: 'text-red-400', REVISION_REQUIRED: 'text-amber-300', CANCELLED: 'text-zinc-500' };

export default function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => { api<Detail>(`/api/projects/${id}`).then(setD).catch(e => setErr(e.message)); }, [id]);
  useEffect(load, [load]);
  useEvents(e => { if (e.projectId === id) load(); });
  const act = async (path: string) => { setErr(''); try { await api(path, { method: 'POST' }); load(); } catch (x: any) { setErr(x.message); } };
  if (!d) return <p className="text-zinc-400">{err || 'Loading…'}</p>;
  const s = d.project.status;
  return (
    <div className="max-w-2xl space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div><h1 className="text-xl font-semibold">{d.project.topic}</h1><p className="text-sm text-violet-300">{s}</p><Link href={`/projects/${id}/content`} className="mr-3 text-sm underline">Research &amp; script</Link><Link href={`/projects/${id}/storyboard`} className="mr-3 text-sm underline">Storyboard &amp; assets</Link><Link href={`/projects/${id}/video`} className="text-sm underline">Video</Link></div>
        <div className="flex gap-2">
          {s === 'DRAFT' && <button onClick={() => act(`/api/projects/${id}/start`)} className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium">Start production</button>}
          {['RUNNING', 'BLOCKED'].includes(s) && <button onClick={() => act(`/api/projects/${id}/cancel`)} className="rounded-lg border border-line px-4 py-2 text-sm">Cancel</button>}
        </div>
      </div>
      {err && <p className="text-sm text-red-400">{err}</p>}
      {d.tasks.map(t => (
        <div key={t.id} className="rounded-xl border border-line bg-panel p-3">
          <div className="flex items-center justify-between">
            <div><span className="font-medium capitalize">{t.kind}</span> <span className="text-xs text-zinc-500">· {t.employee_name}</span></div>
            <span className={`text-sm ${color[t.status]}`}>{t.status}</span>
          </div>
          {t.error && <p className="mt-1 text-xs text-red-300">{t.error}</p>}
          {t.status === 'FAILED' && <button onClick={() => act(`/api/employees/tasks/${t.id}/retry`)} className="mt-2 text-xs underline">Retry</button>}
        </div>
      ))}
      {d.tasks.length === 0 && <p className="text-sm text-zinc-500">Not started yet.</p>}
    </div>
  );
}
