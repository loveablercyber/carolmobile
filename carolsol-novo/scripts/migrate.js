// Aplica db/schema.sql de forma idempotente (pode rodar quantas vezes quiser).
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { getPool, fecharPool } from '../server/db.js';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));

export async function migrar() {
  const sql = await readFile(join(RAIZ, 'db', 'schema.sql'), 'utf8');
  const pool = await getPool();
  const client = await pool.connect();
  try {
    await client.query('begin');
    // Serializa migrações concorrentes (dois boots/deploys ao mesmo tempo):
    // sem isto, DDLs simultâneos podem gerar deadlock/corrida de catálogo.
    await client.query('select pg_advisory_xact_lock($1)', [20261221]);
    await client.query(sql);
    await client.query('commit');
    const tabelas = await client.query(
      `select count(*)::int as total from information_schema.tables
       where table_schema = 'public' and table_type = 'BASE TABLE'`);
    console.log(`[migrate] schema aplicado. Tabelas no banco: ${tabelas.rows[0].total}.`);
  } catch (err) {
    await client.query('rollback').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

const executadoDireto = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (executadoDireto) {
  if (!process.env.DATABASE_URL) {
    console.error('[migrate] DATABASE_URL não definida. Nada foi feito.');
    process.exit(1);
  }
  migrar()
    .then(() => fecharPool())
    .catch(async (err) => {
      console.error('[migrate] falhou:', err.message);
      await fecharPool();
      process.exit(1);
    });
}
