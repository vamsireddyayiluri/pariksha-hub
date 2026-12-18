#!/usr/bin/env node
/**
 * Stop hook: if TypeScript files changed this session and a tsconfig
 * exists, run a typecheck and report failures. Skips silently before the
 * scaffold exists (no tsconfig, no git repo, no changed .ts files).
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => { data += chunk; });
    process.stdin.on('end', () => resolve(data));
    if (process.stdin.isTTY) resolve('');
  });
}

function changedTsFiles(cwd) {
  const result = spawnSync('git', ['status', '--porcelain'], {
    cwd,
    shell: process.platform === 'win32',
    encoding: 'utf8',
  });
  if (result.error || result.status !== 0) return null; // not a git repo / git unavailable
  return result.stdout
    .split('\n')
    .map((line) => line.slice(3).trim())
    .filter((file) => /\.(ts|tsx)$/.test(file));
}

async function main() {
  const raw = await readStdin();
  let input = {};
  try { input = raw ? JSON.parse(raw) : {}; } catch { input = {}; }

  // Avoid an infinite Stop-hook loop: if this hook already blocked once in
  // this turn, don't block again.
  if (input.stop_hook_active) process.exit(0);

  const cwd = input.cwd || process.cwd();
  const tsconfigPath = path.join(cwd, 'tsconfig.json');
  if (!fs.existsSync(tsconfigPath)) process.exit(0); // scaffold doesn't exist yet

  const changed = changedTsFiles(cwd);
  if (changed === null || changed.length === 0) process.exit(0); // no git, or no TS changes

  const hasNodeModules = fs.existsSync(path.join(cwd, 'node_modules'));
  if (!hasNodeModules) process.exit(0); // tooling not installed yet

  const result = spawnSync('npx', ['--no-install', 'tsc', '--noEmit'], {
    cwd,
    shell: process.platform === 'win32',
    encoding: 'utf8',
    timeout: 120_000,
  });

  if (result.error) {
    // tsc not available — degrade gracefully.
    process.exit(0);
  }

  if (result.status !== 0) {
    process.stderr.write(
      `Typecheck failed for changed files (${changed.join(', ')}):\n${result.stdout}\n${result.stderr}\n`
    );
    process.exit(2); // blocks Stop, feeds this back to the agent to fix
  }

  process.exit(0);
}

main();
