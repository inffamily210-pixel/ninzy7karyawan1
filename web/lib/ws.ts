'use client';
import { useEffect, useRef } from 'react';
import { api, BASE } from './api';

export function useEvents(onEvent: (e: any) => void) {
  const cb = useRef(onEvent);
  cb.current = onEvent;
  useEffect(() => {
    let ws: WebSocket; let stop = false; let timer: ReturnType<typeof setTimeout>;
    const connect = () => {
      ws = new WebSocket(BASE.replace(/^http/, 'ws') + '/ws');
      ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token: JSON.parse(localStorage.getItem('tok') || '{}').accessToken }));
      ws.onmessage = m => cb.current(JSON.parse(m.data));
      ws.onclose = () => { if (!stop) timer = setTimeout(async () => { try { await api('/api/auth/me'); } catch {} connect(); }, 3000); }; // /me refreshes an expired token
    };
    connect();
    return () => { stop = true; clearTimeout(timer); ws?.close(); };
  }, []);
}
