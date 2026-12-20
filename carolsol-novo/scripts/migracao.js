// Migração do banco ANTIGO para o novo (Fase 1).
// - Lê o banco antigo via OLD_DATABASE_URL, SOMENTE LEITURA (transação read only).
// - Sem --executar: apenas gera o relatório em scripts/relatorio-migracao.md.
// - Com --executar: importa clientes (por telefone) e agendamentos futuros
//   como snapshots legados no banco novo (DATABASE_URL).
// NUNCA escreve no banco antigo.
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { transacao, fecharPool } from '../server/db.js';
import { normalizarTelefone } from '../server/util.js';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const CAMINHO_RELATORIO = join(RAIZ, 'scripts', 'relatorio-migracao.md');

const TABELAS_CLIENTES = ['clients', 'customers', 'clientes', 'users', 'profiles'];
const TABELAS_AGENDAMENTOS = ['appointments', 'agendamentos', 'bookings', 'schedules'];
const COLUNAS_TELEFONE = ['phone', 'telefone', 'whatsapp', 'phone_number', 'celular', 'mobile'];
const COLUNAS_NOME = ['name', 'nome', 'full_name', 'display_name'];
const COLUNAS_INICIO = ['starts_at', 'start_at', 'inicio', 'scheduled_at', 'appointment_date', 'date', 'starts', 'begin_at'];
const COLUNAS_FIM = ['ends_at', 'end_at', 'fim', 'ends'];
const COLUNAS_DURACAO = ['duration_minutes', 'duration', 'duracao_min', 'duracao'];
const COLUNAS_STATUS = ['status', 'situacao'];
const COLUNAS_SERVICO = ['service_name', 'servico', 'service', 'title', 'nome_servico'];

function primeiraColuna(colunas, candidatas) {
  return candidatas.find((c) => colunas.includes(c)) ?? null;
}

async function conectarAntigo() {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: process.env.OLD_DATABASE_URL, max: 2 });
  const client = await pool.connect();
  await client.query('begin transaction read only');
  return { pool, client };
}

async function inspecionar(client) {
  const tabelas = (await client.query(
    `select table_name from information_schema.tables
     where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`)).rows
    .map((r) => r.table_name);

  async function colunasDe(tabela) {
    return (await client.query(
      `select column_name from information_schema.columns
       where table_schema = 'public' and table_name = $1`, [tabela])).rows.map((r) => r.column_name);
  }

  const tabelaClientes = TABELAS_CLIENTES.find((t) => tabelas.includes(t)) ?? null;
  const tabelaAgendamentos = TABELAS_AGENDAMENTOS.find((t) => tabelas.includes(t)) ?? null;

  const info = { tabelas, clientes: null, agendamentos: null };
  if (tabelaClientes) {
    const colunas = await colunasDe(tabelaClientes);
    info.clientes = {
      tabela: tabelaClientes, colunas,
      colunaTelefone: primeiraColuna(colunas, COLUNAS_TELEFONE),
      colunaNome: primeiraColuna(colunas, COLUNAS_NOME),
      colunaId: colunas.includes('id') ? 'id' : null,
    };
  }
  if (tabelaAgendamentos) {
    const colunas = await colunasDe(tabelaAgendamentos);
    info.agendamentos = {
      tabela: tabelaAgendamentos, colunas,
      colunaInicio: primeiraColuna(colunas, COLUNAS_INICIO),
      colunaFim: primeiraColuna(colunas, COLUNAS_FIM),
      colunaDuracao: primeiraColuna(colunas, COLUNAS_DURACAO),
      colunaStatus: primeiraColuna(colunas, COLUNAS_STATUS),
      colunaServico: primeiraColuna(colunas, COLUNAS_SERVICO),
      colunaClienteId: colunas.find((c) => /client|customer|cliente/.test(c) && /id/.test(c)) ?? null,
      colunaTelefone: primeiraColuna(colunas, COLUNAS_TELEFONE),
      colunaId: colunas.includes('id') ? 'id' : null,
    };
  }
  return info;
}

async function lerDadosAntigos(client, info) {
  const dados = { clientes: [], agendamentosFuturos: [], contagens: {} };
  if (info.clientes?.colunaTelefone) {
    const { tabela, colunaTelefone, colunaNome, colunaId } = info.clientes;
    const total = await client.query(`select count(*)::int as total from "${tabela}"`);
    dados.contagens.clientesTotal = total.rows[0].total;
    const r = await client.query(
      `select ${colunaId ? `"${colunaId}" as id,` : ''} "${colunaTelefone}" as telefone
       ${colunaNome ? `, "${colunaNome}" as nome` : ''} from "${tabela}"`);
    dados.clientes = r.rows
      .map((l) => ({ id: l.id ?? null, telefone: normalizarTelefone(l.telefone), nome: String(l.nome ?? '').trim() }))
      .filter((c) => c.telefone);
    dados.contagens.clientesComTelefoneValido = dados.clientes.length;
  }
  if (info.agendamentos?.colunaInicio) {
    const a = info.agendamentos;
    const total = await client.query(`select count(*)::int as total from "${a.tabela}"`);
    dados.contagens.agendamentosTotal = total.rows[0].total;
    const colunas = [
      a.colunaId ? `"${a.colunaId}" as id` : null,
      `"${a.colunaInicio}" as inicio`,
      a.colunaFim ? `"${a.colunaFim}" as fim` : null,
      a.colunaDuracao ? `"${a.colunaDuracao}" as duracao` : null,
      a.colunaStatus ? `"${a.colunaStatus}" as status` : null,
      a.colunaServico ? `"${a.colunaServico}" as servico` : null,
      a.colunaClienteId ? `"${a.colunaClienteId}" as cliente_id` : null,
      a.colunaTelefone ? `"${a.colunaTelefone}" as telefone` : null,
    ].filter(Boolean).join(', ');
    const r = await client.query(
      `select ${colunas} from "${a.tabela}" where "${a.colunaInicio}" > now() order by "${a.colunaInicio}"`);
    dados.agendamentosFuturos = r.rows.filter((l) =>
      !l.status || !/cancel|no_show|faltou/i.test(String(l.status)));
    dados.contagens.agendamentosFuturos = dados.agendamentosFuturos.length;
  }
  return dados;
}

async function importar(dados) {
  const porTelefone = new Map();
  for (const c of dados.clientes) porTelefone.set(c.telefone, c);
  const porIdAntigo = new Map(dados.clientes.filter((c) => c.id).map((c) => [String(c.id), c]));

  return transacao(async (client) => {
    let clientesImportados = 0;
    const idsNovos = new Map();
    for (const c of porTelefone.values()) {
      const r = await client.query(
        `insert into clientes (telefone, nome) values ($1,$2)
         on conflict (telefone) do update set nome = excluded.nome, atualizado_em = now()
         returning id`, [c.telefone, c.nome || 'Cliente']);
      idsNovos.set(c.telefone, r.rows[0].id);
      clientesImportados++;
    }

    const servicoLegado = await client.query(
      `select id from servicos where codigo = 'avaliacao-alongamento' limit 1`);
    const servicoFallback = servicoLegado.rows[0]?.id
      ?? (await client.query('select id from servicos order by ordem limit 1')).rows[0]?.id;
    if (!servicoFallback) throw new Error('Banco novo sem serviços: rode migrate + seed antes de importar.');

    let agendamentosImportados = 0;
    let agendamentosIgnorados = 0;
    for (const ag of dados.agendamentosFuturos) {
      const telefone = normalizarTelefone(ag.telefone)
        ?? porIdAntigo.get(String(ag.cliente_id ?? ''))?.telefone
        ?? null;
      const clienteId = telefone ? idsNovos.get(telefone) : null;
      if (!clienteId) { agendamentosIgnorados++; continue; }
      const inicio = new Date(ag.inicio);
      let duracao = Number(ag.duracao) || 60;
      if (ag.fim) duracao = Math.max(15, Math.round((new Date(ag.fim) - inicio) / 60000));
      const referencia = `legado:${ag.id ?? inicio.toISOString()}`;
      const jaExiste = await client.query(
        'select id from agendamentos where referencia_externa = $1', [referencia]);
      if (jaExiste.rows[0]) { agendamentosIgnorados++; continue; }
      try {
        await client.query(
          `insert into agendamentos (cliente_id, servico_id, inicio, duracao_min, preco_total, sinal_valor,
             sinal_status, status, canal, snapshot, legado, referencia_externa)
           values ($1,$2,$3,$4,0,0,'nao_exigido','confirmado','admin',$5,true,$6)`,
          [clienteId, servicoFallback, inicio, duracao,
           JSON.stringify({
             legado: true, servico_nome_original: ag.servico ?? null, status_original: ag.status ?? null,
             aviso: 'Agendamento importado do sistema antigo. Confirmar serviço e valor com a cliente.',
           }), referencia]);
        agendamentosImportados++;
      } catch (err) {
        if (err.code === '23P01') { agendamentosIgnorados++; continue; } // conflito de horário: revisar manualmente
        throw err;
      }
    }
    return { clientesImportados, agendamentosImportados, agendamentosIgnorados };
  });
}

function gerarRelatorio({ info, dados, resultadoImportacao, executou }) {
  const agora = new Date().toISOString();
  const linhas = [
    '# Relatório de migração CarolSol (sistema antigo -> novo)',
    '',
    `Gerado em: ${agora}`,
    `Modo: ${executou ? 'EXECUÇÃO (importação realizada)' : 'somente leitura (nenhuma importação)'}`,
    '',
  ];
  if (!info) {
    linhas.push(
      '## Banco antigo não acessado',
      '',
      'A variável `OLD_DATABASE_URL` não está definida neste ambiente, então o banco antigo não foi lido.',
      'Para gerar o relatório completo, defina `OLD_DATABASE_URL` (somente leitura) e rode novamente:',
      '',
      '```bash',
      'OLD_DATABASE_URL=postgres://... node scripts/migracao.js',
      '```',
      '',
      '## Plano de importação (quando o acesso existir)',
      '',
      '1. Inspecionar tabelas de clientes e agendamentos do banco antigo (somente leitura).',
      '2. Importar clientes por telefone normalizado (DDI 55), sem duplicar.',
      '3. Importar agendamentos futuros como snapshots legados (`legado=true`), com serviço/valor a confirmar.',
      '4. Conferir conflitos de horário um a um no painel antes do corte de domínio.',
      '5. Histórico antigo entra como leitura (fichas), sem bloquear a agenda nova.',
    );
    return linhas.join('\n');
  }
  linhas.push(
    '## Estrutura encontrada no banco antigo',
    '',
    `- Tabelas públicas: ${info.tabelas.length}`,
    `- Tabela de clientes: ${info.clientes ? `\`${info.clientes.tabela}\` (telefone: ${info.clientes.colunaTelefone ?? 'não localizada'})` : 'não localizada'}`,
    `- Tabela de agendamentos: ${info.agendamentos ? `\`${info.agendamentos.tabela}\` (início: ${info.agendamentos.colunaInicio ?? 'não localizado'})` : 'não localizada'}`,
    '',
    '## Contagens',
    '',
    `- Clientes no banco antigo: ${dados.contagens.clientesTotal ?? '—'}`,
    `- Clientes com telefone válido (importáveis): ${dados.contagens.clientesComTelefoneValido ?? '—'}`,
    `- Agendamentos no banco antigo: ${dados.contagens.agendamentosTotal ?? '—'}`,
    `- Agendamentos futuros (importáveis): ${dados.contagens.agendamentosFuturos ?? '—'}`,
    '',
    '## Plano de importação',
    '',
    '1. Clientes: upsert por telefone normalizado; nome atualizado quando existir.',
    '2. Agendamentos futuros: entram como `legado=true`, status confirmado, preço 0 e snapshot com o serviço original — a Carol confirma serviço e valor com cada cliente.',
    '3. Conflitos de horário na importação são ignorados e listados para revisão manual (nunca força dupla reserva).',
    '4. Agendamentos passados não são importados como agenda; o histórico pode entrar depois como fichas de leitura.',
    '',
  );
  if (resultadoImportacao) {
    linhas.push(
      '## Resultado da importação',
      '',
      `- Clientes importados/atualizados: ${resultadoImportacao.clientesImportados}`,
      `- Agendamentos futuros importados: ${resultadoImportacao.agendamentosImportados}`,
      `- Agendamentos ignorados (sem cliente ou conflito): ${resultadoImportacao.agendamentosIgnorados}`,
      '',
    );
  } else {
    linhas.push('## Resultado', '', 'Nenhuma importação executada (rode com `--executar` para importar).', '');
  }
  linhas.push('O banco antigo foi acessado apenas em modo leitura; nada foi escrito nele.');
  return linhas.join('\n');
}

async function main() {
  const executar = process.argv.includes('--executar');
  if (!process.env.OLD_DATABASE_URL) {
    await writeFile(CAMINHO_RELATORIO, gerarRelatorio({ info: null, dados: null, executou: false }));
    console.log('[migracao] OLD_DATABASE_URL ausente: relatório gerado declarando a ausência.');
    return;
  }
  const { pool, client } = await conectarAntigo();
  let info, dados;
  try {
    info = await inspecionar(client);
    dados = await lerDadosAntigos(client, info);
  } finally {
    await client.query('rollback').catch(() => {});
    client.release();
    await pool.end().catch(() => {});
  }
  let resultadoImportacao = null;
  if (executar) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL (banco novo) não definida para importar.');
    resultadoImportacao = await importar(dados);
    await fecharPool();
  }
  await writeFile(CAMINHO_RELATORIO, gerarRelatorio({ info, dados, resultadoImportacao, executou: executar }));
  console.log(`[migracao] relatório em scripts/relatorio-migracao.md (${executar ? 'com importação' : 'somente leitura'}).`);
}

const executadoDireto = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (executadoDireto) {
  main().catch((err) => {
    console.error('[migracao] falhou:', err.message);
    process.exit(1);
  });
}
