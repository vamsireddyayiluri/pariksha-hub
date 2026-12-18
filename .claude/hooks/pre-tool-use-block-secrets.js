#!/usr/bin/env node
/**
 * PreToolUse hook for Edit/Write/MultiEdit.
 * Blocks writes to .env files (except .env.example) and writes containing
 * obvious secret patterns. Exit 0 = allow, exit 2 = block (stderr is shown
 * to the agent as the reason).
 */
const path = require('node:path');

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => { data += chunk; });
    process.stdin.on('end', () => resolve(data));
    // If there's no stdin (e.g. manual test without piped input), resolve quickly.
    if (process.stdin.isTTY) resolve('');
  });
}

function isBlockedEnvFile(filePath) {
  if (!filePath) return false;
  const base = path.basename(filePath);
  if (base === '.env.example') return false;
  return base === '.env' || /^\.env\./.test(base);
}

// Patterns for obvious secrets. Deliberately conservative to avoid blocking
// normal code; placeholders like "changeme" / "xxx" / "REPLACE_ME" are allowed.
const SECRET_PATTERNS = [
  { name: 'AWS access key', re: /AKIA[0-9A-Z]{16}/ },
  { name: 'GitHub token', re: /gh[pousr]_[A-Za-z0-9]{20,}/ },
  { name: 'Slack token', re: /xox[baprs]-[A-Za-z0-9-]{10,}/ },
  { name: 'PEM private key', re: /-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----/ },
  {
    name: 'hard-coded credential assignment',
    re: /\b(API[_-]?KEY|SECRET|PASSWORD|ACCESS[_-]?TOKEN|PRIVATE[_-]?KEY)\s*[:=]\s*['"][^'"\s]{8,}['"]/i,
    placeholderRe: /changeme|replace_?me|xxxx|example|your[-_]?(key|secret|token)|dummy|placeholder|<.*>/i,
  },
];

function findSecret(content) {
  if (!content) return null;
  for (const pattern of SECRET_PATTERNS) {
    const match = content.match(pattern.re);
    if (match && !(pattern.placeholderRe && pattern.placeholderRe.test(match[0]))) {
      return pattern.name;
    }
  }
  return null;
}

function extractContent(toolInput) {
  if (!toolInput) return '';
  const parts = [toolInput.content, toolInput.new_string];
  if (Array.isArray(toolInput.edits)) {
    for (const edit of toolInput.edits) parts.push(edit.new_string);
  }
  return parts.filter(Boolean).join('\n');
}

async function main() {
  const raw = await readStdin();
  let input = {};
  try { input = raw ? JSON.parse(raw) : {}; } catch { input = {}; }

  const toolInput = input.tool_input || {};
  const filePath = toolInput.file_path || toolInput.path || '';

  if (isBlockedEnvFile(filePath)) {
    process.stderr.write(
      `Blocked: writes to "${filePath}" are not allowed (.env files are secret-bearing). Use .env.example for templates.\n`
    );
    process.exit(2);
  }

  const content = extractContent(toolInput);
  const found = findSecret(content);
  if (found) {
    process.stderr.write(
      `Blocked: content being written to "${filePath || '(unknown file)'}" looks like a ${found}. Remove the secret and use an env var / secret manager instead.\n`
    );
    process.exit(2);
  }

  process.exit(0);
}

main();
