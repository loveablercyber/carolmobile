// Projeto Elo (Etapa 3): doações com triagem, solicitações de peruca/cabelo
// e transparência pública. Protocolo único por registro; a doadora
// acompanha na Minha área (mesmo login por código WhatsApp).
import { query, queryUm, transacao, registrarEvento } from './db.js';
import { exigirAdmin, exigirCliente, clienteDaRequisicao } from './auth.js';
import { normalizarTelefone, ErroApi } from './util.js';
import {
  validarDoacao, validarSolicitacao, validarTransparencia,
  transicaoDoacaoValida, transicaoSolicitacaoValida,
  proximoStatusDoacao, proximoStatusSolicitacao,
  protocoloDoacao, protocoloSolicitacao, mesAtualLocal,
  ROTULOS_STATUS_DOACAO, ROTULOS_STATUS_SOLICITACAO, ROTULOS_TIPO_DOACAO,
} from './elo-regras.js';

function serializarDoacao(d, { admin = false } = {}) {
  const base = {
    id: d.id,
    protocolo: d.protocolo,
    tipo: d.tipo,
    tipo_rotulo: ROTULOS_TIPO_DOACAO[d.tipo] ?? d.tipo,
    descricao: d.descricao ?? null,
    status: d.status,
    status_rotulo: ROTULOS_STATUS_DOACAO[d.status] ?? d.status,
    proximo_status: proximoStatusDoacao(d.status),
    pode_recusar: transicaoDoacaoValida(d.status, 'recusada'),
    criada_em: d.criada_em,
    atualizado_em: d.atualizado_em,
  };
  if (admin) {
    return {
      ...base,
      doadora_nome: d.doadora_nome,
      doadora_whatsapp: d.doadora_whatsapp,
      doadora_email: d.doadora_email ?? null,
      foto_url: d.foto_url ?? null,
      observacoes: d.observacoes ?? null,
    };
  }
  return { ...base, doadora_nome: d.doadora_nome };
}

function serializarSolicitacao(s, { admin = false } = {}) {
  const base = {
    id: s.id,
    protocolo: s.protocolo,
    status: s.status,
    status_rotulo: ROTULOS_STATUS_SOLICITACAO[s.status] ?? s.status,
    proximo_status: proximoStatusSolicitacao(s.status),
    pode_recusar: transicaoSolicitacaoValida(s.status, 'recusada'),
    criada_em: s.criada_em,
    atualizado_em: s.atualizado_em,
  };
  if (admin) {
    return {
      ...base, nome: s.nome, whatsapp: s.whatsapp, email: s.email ?? null,
      necessidade: s.necessidade, observacoes: s.observacoes ?? null,
    };
  }
  return { ...base, nome: s.nome, necessidade: s.necessidade };
}

async function obterOuCriarCliente(client, { nome, telefoneBruto, email }) {
  const telefone = normalizarTelefone(telefoneBruto);
  if (!telefone) throw new ErroApi('Informe um WhatsApp válido com DDD.');
  const r = await client.query(
    `insert into clientes (telefone, nome, email) values ($1,$2,$3)
     on conflict (telefone) do update set nome = excluded.nome,
       email = coalesce(excluded.email, clientes.email), atualizado_em = now()
     returning *`, [telefone, nome, email]);
  return r.rows[0];
}

// -------------------------------------------------------------- API pública
export async function transparenciaPublica() {
  const atual = await queryUm(
    'select * from elo_transparencia order by mes desc limit 1');
  const historico = (await query(
    'select * from elo_transparencia order by mes desc limit 12')).rows;
  return {
    transparencia: atual ? {
      mes: atual.mes,
      perucas_entregues: atual.perucas_entregues,
      mulheres_atendidas: atual.mulheres_atendidas,
      parceiros: atual.parceiros,
      atualizado_em: atual.atualizado_em,
    } : { perucas_entregues: 0, mulheres_atendidas: 0, parceiros: 0 },
    historico: historico.map((h) => ({
      mes: h.mes, perucas_entregues: h.perucas_entregues,
      mulheres_atendidas: h.mulheres_atendidas, parceiros: h.parceiros,
    })),
  };
}

export async function criarDoacao(corpo) {
  const dados = validarDoacao(corpo);
  return transacao(async (client) => {
    const cliente = await obterOuCriarCliente(client, {
      nome: dados.nome, telefoneBruto: corpo.whatsapp ?? corpo.telefone, email: dados.email,
    });
    const seq = (await client.query("select nextval('elo_doacao_numero_seq')::int as n")).rows[0].n;
    const protocolo = protocoloDoacao(new Date().getFullYear(), seq);
    const doacao = (await client.query(
      `insert into elo_doacoes (protocolo, tipo, doadora_nome, doadora_whatsapp, doadora_email,
         descricao, foto_url, cliente_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8) returning *`,
      [protocolo, dados.tipo, dados.nome, cliente.telefone, dados.email,
       dados.descricao, dados.foto_url, cliente.id])).rows[0];
    await registrarEvento('elo_doacao_recebida', doacao.id, {
      protocolo, tipo: dados.tipo,
    }, client);
    return {
      doacao: serializarDoacao(doacao),
      mensagem: `Doação registrada! Seu protocolo é ${protocolo}. A Carol faz a triagem e você acompanha o andamento em Minha área, entrando com o código do seu WhatsApp.`,
    };
  });
}

export async function criarSolicitacao(corpo) {
  const dados = validarSolicitacao(corpo);
  return transacao(async (client) => {
    const cliente = await obterOuCriarCliente(client, {
      nome: dados.nome, telefoneBruto: corpo.whatsapp ?? corpo.telefone, email: dados.email,
    });
    const seq = (await client.query("select nextval('elo_solicitacao_numero_seq')::int as n")).rows[0].n;
    const protocolo = protocoloSolicitacao(new Date().getFullYear(), seq);
    const solicitacao = (await client.query(
      `insert into elo_solicitacoes (protocolo, nome, whatsapp, email, necessidade, cliente_id)
       values ($1,$2,$3,$4,$5,$6) returning *`,
      [protocolo, dados.nome, cliente.telefone, dados.email, dados.necessidade, cliente.id])).rows[0];
    await registrarEvento('elo_solicitacao', solicitacao.id, { protocolo }, client);
    return {
      solicitacao: serializarSolicitacao(solicitacao),
      mensagem: `Pedido registrado com carinho. Seu protocolo é ${protocolo}. A Carol analisa e entra em contato pelo seu WhatsApp. Você também acompanha em Minha área.`,
    };
  });
}

// Acompanhamento na Minha área (sessão da cliente).
export async function meuElo(req) {
  const cliente = await exigirCliente(req);
  const doacoes = (await query(
    `select * from elo_doacoes where cliente_id = $1 or doadora_whatsapp = $2
     order by criada_em desc limit 50`, [cliente.id, cliente.telefone])).rows;
  const solicitacoes = (await query(
    `select * from elo_solicitacoes where cliente_id = $1 or whatsapp = $2
     order by criada_em desc limit 50`, [cliente.id, cliente.telefone])).rows;
  return {
    doacoes: doacoes.map((d) => serializarDoacao(d)),
    solicitacoes: solicitacoes.map((s) => serializarSolicitacao(s)),
  };
}

// Acompanhamento público por protocolo + WhatsApp (sem login, para quem
// ainda não entrou na Minha área). Exige os dois dados conferindo.
export async function acompanharElo(corpo) {
  const protocolo = String(corpo.protocolo ?? '').trim().toUpperCase();
  const telefone = normalizarTelefone(corpo.whatsapp ?? corpo.telefone);
  if (!protocolo || !telefone) throw new ErroApi('Informe o protocolo e o WhatsApp usado no registro.');
  const doacao = await queryUm(
    'select * from elo_doacoes where protocolo = $1 and doadora_whatsapp = $2', [protocolo, telefone]);
  if (doacao) return { tipo_registro: 'doacao', doacao: serializarDoacao(doacao) };
  const solicitacao = await queryUm(
    'select * from elo_solicitacoes where protocolo = $1 and whatsapp = $2', [protocolo, telefone]);
  if (solicitacao) return { tipo_registro: 'solicitacao', solicitacao: serializarSolicitacao(solicitacao) };
  throw new ErroApi('Não encontramos esse protocolo para este WhatsApp. Confira os dados.', 404);
}

// ------------------------------------------------------------------- admin
export async function adminListarDoacoes(req, status = '') {
  await exigirAdmin(req);
  const params = [];
  let sql = 'select * from elo_doacoes';
  if (status) { params.push(String(status)); sql += ' where status = $1'; }
  sql += ' order by criada_em desc limit 300';
  const doacoes = (await query(sql, params)).rows;
  const resumo = (await query(
    'select status, count(*)::int as total from elo_doacoes group by status')).rows;
  return { doacoes: doacoes.map((d) => serializarDoacao(d, { admin: true })), resumo };
}

export async function adminMudarStatusDoacao(req, id, corpo) {
  await exigirAdmin(req);
  const novo = String(corpo.status ?? '');
  return transacao(async (client) => {
    const doacao = (await client.query(
      'select * from elo_doacoes where id = $1 for update', [id])).rows[0];
    if (!doacao) throw new ErroApi('Doação não encontrada.', 404);
    if (!transicaoDoacaoValida(doacao.status, novo)) {
      throw new ErroApi(
        `Não é possível ir de "${ROTULOS_STATUS_DOACAO[doacao.status]}" para "${ROTULOS_STATUS_DOACAO[novo] ?? novo}". ` +
        'A triagem avança uma etapa por vez (recebida → em triagem → aprovada → em preparo → entregue).', 409);
    }
    const atualizada = (await client.query(
      `update elo_doacoes set status = $1, observacoes = coalesce($2, observacoes), atualizado_em = now()
       where id = $3 returning *`,
      [novo, corpo.observacoes ? String(corpo.observacoes).slice(0, 500) : null, id])).rows[0];
    await registrarEvento('elo_status', id, {
      registro: 'doacao', protocolo: doacao.protocolo, de: doacao.status, para: novo,
    }, client);
    return { doacao: serializarDoacao(atualizada, { admin: true }) };
  });
}

export async function adminListarSolicitacoes(req, status = '') {
  await exigirAdmin(req);
  const params = [];
  let sql = 'select * from elo_solicitacoes';
  if (status) { params.push(String(status)); sql += ' where status = $1'; }
  sql += ' order by criada_em desc limit 300';
  const solicitacoes = (await query(sql, params)).rows;
  const resumo = (await query(
    'select status, count(*)::int as total from elo_solicitacoes group by status')).rows;
  return { solicitacoes: solicitacoes.map((s) => serializarSolicitacao(s, { admin: true })), resumo };
}

export async function adminMudarStatusSolicitacao(req, id, corpo) {
  await exigirAdmin(req);
  const novo = String(corpo.status ?? '');
  return transacao(async (client) => {
    const solicitacao = (await client.query(
      'select * from elo_solicitacoes where id = $1 for update', [id])).rows[0];
    if (!solicitacao) throw new ErroApi('Solicitação não encontrada.', 404);
    if (!transicaoSolicitacaoValida(solicitacao.status, novo)) {
      throw new ErroApi(
        `Não é possível ir de "${ROTULOS_STATUS_SOLICITACAO[solicitacao.status]}" para "${ROTULOS_STATUS_SOLICITACAO[novo] ?? novo}". ` +
        'A análise avança uma etapa por vez (recebida → em análise → aprovada → atendida).', 409);
    }
    const atualizada = (await client.query(
      `update elo_solicitacoes set status = $1, observacoes = coalesce($2, observacoes), atualizado_em = now()
       where id = $3 returning *`,
      [novo, corpo.observacoes ? String(corpo.observacoes).slice(0, 500) : null, id])).rows[0];
    await registrarEvento('elo_status', id, {
      registro: 'solicitacao', protocolo: solicitacao.protocolo, de: solicitacao.status, para: novo,
    }, client);
    return { solicitacao: serializarSolicitacao(atualizada, { admin: true }) };
  });
}

export async function adminTransparencia(req) {
  await exigirAdmin(req);
  return transparenciaPublica();
}

export async function adminSalvarTransparencia(req, corpo) {
  await exigirAdmin(req);
  const numeros = validarTransparencia(corpo);
  const mes = /^\d{4}-\d{2}$/.test(String(corpo.mes ?? '')) ? String(corpo.mes) : mesAtualLocal();
  const atual = await queryUm(
    `insert into elo_transparencia (mes, perucas_entregues, mulheres_atendidas, parceiros)
     values ($1,$2,$3,$4)
     on conflict (mes) do update set perucas_entregues = excluded.perucas_entregues,
       mulheres_atendidas = excluded.mulheres_atendidas, parceiros = excluded.parceiros,
       atualizado_em = now()
     returning *`,
    [mes, numeros.perucas_entregues, numeros.mulheres_atendidas, numeros.parceiros]);
  await registrarEvento('elo_transparencia_atualizada', atual.id, { mes, ...numeros });
  return {
    transparencia: {
      mes: atual.mes, perucas_entregues: atual.perucas_entregues,
      mulheres_atendidas: atual.mulheres_atendidas, parceiros: atual.parceiros,
      atualizado_em: atual.atualizado_em,
    },
  };
}
