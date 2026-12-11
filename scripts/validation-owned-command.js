#!/usr/bin/env node
// A child process group lives no longer than the supervisor's pipe.
const { spawn } = require('node:child_process');
const [command, ...args] = process.argv.slice(2);
if (!command) throw new Error('An owned command is required.');
const child = spawn(command, args, { detached: true, stdio: ['ignore', 'inherit', 'inherit'] });
let stopping = false;
function stop() {
  if (stopping || !child.pid || child.exitCode !== null || child.signalCode !== null) return;
  stopping = true;
  try { process.kill(-child.pid, 'SIGTERM'); }
  catch (error) { if (error.code !== 'ESRCH') throw error; }
}
process.stdin.resume();
process.stdin.once('end', stop);
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
child.once('error', (error) => { console.error(error.message); process.exitCode = 1; process.stdin.destroy(); });
child.once('exit', (code, signal) => { process.exitCode = stopping ? 0 : code ?? (signal ? 1 : 0); process.stdin.destroy(); });
