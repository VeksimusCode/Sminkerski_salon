import { readFile, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { tmpdir } from 'node:os';
import env from '@next/env';
import pg from 'pg';

const mode = process.argv[2] ?? 'dev';
const extra = process.argv.slice(3);
const integration = mode === 'integration';
env.loadEnvConfig(process.cwd(), mode === 'dev');
let postgres;
let child;
let temporary;

function availablePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function configureDatabase() {
  const { default: EmbeddedPostgres } = await import('embedded-postgres');
  const directory = integration
    ? await mkdtemp(path.join(tmpdir(), 'avelune-test-'))
    : path.resolve('.avelune-postgres');
  temporary = integration ? directory : undefined;
  await mkdir(directory, { recursive: true });
  const credential = path.join(directory, 'password');
  let password;
  try { password = await readFile(credential, 'utf8'); }
  catch {
    password = randomBytes(24).toString('hex');
    await writeFile(credential, password, { flag: 'wx', mode: 0o600 });
  }
  const port = await availablePort();
  const databaseDir = path.join(directory, 'data');
  postgres = new EmbeddedPostgres({
    databaseDir, port, user: 'avelune_local', password, persistent: true,
    authMethod: 'scram-sha-256', autoRehydrateSymlinks: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    postgresFlags: ['-c', 'listen_addresses=127.0.0.1', '-c', 'log_statement=none'],
    onLog: () => {}, onError: message => console.error(String(message)),
  });
  try { await readFile(path.join(databaseDir, 'PG_VERSION')); }
  catch { await postgres.initialise(); }
  await postgres.start();
  const url = 'postgresql://avelune_local:' + password + '@127.0.0.1:' + port + '/postgres';
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const check = await client.query("select to_regclass('avelune.workspaces') as schema");
    if (!check.rows[0].schema) {
      await client.query(await readFile('supabase/migrations/001_avelune.sql', 'utf8'));
    }
    const seed = await client.query("select 1 from avelune.workspaces where kind='template'");
    if (!seed.rowCount) await client.query(await readFile('supabase/seed.sql', 'utf8'));
  } finally { await client.end(); }
  return url;
}

try {
  // Integration always uses a disposable database even when production variables are present.
  const url = integration || !process.env.DATABASE_URL ? await configureDatabase() : process.env.DATABASE_URL;
  const command = integration
    ? ['node_modules/tsx/dist/cli.mjs', '--test', 'tests/integration.db.ts']
    : ['node_modules/next/dist/bin/next', mode, '--hostname', '127.0.0.1', ...extra];
  child = spawn(process.execPath, command, {
    stdio: 'inherit', env: { ...process.env, DATABASE_URL: url, NEXT_TELEMETRY_DISABLED: '1' },
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => child.kill(signal));
  process.exitCode = await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', code => resolve(code ?? 0));
  });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (postgres) {
    try { await postgres.stop(); } catch { /* Startup may have failed before the process opened. */ }
  }
  if (temporary) {
    const { rm } = await import('node:fs/promises');
    await rm(temporary, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
  }
}
