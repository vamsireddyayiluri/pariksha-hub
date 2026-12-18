#!/usr/bin/env node
/**
 * PostToolUse hook for Edit/Write on *.ts/*.tsx.
 * Runs Prettier on just the written file. Never runs a full build.
 * Degrades silently (exit 0) when the scaffold/tooling isn't present yet.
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

async function main() {
  const raw = await readStdin();
  let input = {};
  try { input = raw ? JSON.parse(raw) : {}; } catch { input = {}; }

  const toolInput = input.tool_input || {};
  const filePath = toolInput.file_path || toolInput.path || '';

  if (!/\.(ts|tsx)$/.test(filePath)) process.exit(0);
  if (!fs.existsSync(filePath)) process.exit(0);

  const cwd = input.cwd || process.cwd();
  const hasNodeModules = fs.existsSync(path.join(cwd, 'node_modules'));
  if (!hasNodeModules) {
    // Project not scaffolded yet — nothing to run Prettier with.
    process.exit(0);
  }

  const result = spawnSync('npx', ['--no-install', 'prettier', '--write', filePath], {
    cwd,
    shell: process.platform === 'win32',
    encoding: 'utf8',
    timeout: 30_000,
  });

  if (result.error || result.status !== 0) {
    // Prettier missing or failed — degrade gracefully, don't block the agent.
    process.stdout.write(`prettier skipped/failed for ${filePath}: ${result.stderr || result.error}\n`);
  }
  process.exit(0);
}

main();
