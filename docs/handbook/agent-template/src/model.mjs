// Any program that reads a prompt and prints an answer can be the model. It runs in an empty folder.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const plain = (text) => text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ''); // without the codes that move a terminal's cursor

export const command = (line, seconds = Number(process.env.MODEL_SECONDS ?? 180)) => (prompt) => new Promise((resolve, reject) => {
  const cwd = mkdtempSync(join(tmpdir(), 'agent-')); const p = spawn(line, { shell: true, cwd, stdio: 'pipe' }); let out = ''; let err = ''; let late = false;
  const timer = setTimeout(() => { late = true; p.kill('SIGKILL'); }, seconds * 1000);
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; }); p.stdin.on('error', () => {});
  p.on('error', reject);
  p.on('close', (code) => { clearTimeout(timer); rmSync(cwd, { recursive: true, force: true }); if (code === 0) resolve(out); else reject(new Error(late ? `no answer in ${seconds} seconds. MODEL_SECONDS=600 gives it longer` : `exit ${code}. ${plain(err || out).trim().slice(-300)}`)); });
  p.stdin.end(prompt);
});
export function fromEnv() {
  if (process.env.MODEL) return command(process.env.MODEL);
  console.error("Say which model to use. Examples:\n  export MODEL='ollama run qwen3-coder:30b'\n  export MODEL='claude -p --tools \"\" --strict-mcp-config --safe-mode --no-session-persistence'"); process.exit(1);
}
