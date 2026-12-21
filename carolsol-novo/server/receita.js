// Receita do salão (Etapa 4): plano de manutenção (assinatura simulada),
// pacotes fechados, lista de espera (aceite), produto na confirmação e
// atacado B2B com aprovação. Cobrança recorrente real (SumUp) é ativação
// futura com aval — nesta fase, Pix simulado declarado em tudo.
import { query, queryUm, transacao, getConfig, registrarEvento } from './db.js';
import { exigirAdmin, exigirCliente, clienteDaRequisicao } from './auth.js';
import { modoPagamentos, pixSimuladoTexto } from './pagamentos.js';
import { validarSelecao } from './catalogo.js';
import { criarAgendamento } from './agenda.js';
import { expirarOfertasVencidas } from './espera.js';
import {
  confirmarFaturaTx, processarRenovacaoTx, beneficiosDoCliente,
} from './beneficio.js';
import { serializarProdutoPublico, criarPedidoRetiradaSalao } from './loja.js';
import {
  validarPlano, validarPacote, economiaPacote, creditosRestantes, saldoRestante, cicloRefDe,
  ROTULOS_ASSINATURA, ROTULOS_PACOTE_COMPRA, CICLO_DIAS,
} from './receita-precos.js';
import { normalizarTelefone, dataLocalDe, dataValida, ErroApi } from './util.js';

const DIA_MS = 86400000;

function exigirSimulado() {
  if (modoPagamentos() !== 'simulado') {
    throw new ErroApi('A cobrança real de planos e pacotes ainda não foi ativada. Fale com a Carol no WhatsApp.', 503);
  }
}

async function obterOuCriarCliente(client, { nome, telefoneBruto }) {
  const telefone = normalizarTelefone(telefoneBruto);
  if (!telefone) throw new ErroApi('Informe um WhatsApp válido com DDD.');
  const nomeLimpo = String(nome ?? '').trim().slice(0, 120);
  if (nomeLimpo.length < 2) throw new ErroApi('Informe seu nome.');
  const r = await client.query(
    `insert into clientes (telefone, nome) values ($1,$2)
     on conflict (telefone) do update set nome = excluded.nome, atualizado_em = now()
     returning *`, [telefone, nomeLimpo]);
  return r.rows[0];
}

async function clienteOpcional(req) {
  try { return await clienteDaRequisicao(req); } catch { return null; }
}

// ------------------------------------------------------------ serialização
async function inclusosDosPlanos(planoIds) {
  if (!planoIds.length) return new Map();
  const r = await query(
    `select i.*, s.nome as servico_nome, s.codigo as servico_codigo
     from plano_servicos_inclusos i join servicos s on s.id = i.servico_id
     where i.plano_id = any($1) order by i.ordem, s.nome`, [planoIds]);
  const mapa = new Map();
  for (const i of r.rows) {
    if (!mapa.has(i.plano_id)) mapa.set(i.plano_id, []);
    mapa.get(i.plano_id).push(i);
  }
  return mapa;
}

function planoPublico(plano, inclusos = []) {
  return {
    id: plano.id, codigo: plano.codigo, nome: plano.nome, descricao: plano.descricao,
    mensalidade: Number(plano.mensalidade),
    desconto_extras_pct: Number(plano.desconto_extras_pct),
    inclusos: inclusos.map((i) => ({
      servico_id: i.servico_id, servico_nome: i.servico_nome,
      servico_codigo: i.servico_codigo, quantidade_mes: Number(i.quantidade_mes),
    })),
    resumo_inclusos: inclusos.map((i) => `${i.quantidade_mes}× ${i.servico_nome} por mês`).join(' + '),
  };
}

async function itensDosPacotes(pacoteIds) {
  if (!pacoteIds.length) return new Map();
  const r = await query(
    `select i.*, s.nome as servico_nome, s.codigo as servico_codigo, s.preco_base
     from pacote_itens i join servicos s on s.id = i.servico_id
     where i.pacote_id = any($1) order by i.ordem, s.nome`, [pacoteIds]);
  const mapa = new Map();
  for (const i of r.rows) {
    if (!mapa.has(i.pacote_id)) mapa.set(i.pacote_id, []);
    mapa.get(i.pacote_id).push(i);
  }
  return mapa;
}

function pacotePublico(pacote, itens = []) {
  const eco = economiaPacote(
    itens.map((i) => ({ preco_base: i.preco_base, quantidade: i.quantidade })),
    pacote.preco_fechado);
  return {
    id: pacote.id, codigo: pacote.codigo, nome: pacote.nome, descricao: pacote.descricao,
    preco_fechado: Number(pacote.preco_fechado),
    validade_dias: Number(pacote.validade_dias),
    preco_avulso: eco.preco_avulso, economia: eco.economia,
    itens: itens.map((i) => ({
      servico_id: i.servico_id, servico_nome: i.servico_nome,
      servico_codigo: i.servico_codigo, quantidade: Number(i.quantidade),
    })),
    resumo_itens: itens.map((i) => `${i.quantidade}× ${i.servico_nome}`).join(' + '),
  };
}

function assinaturaCliente(assinatura, creditos = [], faturas = []) {
  return {
    id: assinatura.id,
    plano_id: assinatura.plano_id,
    plano_nome: assinatura.plano_nome,
    mensalidade: Number(assinatura.mensalidade),
    desconto_extras_pct: Number(assinatura.desconto_extras_pct),
    status: assinatura.status,
    status_rotulo: ROTULOS_ASSINATURA[assinatura.status] ?? assinatura.status,
    ciclo_inicio: cicloRefDe(assinatura),
    proximo_vencimento: assinatura.proximo_vencimento,
    pix_copia_cola: assinatura.status === 'aguardando_pagamento' ? assinatura.pix_copia_cola : null,
    creditos: creditos.map((c) => ({
      id: c.id, servico_id: c.servico_id, servico_nome: c.servico_nome,
      total: Number(c.quantidade_total), usados: Number(c.quantidade_usada),
      restantes: creditosRestantes(c), ciclo_ref: c.ciclo_ref,
    })),
    faturas: faturas.map((f) => ({
      id: f.id, ciclo_ref: f.ciclo_ref, valor: Number(f.valor), status: f.status,
      vencimento: f.vencimento, pago_em: f.pago_em,
      pix_copia_cola: f.status === 'pendente' ? f.pix_copia_cola : null,
    })),
    ambiente_teste: true,
  };
}

function compraCliente(compra, saldos = []) {
  return {
    id: compra.id,
    pacote_id: compra.pacote_id,
    pacote_nome: compra.pacote_nome,
    status: compra.status,
    status_rotulo: ROTULOS_PACOTE_COMPRA[compra.status] ?? compra.status,
    preco_pago: Number(compra.preco_pago),
    pix_copia_cola: compra.status === 'aguardando_pagamento' ? compra.pix_copia_cola : null,
    comprada_em: compra.comprada_em, pago_em: compra.pago_em, validade_ate: compra.validade_ate,
    saldos: saldos.map((s) => ({
      id: s.id, servico_id: s.servico_id, servico_nome: s.servico_nome,
      total: Number(s.quantidade_total), usados: Number(s.quantidade_usada),
      restantes: saldoRestante(s),
    })),
    ambiente_teste: true,
  };
}

// ------------------------------------------------------------ vitrine
export async function listarPlanosPublicos() {
  const planos = (await query(
    'select * from planos_manutencao where ativo = true order by ordem, mensalidade')).rows;
  const inclusos = await inclusosDosPlanos(planos.map((p) => p.id));
  const config = await getConfig();
  return {
    planos: planos.map((p) => planoPublico(p, inclusos.get(p.id) ?? [])),
    aviso_teste: config.receita_pix_simulado_aviso ?? null,
    ambiente_teste: modoPagamentos() === 'simulado',
  };
}

export async function listarPacotesPublicos() {
  const pacotes = (await query(
    'select * from pacotes where ativo = true order by ordem, preco_fechado')).rows;
  const itens = await itensDosPacotes(pacotes.map((p) => p.id));
  const config = await getConfig();
  return {
    pacotes: pacotes.map((p) => pacotePublico(p, itens.get(p.id) ?? [])),
    aviso_teste: config.receita_pix_simulado_aviso ?? null,
    ambiente_teste: modoPagamentos() === 'simulado',
  };
}

// ------------------------------------------------------------ assinatura
export async function assinarPlano(corpo) {
  exigirSimulado();
  return transacao(async (client) => {
    const cliente = await obterOuCriarCliente(client, { nome: corpo.nome, telefoneBruto: corpo.telefone });
    const plano = (await client.query(
      'select * from planos_manutencao where id = $1 and ativo = true', [corpo.plano_id])).rows[0];
    if (!plano) throw new ErroApi('Plano não encontrado.', 404);
    const viva = (await client.query(
      `select * from assinaturas where cliente_id = $1 and plano_id = $2
         and status in ('aguardando_pagamento','ativa','pausada','inadimplente')`,
      [cliente.id, plano.id])).rows[0];
    if (viva) {
      throw new ErroApi(viva.status === 'aguardando_pagamento'
        ? 'Você já começou a assinatura deste plano. Conclua o pagamento na sua área.'
        : 'Você já assina este plano. Veja seus créditos na sua área.', 409);
    }
    const cicloRef = dataLocalDe(new Date());
    const vencimento = new Date(Date.now() + CICLO_DIAS * DIA_MS);
    const assinatura = (await client.query(
      `insert into assinaturas (cliente_id, plano_id, status, ciclo_inicio, proximo_vencimento, pix_copia_cola)
       values ($1,$2,'aguardando_pagamento',$3::date,$4,$5) returning *`,
      [cliente.id, plano.id, cicloRef, vencimento, pixSimuladoTexto(plano.mensalidade, plano.id)])).rows[0];
    const fatura = (await client.query(
      `insert into assinatura_faturas (assinatura_id, ciclo_ref, valor, vencimento, pix_copia_cola)
       values ($1,$2,$3,$4,$5) returning *`,
      [assinatura.id, cicloRef, plano.mensalidade, vencimento, assinatura.pix_copia_cola])).rows[0];
    await registrarEvento('assinatura_criada', assinatura.id, {
      plano: plano.codigo, mensalidade: Number(plano.mensalidade), simulado: true,
    }, client);
    const inclusos = (await client.query(
      `select i.*, s.nome as servico_nome, s.codigo as servico_codigo
       from plano_servicos_inclusos i join servicos s on s.id = i.servico_id where i.plano_id = $1`,
      [plano.id])).rows;
    return {
      assinatura: assinaturaCliente(
        { ...assinatura, plano_nome: plano.nome, mensalidade: plano.mensalidade, desconto_extras_pct: plano.desconto_extras_pct },
        [], [fatura]),
      plano: planoPublico(plano, inclusos),
      instrucao_pagamento: 'Pagamento de teste: use o botão "Simular pagamento" para ativar o plano. Nenhum dinheiro real é movimentado.',
    };
  });
}

export async function confirmarPagamentoAssinatura(assinaturaId) {
  exigirSimulado();
  return transacao(async (client) => {
    const fatura = (await client.query(
      `select * from assinatura_faturas where assinatura_id = $1 and status = 'pendente'
       order by criado_em asc limit 1`, [assinaturaId])).rows[0];
    if (!fatura) {
      const assinatura = (await client.query('select * from assinaturas where id = $1', [assinaturaId])).rows[0];
      if (!assinatura) throw new ErroApi('Assinatura não encontrada.', 404);
      throw new ErroApi('Não há fatura pendente nesta assinatura.', 409);
    }
    const r = await confirmarFaturaTx(client, fatura);
    const plano = (await client.query('select * from planos_manutencao where id = $1', [r.assinatura.plano_id])).rows[0];
    const creditos = (await client.query(
      `select c.*, s.nome as servico_nome from assinatura_creditos c
       join servicos s on s.id = c.servico_id
       where c.assinatura_id = $1 and c.ciclo_ref = $2`, [r.assinatura.id, cicloRefDe(r.assinatura)])).rows;
    const faturas = (await client.query(
      'select * from assinatura_faturas where assinatura_id = $1 order by criado_em desc', [r.assinatura.id])).rows;
    return {
      assinatura: assinaturaCliente(
        { ...r.assinatura, plano_nome: plano.nome, mensalidade: plano.mensalidade, desconto_extras_pct: plano.desconto_extras_pct },
        creditos, faturas),
      renovada: r.renovada, ja_paga: r.ja_paga,
    };
  });
}

// ------------------------------------------------------------ pacotes
export async function comprarPacote(corpo) {
  exigirSimulado();
  return transacao(async (client) => {
    const cliente = await obterOuCriarCliente(client, { nome: corpo.nome, telefoneBruto: corpo.telefone });
    const pacote = (await client.query(
      'select * from pacotes where id = $1 and ativo = true', [corpo.pacote_id])).rows[0];
    if (!pacote) throw new ErroApi('Pacote não encontrado.', 404);
    const compra = (await client.query(
      `insert into pacote_compras (cliente_id, pacote_id, status, preco_pago, pix_copia_cola)
       values ($1,$2,'aguardando_pagamento',$3,$4) returning *`,
      [cliente.id, pacote.id, pacote.preco_fechado, pixSimuladoTexto(pacote.preco_fechado, pacote.id)])).rows[0];
    await registrarEvento('pacote_comprado', compra.id, {
      pacote: pacote.codigo, preco: Number(pacote.preco_fechado), momento: 'pedido', simulado: true,
    }, client);
    const itens = (await client.query(
      `select i.*, s.nome as servico_nome, s.codigo as servico_codigo, s.preco_base
       from pacote_itens i join servicos s on s.id = i.servico_id where i.pacote_id = $1`,
      [pacote.id])).rows;
    return {
      compra: compraCliente({ ...compra, pacote_nome: pacote.nome }, []),
      pacote: pacotePublico(pacote, itens),
      instrucao_pagamento: 'Pagamento de teste: use o botão "Simular pagamento" para ativar o pacote. Nenhum dinheiro real é movimentado.',
    };
  });
}

export async function confirmarPagamentoPacote(compraId) {
  exigirSimulado();
  return transacao(async (client) => {
    const compra = (await client.query(
      'select * from pacote_compras where id = $1 for update', [compraId])).rows[0];
    if (!compra) throw new ErroApi('Compra de pacote não encontrada.', 404);
    if (compra.status === 'ativa') {
      const saldos = (await client.query(
        `select s.*, sv.nome as servico_nome from pacote_saldos s
         join servicos sv on sv.id = s.servico_id where s.compra_id = $1`, [compra.id])).rows;
      const pacote = (await client.query('select * from pacotes where id = $1', [compra.pacote_id])).rows[0];
      return { compra: compraCliente({ ...compra, pacote_nome: pacote.nome }, saldos), ja_paga: true };
    }
    if (compra.status !== 'aguardando_pagamento') throw new ErroApi('Esta compra não está aguardando pagamento.', 409);
    const pacote = (await client.query('select * from pacotes where id = $1', [compra.pacote_id])).rows[0];
    const validadeAte = new Date(Date.now() + Number(pacote.validade_dias) * DIA_MS);
    const atualizada = (await client.query(
      `update pacote_compras set status = 'ativa', pago_em = now(), validade_ate = $1, atualizado_em = now()
       where id = $2 returning *`, [validadeAte, compra.id])).rows[0];
    const itens = (await client.query('select * from pacote_itens where pacote_id = $1', [pacote.id])).rows;
    for (const item of itens) {
      await client.query(
        `insert into pacote_saldos (compra_id, servico_id, quantidade_total) values ($1,$2,$3)
         on conflict (compra_id, servico_id) do nothing`,
        [compra.id, item.servico_id, item.quantidade]);
    }
    await registrarEvento('pacote_pago', compra.id, {
      pacote: pacote.codigo, preco: Number(compra.preco_pago), validade_ate: validadeAte.toISOString(), simulado: true,
    }, client);
    const saldos = (await client.query(
      `select s.*, sv.nome as servico_nome from pacote_saldos s
       join servicos sv on sv.id = s.servico_id where s.compra_id = $1`, [compra.id])).rows;
    return { compra: compraCliente({ ...atualizada, pacote_nome: pacote.nome }, saldos), ja_paga: false };
  });
}

// ------------------------------------------------------------ minha receita
export async function minhaReceita(req) {
  const cliente = await exigirCliente(req);
  // Renovações/expirações preguiçosas: estado sempre fresco ao abrir a área.
  await transacao(async (client) => {
    const assinaturas = (await client.query(
      `select * from assinaturas where cliente_id = $1 and status = 'ativa'`, [cliente.id])).rows;
    for (const a of assinaturas) await processarRenovacaoTx(client, a);
    await client.query(
      `update pacote_compras set status = 'expirada', atualizado_em = now()
       where cliente_id = $1 and status = 'ativa' and validade_ate is not null and validade_ate <= now()`,
      [cliente.id]);
    await expirarOfertasVencidas(client);
  });

  const assinaturas = (await query(
    `select a.*, p.nome as plano_nome, p.mensalidade, p.desconto_extras_pct
     from assinaturas a join planos_manutencao p on p.id = a.plano_id
     where a.cliente_id = $1 and a.status <> 'cancelada' order by a.criada_em desc`, [cliente.id])).rows;
  const assinaturasOut = [];
  for (const a of assinaturas) {
    const creditos = (await query(
      `select c.*, s.nome as servico_nome from assinatura_creditos c
       join servicos s on s.id = c.servico_id
       where c.assinatura_id = $1 and c.ciclo_ref = $2`, [a.id, cicloRefDe(a)])).rows;
    const faturas = (await query(
      'select * from assinatura_faturas where assinatura_id = $1 order by criado_em desc limit 12', [a.id])).rows;
    assinaturasOut.push(assinaturaCliente(a, creditos, faturas));
  }

  const compras = (await query(
    `select c.*, p.nome as pacote_nome from pacote_compras c
     join pacotes p on p.id = c.pacote_id
     where c.cliente_id = $1 order by c.comprada_em desc limit 50`, [cliente.id])).rows;
  const comprasOut = [];
  for (const c of compras) {
    const saldos = (await query(
      `select s.*, sv.nome as servico_nome from pacote_saldos s
       join servicos sv on sv.id = s.servico_id where s.compra_id = $1`, [c.id])).rows;
    comprasOut.push(compraCliente(c, saldos));
  }

  const esperas = (await query(
    `select e.*, s.nome as servico_nome from lista_espera e
     join servicos s on s.id = e.servico_id
     where e.cliente_id = $1 and e.status in ('aguardando','ofertada')
     order by e.criada_em desc`, [cliente.id])).rows;
  const esperasOut = [];
  for (const e of esperas) {
    const ofertas = (await query(
      `select * from espera_ofertas where espera_id = $1 and status = 'pendente' order by criada_em desc`,
      [e.id])).rows;
    esperasOut.push({
      id: e.id, servico_id: e.servico_id, servico_nome: e.servico_nome,
      periodo_preferencia: e.periodo_preferencia, data_preferencia: e.data_preferencia,
      status: e.status, criada_em: e.criada_em,
      ofertas: ofertas.map((o) => ({
        id: o.id, inicio: o.inicio, duracao_min: o.duracao_min, expira_em: o.expira_em, status: o.status,
      })),
    });
  }

  const clienteAtual = await queryUm('select profissional, atacado_status from clientes where id = $1', [cliente.id]);
  return {
    assinaturas: assinaturasOut,
    pacotes: comprasOut,
    esperas: esperasOut,
    atacado: {
      profissional: clienteAtual?.profissional === true,
      status: clienteAtual?.atacado_status ?? 'nenhum',
    },
    ambiente_teste: modoPagamentos() === 'simulado',
  };
}

// Benefícios para a cotação (telefone opcional, sem consumir nada).
export async function beneficiosParaCotacao(telefoneBruto, servicoId) {
  const telefone = normalizarTelefone(telefoneBruto);
  if (!telefone || !servicoId) return null;
  const cliente = await queryUm('select id from clientes where telefone = $1', [telefone]);
  if (!cliente) return null;
  return beneficiosDoCliente(cliente.id, servicoId);
}

// ------------------------------------------------------------ lista de espera
export async function entrarNaEspera(corpo) {
  const periodo = ['manha', 'tarde', 'noite', 'qualquer'].includes(corpo.periodo_preferencia)
    ? corpo.periodo_preferencia : 'qualquer';
  const dataPref = corpo.data_preferencia && dataValida(corpo.data_preferencia) ? corpo.data_preferencia : null;
  const selecao = {
    grade: corpo.grade ?? null,
    ajuste_id: corpo.ajuste_id ?? null,
    opcionais: corpo.opcionais ?? [],
  };
  const validada = await validarSelecao(corpo.servico_id, selecao);
  return transacao(async (client) => {
    const cliente = await obterOuCriarCliente(client, { nome: corpo.nome, telefoneBruto: corpo.telefone });
    const existente = (await client.query(
      `select * from lista_espera where cliente_id = $1 and servico_id = $2
         and status in ('aguardando','ofertada')`, [cliente.id, validada.servico.id])).rows[0];
    if (existente) {
      throw new ErroApi('Você já está na lista de espera deste serviço. Veja na sua área.', 409);
    }
    const espera = (await client.query(
      `insert into lista_espera (cliente_id, servico_id, selecao, periodo_preferencia, data_preferencia)
       values ($1,$2,$3,$4,$5) returning *`,
      [cliente.id, validada.servico.id, JSON.stringify(selecao), periodo, dataPref])).rows[0];
    await registrarEvento('espera_entrada', espera.id, {
      servico: validada.servico.codigo, periodo, data_preferencia: dataPref,
    }, client);
    return {
      espera: {
        id: espera.id, servico_nome: validada.servico.nome,
        periodo_preferencia: periodo, data_preferencia: dataPref, status: espera.status,
      },
      mensagem: 'Pronto! Você entrou na lista de espera. Se abrir um horário compatível, a vaga aparece na sua área (e avisamos no WhatsApp quando o canal estiver ativo).',
    };
  });
}

export async function aceitarOferta(req, ofertaId) {
  const cliente = await exigirCliente(req);
  await transacao(async (client) => { await expirarOfertasVencidas(client); });
  const oferta = await queryUm('select * from espera_ofertas where id = $1', [ofertaId]);
  if (!oferta) throw new ErroApi('Oferta não encontrada.', 404);
  const espera = await queryUm('select * from lista_espera where id = $1 and cliente_id = $2', [oferta.espera_id, cliente.id]);
  if (!espera) throw new ErroApi('Oferta não encontrada.', 404);
  if (oferta.status !== 'pendente') throw new ErroApi('Esta oferta já foi respondida ou expirou. Continue na lista de espera para a próxima vaga.', 409);
  if (new Date(oferta.expira_em).getTime() <= Date.now()) {
    throw new ErroApi('Esta oferta expirou. Você continua na lista de espera para a próxima vaga.', 409);
  }
  const selecao = espera.selecao ?? {};
  let resultado;
  try {
    resultado = await criarAgendamento({
      nome: cliente.nome, telefone: cliente.telefone, servicoId: espera.servico_id,
      grade: selecao.grade ?? null, ajusteId: selecao.ajuste_id ?? null,
      opcionais: selecao.opcionais ?? [], inicio: oferta.inicio, canal: 'site', beneficio: 'auto',
    });
  } catch (err) {
    if (err.status === 409) {
      await transacao(async (client) => {
        await client.query(
          `update espera_ofertas set status = 'expirada', respondida_em = now() where id = $1`, [oferta.id]);
        await client.query(
          `update lista_espera set status = 'aguardando', atualizado_em = now() where id = $1`, [espera.id]);
      });
      throw new ErroApi('Essa vaga acabou de ser ocupada. Você continua na lista de espera para a próxima.', 409);
    }
    throw err;
  }
  await transacao(async (client) => {
    await client.query(
      `update espera_ofertas set status = 'aceita', agendamento_id = $1, respondida_em = now() where id = $2`,
      [resultado.agendamento.id, oferta.id]);
    await client.query(
      `update lista_espera set status = 'aceita', atualizado_em = now() where id = $1`, [espera.id]);
    await registrarEvento('espera_aceita', espera.id, {
      oferta_id: oferta.id, agendamento_id: resultado.agendamento.id,
    }, client);
  });
  return { agendamento: resultado.agendamento, tipo: resultado.tipo };
}

export async function recusarOferta(req, ofertaId) {
  const cliente = await exigirCliente(req);
  return transacao(async (client) => {
    const oferta = (await client.query('select * from espera_ofertas where id = $1 for update', [ofertaId])).rows[0];
    if (!oferta) throw new ErroApi('Oferta não encontrada.', 404);
    const espera = (await client.query(
      'select * from lista_espera where id = $1 and cliente_id = $2', [oferta.espera_id, cliente.id])).rows[0];
    if (!espera) throw new ErroApi('Oferta não encontrada.', 404);
    if (oferta.status !== 'pendente') throw new ErroApi('Esta oferta já foi respondida.', 409);
    await client.query(
      `update espera_ofertas set status = 'recusada', respondida_em = now() where id = $1`, [oferta.id]);
    await client.query(
      `update lista_espera set status = 'aguardando', atualizado_em = now() where id = $1`, [espera.id]);
    await registrarEvento('espera_oferta_recusada', espera.id, { oferta_id: oferta.id }, client);
    return { ok: true, mensagem: 'Tudo bem! Você continua na lista de espera para o próximo horário compatível.' };
  });
}

export async function cancelarEspera(req, esperaId) {
  const cliente = await exigirCliente(req);
  const r = await query(
    `update lista_espera set status = 'cancelada', atualizado_em = now()
     where id = $1 and cliente_id = $2 and status in ('aguardando','ofertada') returning *`,
    [esperaId, cliente.id]);
  if (!r.rows[0]) throw new ErroApi('Entrada da lista de espera não encontrada.', 404);
  await registrarEvento('espera_cancelada', esperaId, {});
  return { ok: true };
}

// ------------------------------------------------- produto na confirmação
export async function recomendadosParaServico({ servicoId, agendamentoId = null }) {
  const servico = await queryUm('select * from servicos where id = $1 and ativo = true', [servicoId]);
  if (!servico) throw new ErroApi('Serviço não encontrado.', 404);
  const mapeados = (await query(
    `select p.*, c.nome as categoria_nome, c.slug as categoria_slug
     from servico_produtos_recomendados r
     join loja_produtos p on p.id = r.produto_id
     left join loja_categorias c on c.id = p.categoria_id
     where r.servico_id = $1 and r.ativo = true and p.status = 'ativo'
     order by r.ordem, p.nome limit 2`, [servicoId])).rows;
  const config = await getConfig();
  const produtos = [];
  for (const p of mapeados) {
    const variantes = (await query(
      'select * from loja_variantes where produto_id = $1 and ativo = true order by ordem', [p.id])).rows;
    const publico = serializarProdutoPublico(p, variantes, { profissional: false, config });
    if (publico.disponivel || publico.importado) produtos.push(publico);
  }
  if (agendamentoId && produtos.length) {
    await registrarEvento('produto_oferecido', agendamentoId, {
      servico: servico.codigo, produtos: produtos.map((p) => p.slug),
    });
  }
  return {
    servico: { id: servico.id, nome: servico.nome },
    produtos,
    retirada: 'Retire no salão no dia do seu atendimento, sem frete.',
    ambiente_teste: modoPagamentos() === 'simulado',
  };
}

// Aceitar produtos na confirmação gera pedido da loja com retirada no salão.
// Decisão documentada: Pix SEPARADO do sinal (pedido próprio da loja, com
// Pix simulado e desconto Pix de 5%); o total é recalculado no servidor.
export async function aceitarProdutosAgendamento(req, agendamentoId, corpo) {
  exigirSimulado();
  const agendamento = await queryUm('select * from agendamentos where id = $1', [agendamentoId]);
  if (!agendamento) throw new ErroApi('Agendamento não encontrado.', 404);
  if (!['confirmado', 'aguardando_sinal'].includes(agendamento.status)) {
    throw new ErroApi('Este agendamento não está ativo para adicionar produtos.', 409);
  }
  const clienteSessao = await clienteOpcional(req);
  if (clienteSessao && clienteSessao.id !== agendamento.cliente_id) {
    throw new ErroApi('Agendamento não encontrado.', 404);
  }
  const cliente = await queryUm('select * from clientes where id = $1', [agendamento.cliente_id]);
  const itensBrutos = Array.isArray(corpo.itens) ? corpo.itens : [];
  if (!itensBrutos.length) throw new ErroApi('Escolha ao menos um produto.');
  // Só produtos recomendados para o serviço entram por este caminho.
  const permitidos = new Set((await query(
    `select produto_id from servico_produtos_recomendados where servico_id = $1 and ativo = true`,
    [agendamento.servico_id])).rows.map((r) => r.produto_id));
  const itens = itensBrutos
    .filter((i) => permitidos.has(i?.produto_id))
    .map((i) => ({ produto_id: i.produto_id, variante_id: i.variante_id ?? null, quantidade: Math.min(9, Math.max(1, Number(i.quantidade) || 1)) }));
  if (!itens.length) throw new ErroApi('Os produtos escolhidos não estão entre os recomendados para este serviço.');
  const resultado = await criarPedidoRetiradaSalao({
    cliente, itens, agendamentoId: agendamento.id, dataRetirada: agendamento.inicio,
  });
  await registrarEvento('produto_aceito', agendamento.id, {
    pedido_id: resultado.pedido.id, numero: resultado.pedido.numero, total: resultado.pedido.total,
  });
  return resultado;
}

// ------------------------------------------------------------ atacado B2B
export async function solicitarAtacado(req, corpo) {
  const sessao = await clienteOpcional(req);
  return transacao(async (client) => {
    const cliente = sessao
      ? (await client.query('select * from clientes where id = $1', [sessao.id])).rows[0]
      : await obterOuCriarCliente(client, { nome: corpo.nome, telefoneBruto: corpo.telefone });
    if (cliente.profissional === true || cliente.atacado_status === 'aprovado') {
      return { ok: true, ja_aprovado: true, mensagem: 'Seu atacado já está liberado: os preços de profissional aparecem na loja ao entrar na sua área.' };
    }
    const mensagem = String(corpo.mensagem ?? '').trim().slice(0, 500) || null;
    await client.query(
      `update clientes set atacado_status = 'solicitado', atacado_mensagem = $1,
         atacado_solicitado_em = now(), atacado_decidido_em = null, atualizado_em = now()
       where id = $2`, [mensagem, cliente.id]);
    await registrarEvento('atacado_solicitado', cliente.id, { mensagem }, client);
    return {
      ok: true, ja_aprovado: false,
      mensagem: 'Solicitação enviada! A Carol confere e libera os preços de atacado para o seu cadastro. Você vê o status na sua área.',
    };
  });
}

// ------------------------------------------------------------ admin: planos
function codigoDe(texto, reserva) {
  const base = String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return base || reserva;
}

export async function adminListarPlanos(req) {
  await exigirAdmin(req);
  const planos = (await query('select * from planos_manutencao order by ordem, mensalidade')).rows;
  const inclusos = await inclusosDosPlanos(planos.map((p) => p.id));
  const contagens = (await query(
    `select plano_id, status, count(*)::int as total from assinaturas group by plano_id, status`)).rows;
  return {
    planos: planos.map((p) => ({
      ...p,
      mensalidade: Number(p.mensalidade), desconto_extras_pct: Number(p.desconto_extras_pct),
      inclusos: (inclusos.get(p.id) ?? []).map((i) => ({
        servico_id: i.servico_id, servico_nome: i.servico_nome, quantidade_mes: Number(i.quantidade_mes),
      })),
      assinantes: contagens.filter((c) => c.plano_id === p.id),
    })),
  };
}

export async function adminSalvarPlano(req, corpo, id = null) {
  await exigirAdmin(req);
  const dados = validarPlano(corpo);
  return transacao(async (client) => {
    for (const incluso of dados.inclusos) {
      const s = (await client.query('select id from servicos where id = $1', [incluso.servico_id])).rows[0];
      if (!s) throw new ErroApi('Um dos serviços inclusos não foi encontrado.', 404);
    }
    let plano;
    try {
      if (id) {
        plano = (await client.query(
          `update planos_manutencao set nome=$1, descricao=$2, mensalidade=$3, desconto_extras_pct=$4,
             ativo=$5, ordem=$6, atualizado_em=now() where id=$7 returning *`,
          [dados.nome, dados.descricao, dados.mensalidade, dados.desconto_extras_pct, dados.ativo, dados.ordem, id])).rows[0];
        if (!plano) throw new ErroApi('Plano não encontrado.', 404);
      } else {
        plano = (await client.query(
          `insert into planos_manutencao (codigo, nome, descricao, mensalidade, desconto_extras_pct, ativo, ordem)
           values ($1,$2,$3,$4,$5,$6,$7) returning *`,
          [codigoDe(corpo.codigo || dados.nome, 'plano'), dados.nome, dados.descricao,
           dados.mensalidade, dados.desconto_extras_pct, dados.ativo, dados.ordem])).rows[0];
      }
    } catch (err) {
      if (err.code === '23505') throw new ErroApi('Já existe um plano com esse nome/código. Altere o nome ou edite o existente.');
      throw err;
    }
    await client.query('delete from plano_servicos_inclusos where plano_id = $1', [plano.id]);
    let ordem = 0;
    for (const incluso of dados.inclusos) {
      await client.query(
        'insert into plano_servicos_inclusos (plano_id, servico_id, quantidade_mes, ordem) values ($1,$2,$3,$4)',
        [plano.id, incluso.servico_id, incluso.quantidade_mes, ordem++]);
    }
    await registrarEvento('admin_plano_salvo', plano.id, { codigo: plano.codigo }, client);
    return { plano };
  });
}

export async function adminExcluirPlano(req, id) {
  await exigirAdmin(req);
  const emUso = await queryUm('select count(*)::int as t from assinaturas where plano_id = $1', [id]);
  if (emUso.t > 0) {
    await query('update planos_manutencao set ativo = false, atualizado_em = now() where id = $1', [id]);
    return { ok: true, desativado: true, aviso: 'Plano com assinantes foi desativado (sai da vitrine, assinaturas atuais continuam).' };
  }
  await query('delete from planos_manutencao where id = $1', [id]);
  return { ok: true };
}

// ------------------------------------------------------- admin: assinaturas
export async function adminListarAssinaturas(req, status = '') {
  await exigirAdmin(req);
  const params = [];
  let sql = `
    select a.*, p.nome as plano_nome, p.mensalidade, p.desconto_extras_pct,
           c.nome as cliente_nome, c.telefone as cliente_telefone
    from assinaturas a
    join planos_manutencao p on p.id = a.plano_id
    join clientes c on c.id = a.cliente_id`;
  if (status) { params.push(String(status)); sql += ` where a.status = $${params.length}`; }
  sql += ' order by a.criada_em desc limit 200';
  const assinaturas = (await query(sql, params)).rows;
  const out = [];
  for (const a of assinaturas) {
    const creditos = (await query(
      `select c.*, s.nome as servico_nome from assinatura_creditos c
       join servicos s on s.id = c.servico_id
       where c.assinatura_id = $1 and c.ciclo_ref = $2`, [a.id, cicloRefDe(a)])).rows;
    const faturas = (await query(
      'select * from assinatura_faturas where assinatura_id = $1 order by criado_em desc limit 6', [a.id])).rows;
    out.push({
      ...assinaturaCliente(a, creditos, faturas),
      cliente: { id: a.cliente_id, nome: a.cliente_nome, telefone: a.cliente_telefone },
      criada_em: a.criada_em,
    });
  }
  return { assinaturas: out };
}

async function adminAssinaturaTransicao(req, id, acao) {
  await exigirAdmin(req);
  return transacao(async (client) => {
    const assinatura = (await client.query('select * from assinaturas where id = $1 for update', [id])).rows[0];
    if (!assinatura) throw new ErroApi('Assinatura não encontrada.', 404);
    let atualizada = assinatura;
    if (acao === 'pausar') {
      if (!['ativa', 'inadimplente'].includes(assinatura.status)) throw new ErroApi('Só assinaturas ativas podem ser pausadas.', 409);
      atualizada = (await client.query(
        `update assinaturas set status = 'pausada', atualizado_em = now() where id = $1 returning *`, [id])).rows[0];
      await registrarEvento('assinatura_pausada', id, { origem: 'admin' }, client);
    } else if (acao === 'reativar') {
      if (assinatura.status !== 'pausada') throw new ErroApi('Só assinaturas pausadas podem ser reativadas.', 409);
      atualizada = (await client.query(
        `update assinaturas set status = 'ativa', atualizado_em = now() where id = $1 returning *`, [id])).rows[0];
      atualizada = await processarRenovacaoTx(client, atualizada);
      await registrarEvento('assinatura_reativada', id, { origem: 'admin' }, client);
    } else if (acao === 'cancelar') {
      if (assinatura.status === 'cancelada') throw new ErroApi('Esta assinatura já está cancelada.', 409);
      atualizada = (await client.query(
        `update assinaturas set status = 'cancelada', atualizado_em = now() where id = $1 returning *`, [id])).rows[0];
      await client.query(
        `update assinatura_faturas set status = 'cancelada' where assinatura_id = $1 and status = 'pendente'`, [id]);
      await registrarEvento('assinatura_cancelada', id, { origem: 'admin' }, client);
    } else if (acao === 'inadimplente') {
      if (assinatura.status !== 'ativa') throw new ErroApi('Só assinaturas ativas podem ficar inadimplentes.', 409);
      const vencida = (await client.query(
        `update assinaturas set proximo_vencimento = now() where id = $1 returning *`, [id])).rows[0];
      atualizada = await processarRenovacaoTx(client, vencida, new Date(Date.now() + 1000));
      await registrarEvento('assinatura_inadimplencia_simulada', id, { origem: 'admin' }, client);
    } else if (acao === 'registrar-pagamento') {
      const fatura = (await client.query(
        `select * from assinatura_faturas where assinatura_id = $1 and status = 'pendente' order by criado_em asc limit 1`,
        [id])).rows[0];
      if (!fatura) throw new ErroApi('Não há fatura pendente nesta assinatura.', 409);
      const r = await confirmarFaturaTx(client, fatura);
      atualizada = r.assinatura;
    }
    const plano = (await client.query('select * from planos_manutencao where id = $1', [atualizada.plano_id])).rows[0];
    const creditos = (await client.query(
      `select c.*, s.nome as servico_nome from assinatura_creditos c
       join servicos s on s.id = c.servico_id
       where c.assinatura_id = $1 and c.ciclo_ref = $2`, [id, cicloRefDe(atualizada)])).rows;
    const faturas = (await client.query(
      'select * from assinatura_faturas where assinatura_id = $1 order by criado_em desc limit 6', [id])).rows;
    return {
      assinatura: assinaturaCliente(
        { ...atualizada, plano_nome: plano.nome, mensalidade: plano.mensalidade, desconto_extras_pct: plano.desconto_extras_pct },
        creditos, faturas),
    };
  });
}

export const adminPausarAssinatura = (req, id) => adminAssinaturaTransicao(req, id, 'pausar');
export const adminReativarAssinatura = (req, id) => adminAssinaturaTransicao(req, id, 'reativar');
export const adminCancelarAssinatura = (req, id) => adminAssinaturaTransicao(req, id, 'cancelar');
export const adminInadimplenteAssinatura = (req, id) => adminAssinaturaTransicao(req, id, 'inadimplente');
export const adminRegistrarPagamentoAssinatura = (req, id) => adminAssinaturaTransicao(req, id, 'registrar-pagamento');

export async function adminProcessarRenovacoes(req) {
  await exigirAdmin(req);
  return transacao(async (client) => {
    const vencidas = (await client.query(
      `select * from assinaturas where status = 'ativa' and proximo_vencimento <= now()`)).rows;
    let processadas = 0;
    for (const a of vencidas) {
      await processarRenovacaoTx(client, a);
      processadas += 1;
    }
    return { ok: true, processadas, mensagem: `${processadas} renovação(ões) simulada(s) processada(s): faturas geradas e benefícios pausados até o pagamento.` };
  });
}

// ------------------------------------------------------------ admin: pacotes
export async function adminListarPacotes(req) {
  await exigirAdmin(req);
  const pacotes = (await query('select * from pacotes order by ordem, preco_fechado')).rows;
  const itens = await itensDosPacotes(pacotes.map((p) => p.id));
  return {
    pacotes: pacotes.map((p) => ({
      ...p, preco_fechado: Number(p.preco_fechado),
      itens: (itens.get(p.id) ?? []).map((i) => ({
        servico_id: i.servico_id, servico_nome: i.servico_nome, quantidade: Number(i.quantidade),
      })),
    })),
  };
}

export async function adminSalvarPacote(req, corpo, id = null) {
  await exigirAdmin(req);
  const dados = validarPacote(corpo);
  return transacao(async (client) => {
    for (const item of dados.itens) {
      const s = (await client.query('select id from servicos where id = $1', [item.servico_id])).rows[0];
      if (!s) throw new ErroApi('Um dos serviços do pacote não foi encontrado.', 404);
    }
    let pacote;
    try {
      if (id) {
        pacote = (await client.query(
          `update pacotes set nome=$1, descricao=$2, preco_fechado=$3, validade_dias=$4, ativo=$5, ordem=$6, atualizado_em=now()
           where id=$7 returning *`,
          [dados.nome, dados.descricao, dados.preco_fechado, dados.validade_dias, dados.ativo, dados.ordem, id])).rows[0];
        if (!pacote) throw new ErroApi('Pacote não encontrado.', 404);
      } else {
        pacote = (await client.query(
          `insert into pacotes (codigo, nome, descricao, preco_fechado, validade_dias, ativo, ordem)
           values ($1,$2,$3,$4,$5,$6,$7) returning *`,
          [codigoDe(corpo.codigo || dados.nome, 'pacote'), dados.nome, dados.descricao,
           dados.preco_fechado, dados.validade_dias, dados.ativo, dados.ordem])).rows[0];
      }
    } catch (err) {
      if (err.code === '23505') throw new ErroApi('Já existe um pacote com esse nome/código. Altere o nome ou edite o existente.');
      throw err;
    }
    await client.query('delete from pacote_itens where pacote_id = $1', [pacote.id]);
    let ordem = 0;
    for (const item of dados.itens) {
      await client.query(
        'insert into pacote_itens (pacote_id, servico_id, quantidade, ordem) values ($1,$2,$3,$4)',
        [pacote.id, item.servico_id, item.quantidade, ordem++]);
    }
    await registrarEvento('admin_pacote_salvo', pacote.id, { codigo: pacote.codigo }, client);
    return { pacote };
  });
}

export async function adminExcluirPacote(req, id) {
  await exigirAdmin(req);
  const emUso = await queryUm('select count(*)::int as t from pacote_compras where pacote_id = $1', [id]);
  if (emUso.t > 0) {
    await query('update pacotes set ativo = false, atualizado_em = now() where id = $1', [id]);
    return { ok: true, desativado: true, aviso: 'Pacote com vendas foi desativado (sai da vitrine, saldos atuais continuam).' };
  }
  await query('delete from pacotes where id = $1', [id]);
  return { ok: true };
}

export async function adminListarComprasPacotes(req) {
  await exigirAdmin(req);
  const compras = (await query(
    `select c.*, p.nome as pacote_nome, cl.nome as cliente_nome, cl.telefone as cliente_telefone
     from pacote_compras c join pacotes p on p.id = c.pacote_id join clientes cl on cl.id = c.cliente_id
     order by c.comprada_em desc limit 200`)).rows;
  const out = [];
  for (const c of compras) {
    const saldos = (await query(
      `select s.*, sv.nome as servico_nome from pacote_saldos s
       join servicos sv on sv.id = s.servico_id where s.compra_id = $1`, [c.id])).rows;
    out.push({
      ...compraCliente(c, saldos),
      cliente: { id: c.cliente_id, nome: c.cliente_nome, telefone: c.cliente_telefone },
    });
  }
  return { compras: out };
}

export async function adminCancelarCompraPacote(req, id) {
  await exigirAdmin(req);
  const r = await query(
    `update pacote_compras set status = 'cancelada', atualizado_em = now()
     where id = $1 and status in ('aguardando_pagamento','ativa') returning *`, [id]);
  if (!r.rows[0]) throw new ErroApi('Compra não encontrada ou já encerrada.', 404);
  await registrarEvento('pacote_cancelado', id, { origem: 'admin' });
  return { ok: true };
}

// ------------------------------------------------------------ admin: espera
export async function adminListarEspera(req) {
  await exigirAdmin(req);
  await transacao(async (client) => { await expirarOfertasVencidas(client); });
  const esperas = (await query(
    `select e.*, s.nome as servico_nome, c.nome as cliente_nome, c.telefone as cliente_telefone
     from lista_espera e join servicos s on s.id = e.servico_id join clientes c on c.id = e.cliente_id
     order by e.criada_em desc limit 200`)).rows;
  const ofertas = (await query(
    `select o.*, e.servico_id, s.nome as servico_nome, c.nome as cliente_nome
     from espera_ofertas o join lista_espera e on e.id = o.espera_id
     join servicos s on s.id = e.servico_id join clientes c on c.id = e.cliente_id
     order by o.criada_em desc limit 100`)).rows;
  return { esperas, ofertas };
}

export async function adminCancelarEspera(req, id) {
  await exigirAdmin(req);
  const r = await query(
    `update lista_espera set status = 'cancelada', atualizado_em = now()
     where id = $1 and status in ('aguardando','ofertada') returning *`, [id]);
  if (!r.rows[0]) throw new ErroApi('Entrada da lista de espera não encontrada.', 404);
  await registrarEvento('espera_cancelada', id, { origem: 'admin' });
  return { ok: true };
}

export async function adminProcessarEspera(req) {
  await exigirAdmin(req);
  const expiradas = await transacao(async (client) => expirarOfertasVencidas(client));
  return { ok: true, ofertas_expiradas: expiradas };
}

// ------------------------------------------------- admin: recomendados
export async function adminSalvarRecomendados(req, corpo) {
  await exigirAdmin(req);
  const servico = await queryUm('select id from servicos where id = $1', [corpo.servico_id]);
  if (!servico) throw new ErroApi('Serviço não encontrado.', 404);
  const produtoIds = Array.isArray(corpo.produto_ids) ? corpo.produto_ids.slice(0, 4) : [];
  return transacao(async (client) => {
    await client.query('delete from servico_produtos_recomendados where servico_id = $1', [servico.id]);
    let ordem = 0;
    for (const produtoId of produtoIds) {
      const p = (await client.query('select id from loja_produtos where id = $1', [produtoId])).rows[0];
      if (!p) throw new ErroApi('Um dos produtos recomendados não foi encontrado.', 404);
      await client.query(
        'insert into servico_produtos_recomendados (servico_id, produto_id, ordem) values ($1,$2,$3)',
        [servico.id, produtoId, ordem++]);
    }
    await registrarEvento('admin_recomendados_salvos', servico.id, { produtos: produtoIds }, client);
    return { ok: true };
  });
}

// ------------------------------------------------------------ admin: atacado
export async function adminListarAtacado(req) {
  await exigirAdmin(req);
  const solicitacoes = (await query(
    `select id, nome, telefone, email, profissional, atacado_status, atacado_mensagem,
            atacado_solicitado_em, atacado_decidido_em
     from clientes where atacado_status in ('solicitado','aprovado','recusado') or profissional = true
     order by atacado_solicitado_em desc nulls last, nome limit 200`)).rows;
  return { solicitacoes };
}

export async function adminDecidirAtacado(req, clienteId, aprovado) {
  await exigirAdmin(req);
  const cliente = await queryUm('select * from clientes where id = $1', [clienteId]);
  if (!cliente) throw new ErroApi('Cliente não encontrada.', 404);
  const atualizado = await queryUm(
    `update clientes set profissional = $1, atacado_status = $2, atacado_decidido_em = now(), atualizado_em = now()
     where id = $3 returning id, nome, telefone, profissional, atacado_status`,
    [aprovado === true, aprovado === true ? 'aprovado' : 'recusado', clienteId]);
  await registrarEvento(aprovado === true ? 'atacado_aprovado' : 'atacado_recusado', clienteId, {});
  return { cliente: atualizado };
}

// ------------------------------------------------------------ admin: relatório
export async function adminRelatorioReceita(req) {
  await exigirAdmin(req);
  const [ativas, mrr, faturasMes, pacotesMes, creditosMes, pacotesUsados, esperasAtivas, materiais] = await Promise.all([
    queryUm(`select count(*)::int as t from assinaturas where status = 'ativa'`),
    queryUm(`select coalesce(sum(p.mensalidade),0)::float as t from assinaturas a
             join planos_manutencao p on p.id = a.plano_id where a.status = 'ativa'`),
    queryUm(`select coalesce(sum(valor),0)::float as t, count(*)::int as n from assinatura_faturas
             where status in ('simulado_pago','pago') and pago_em >= date_trunc('month', now())`),
    queryUm(`select coalesce(sum(preco_pago),0)::float as t, count(*)::int as n from pacote_compras
             where pago_em >= date_trunc('month', now())`),
    queryUm(`select count(*)::int as t from eventos where tipo = 'credito_usado' and criado_em >= date_trunc('month', now())`),
    queryUm(`select count(*)::int as t from eventos where tipo = 'pacote_usado' and criado_em >= date_trunc('month', now())`),
    queryUm(`select count(*)::int as t from lista_espera where status in ('aguardando','ofertada')`),
    queryUm(`select count(*)::int as t from eventos where tipo = 'material_baixado' and criado_em >= date_trunc('month', now())`),
  ]);
  return {
    simulado: true,
    assinaturas_ativas: ativas.t,
    receita_recorrente_mensal_simulada: mrr.t,
    faturas_pagas_no_mes: { total: faturasMes.t, quantidade: faturasMes.n },
    pacotes_vendidos_no_mes: { total: pacotesMes.t, quantidade: pacotesMes.n },
    creditos_usados_no_mes: creditosMes.t,
    saldos_pacote_usados_no_mes: pacotesUsados.t,
    lista_espera_ativa: esperasAtivas.t,
    materiais_baixados_no_mes: materiais.t,
    aviso: 'Valores simulados (ambiente de teste): nenhum dinheiro real foi movimentado.',
  };
}
