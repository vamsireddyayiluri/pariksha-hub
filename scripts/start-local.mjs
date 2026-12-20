import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';

if (!existsSync(resolve(root, '.env'))) {
  console.error('Missing .env. Run: Copy-Item .env.example .env');
  process.exit(1);
}

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', shell: false });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

run('docker', ['compose', 'up', '-d', 'postgres', 'postgres-dev', 'redis', 'rabbitmq', 'minio', 'minio-init']);
run('docker', ['compose', 'run', '--rm', 'tools', 'npm', 'run', 'db:migrate']);

const app = spawn(npmCommand, ['run', 'dev'], {
  cwd: root,
  env: process.env,
  stdio: 'inherit',
  shell: false,
});

const stop = (signal) => app.kill(signal);
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
app.on('exit', (code) => {
  process.exitCode = code ?? 1;
});
