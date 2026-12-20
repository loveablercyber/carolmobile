// Acesso ao Postgres. O driver `pg` é carregado sob demanda para que os
// módulos puros (preços, agenda, auth) possam ser testados sem banco.
let pool = null;
let poolPromise = null;

export async function getPool() {
  if (pool) return pool;
  if (!poolPromise) {
    poolPromise = (async () => {
      const url = process.env.DATABASE_URL;
      if (!url) throw new Error('DATABASE_URL não definida.');
      const { default: pg } = await import('pg');
      pool = new pg.Pool({ connectionString: url, max: 10 });
      pool.on('error', (err) => console.error('[db] erro no pool:', err.message));
      return pool;
    })();
  }
  return poolPromise;
}

export async function query(texto, params = []) {
  const p = await getPool();
  return p.query(texto, params);
}

export async function queryUm(texto, params = []) {
  const r = await query(texto, params);
  return r.rows[0] ?? null;
}

// Executa fn(client) dentro de uma transação; commit no sucesso, rollback no erro.
export async function transacao(fn) {
  const p = await getPool();
  const client = await p.connect();
  try {
    await client.query('begin');
    const resultado = await fn(client);
    await client.query('commit');
    return resultado;
  } catch (err) {
    await client.query('rollback').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function registrarEvento(tipo, referencia, dados = {}, client = null) {
  const texto = 'insert into eventos (tipo, referencia, dados) values ($1,$2,$3)';
  const params = [tipo, referencia ?? null, JSON.stringify(dados)];
  if (client) return client.query(texto, params);
  return query(texto, params);
}

// Configurações (chave/valor) com cache curto; `forcar` ignora o cache.
let cacheConfig = null;
let cacheConfigEm = 0;

export async function getConfig(forcar = false) {
  if (!forcar && cacheConfig && Date.now() - cacheConfigEm < 30000) return cacheConfig;
  const r = await query('select chave, valor from configuracoes');
  const config = {};
  for (const linha of r.rows) config[linha.chave] = linha.valor;
  cacheConfig = config;
  cacheConfigEm = Date.now();
  return config;
}

export async function dbOk() {
  try {
    await query('select 1');
    return true;
  } catch {
    return false;
  }
}

export async function fecharPool() {
  if (pool) {
    await pool.end().catch(() => {});
    pool = null;
    poolPromise = null;
  }
}
