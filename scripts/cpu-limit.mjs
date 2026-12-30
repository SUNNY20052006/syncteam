import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

// Keep the job handle alive until the target exits. Browsers, MongoDB and the
// load generator remain outside this job, like clients and Atlas on Render.
export async function limitCpu(child, cores) {
  if (process.platform !== 'win32') throw new Error('This limiter requires Windows Job Objects');
  const helper = spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      resolve('scripts/cpu-limit.ps1'),
      '-TargetProcessId',
      String(child.pid),
      '-Cores',
      String(cores),
    ],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let stdout = '',
    stderr = '',
    initial;
  const applied = await new Promise((done, fail) => {
    const timer = setTimeout(() => {
      helper.kill();
      fail(new Error('CPU limiter timed out'));
    }, 30000);
    helper.stderr.on('data', (b) => {
      stderr += b;
    });
    helper.stdout.on('data', (b) => {
      stdout += b;
      const lines = stdout.split(/\r?\n/);
      stdout = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('{')) continue;
        const update = JSON.parse(line);
        if (update.type === 'cpu-limit') {
          initial = update;
          clearTimeout(timer);
          done(initial);
        }
        if (update.type === 'job-memory' && initial)
          initial.peakJobMemoryBytes = update.peakJobMemoryBytes;
      }
    });
    helper.once('error', (e) => {
      clearTimeout(timer);
      fail(e);
    });
    helper.once('exit', (code) => {
      clearTimeout(timer);
      if (!initial) fail(new Error(`CPU limiter failed (${code}): ${stderr}`));
    });
  });
  return { helper, applied };
}
