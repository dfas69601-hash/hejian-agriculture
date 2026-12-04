import { spawn } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
const port = 18791;
const child = spawn(process.execPath, ['src/server.mjs'], {
  cwd: process.cwd(),
  env: { ...process.env, AGRI_DATA_DIR: process.env.AGRI_DATA_DIR, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'test' },
  stdio: 'ignore',
});
try {
  let ok = false;
  for (let i = 0; i < 40; i++) {
    await pause(150);
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (r.ok) { console.log('HEALTH OK:', await r.text()); ok = true; break; }
    } catch {}
  }
  if (!ok) { console.error('HEALTH FAIL'); process.exitCode = 1; }
} finally {
  child.kill();
  await pause(300);
}