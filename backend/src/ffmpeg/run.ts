import { spawn } from 'child_process';

export function run(bin: string, args: string[], timeoutMs = 30 * 60_000): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const keep = (s: string, c: Buffer) => (s + c.toString()).slice(-200_000); // tail only: loudnorm prints its JSON last
    p.stdout.on('data', (c: Buffer) => { out = keep(out, c); });
    p.stderr.on('data', (c: Buffer) => { err = keep(err, c); });
    const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error(`${bin} timed out after ${timeoutMs / 1000}s`)); }, timeoutMs);
    p.on('error', (e: NodeJS.ErrnoException) => { clearTimeout(timer); reject(Object.assign(new Error(`Could not start ${bin}: ${e.message}`), { notFound: e.code === 'ENOENT' })); });
    p.on('close', (code: number | null) => {
      clearTimeout(timer);
      code === 0 ? resolve({ stdout: out, stderr: err }) : reject(new Error(`${bin} exited with ${code}: ${err.slice(-800)}`));
    });
  });
}
