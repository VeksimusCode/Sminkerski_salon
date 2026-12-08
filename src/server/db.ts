import { Pool, type PoolClient } from 'pg';
import { AppError } from './errors';

const runtime = globalThis as typeof globalThis & { avelunePool?: Pool };
export function db() {
  if (!runtime.avelunePool) {
    const connection = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!connection) throw new AppError(503, 'Baza podataka nije podešena.');
    const url = new URL(connection);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    const ca = process.env.DATABASE_CA?.replaceAll('\\n', '\n');
    for (const option of ['ssl', 'sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'uselibpqcompat']) url.searchParams.delete(option);
    runtime.avelunePool = new Pool({
      connectionString: url.toString(),
      ssl: !local || ca ? { ...(ca ? { ca } : {}), rejectUnauthorized: true } : false,
      max: process.env.VERCEL ? 1 : 10,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 5000,
    });
    runtime.avelunePool.on('error', () => console.error('AVELUNE Postgres connection closed'));
  }
  return runtime.avelunePool;
}

export type Sql = Pick<PoolClient, 'query'>;
export async function transact<T>(fn: (sql: PoolClient) => Promise<T>) {
  const sql = await db().connect();
  try {
    await sql.query('begin');
    await sql.query("set local lock_timeout = '5s'");
    const result = await fn(sql);
    await sql.query('commit');
    return result;
  } catch (error) {
    await sql.query('rollback');
    throw error;
  } finally {
    sql.release();
  }
}
