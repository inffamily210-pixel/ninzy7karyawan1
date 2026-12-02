'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { logout } from '@/lib/api';

export default function Dash({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [ok, setOk] = useState(false);
  useEffect(() => { localStorage.getItem('tok') ? setOk(true) : router.replace('/login'); }, [router]);
  if (!ok) return null;
  return (
    <div className="min-h-screen md:flex">
      <nav className="flex items-center gap-4 border-b border-line bg-panel px-4 py-3 md:w-56 md:flex-col md:items-start md:border-b-0 md:border-r">
        <span className="font-semibold text-violet-400">Studio</span>
        <Link href="/projects" className="text-sm hover:text-violet-300">Projects</Link>
        <Link href="/employees" className="text-sm hover:text-violet-300">AI Employees</Link>
        <button onClick={logout} className="ml-auto text-sm text-zinc-400 md:ml-0 md:mt-auto">Sign out</button>
      </nav>
      <main className="flex-1 p-4 md:p-8">{children}</main>
    </div>
  );
}
