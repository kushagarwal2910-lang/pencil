#!/usr/bin/env node
// Verifies SHA-256 checksums in .pencil-core-lock.sha256 (0% modification guardrail).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const lockPath = resolve(root, '.pencil-core-lock.sha256');
if (!existsSync(lockPath)) {
  console.error(`Missing lockfile: ${lockPath}`);
  process.exit(1);
}

const lines = readFileSync(lockPath, 'utf8')
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'));

let failed = 0;
let ok = 0;
for (const line of lines) {
  const m = /^([0-9a-f]{64})\s+\*?(.+)$/i.exec(line);
  if (!m) {
    console.error(`INVALID LOCK ENTRY: ${line}`);
    failed++;
    continue;
  }
  const [, expected, relPath] = m;
  const fullPath = resolve(root, relPath);
  if (!existsSync(fullPath)) {
    console.error(`${relPath}: MISSING`);
    failed++;
    continue;
  }
  const actual = createHash('sha256').update(readFileSync(fullPath)).digest('hex');
  if (actual === expected.toLowerCase()) {
    console.log(`${relPath}: OK`);
    ok++;
  } else {
    console.error(`${relPath}: FAILED (expected ${expected}, got ${actual})`);
    failed++;
  }
}

console.log(`\nCore lock summary: ${ok}/${ok + failed} OK, ${failed} failed.`);
if (failed > 0) process.exit(1);
