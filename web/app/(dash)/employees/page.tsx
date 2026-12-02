'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

type Emp = { id: string; slug: string; name: string; avatar_url: string | null; department: string; job_description: string;
  model: string; status: string; prompt_version: number | null; open_tasks: number };

export default function Employees() {
  const [list, setList] = useState<Emp[]>([]);
  const [err, setErr] = useState('');
  useEffect(() => { api<Emp[]>('/api/employees').then(setList).catch(e => setErr(e.message)); }, []);
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold">AI Employees</h1>
      {err && <p className="text-red-400">{err}</p>}
      {!err && list.length === 0 && <p className="text-zinc-400">No employees yet. Run <code>npm run seed</code> in backend.</p>}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {list.map(e => (
          <Link key={e.id} href={`/employees/${e.slug}`} className="rounded-2xl border border-line bg-panel p-4 hover:border-violet-500">
            <div className="flex items-center gap-3">
              {e.avatar_url && <img src={e.avatar_url} alt="" className="h-12 w-12 rounded-full bg-ink" />}
              <div><div className="font-medium">{e.name}</div><div className="text-sm text-violet-300">{e.department}</div></div>
              <span className="ml-auto rounded-full bg-ink px-2 py-0.5 text-xs text-zinc-400">{e.status}</span>
            </div>
            <p className="mt-3 line-clamp-2 text-sm text-zinc-400">{e.job_description}</p>
            <div className="mt-3 flex justify-between text-xs text-zinc-500"><span>{e.model}</span><span>{e.open_tasks} open · prompt v{e.prompt_version}</span></div>
          </Link>
        ))}
      </div>
    </>
  );
}
