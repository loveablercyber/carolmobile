// Benefícios no agendamento (Etapa 4): crédito do plano de manutenção,
// saldo de pacote e desconto em extras — consumidos/devolvidos dentro da
// transação da agenda. Crédito/saldo cobrem o preço-base (sem sinal);
// o desconto do plano incide só nos opcionais. Inadimplência simulada
// pausa os benefícios até a fatura ser paga (Pix simulado).
import { query, registrarEvento } from './db.js';
import { calcularSinal } from './precos.js';
import {
  aplicarBeneficio, creditosRestantes, saldoRestante, assinaturaVigente,
  cicloRefDe, CICLO_DIAS,
} from './receita-precos.js';
import { pixSimuladoTexto } from './pagamentos.js';
import { dataLocalDe, ErroApi } from './util.js';

const DIA_MS = 86400000;

// ---------------------------------------------------------- ciclo/renovação
export async function criarCreditosDoCiclo(client, assinatura) {
  const inclusos = (await client.query(
    'select * from plano_servicos_inclusos where plano_id = $1 order by ordem', [assinatura.plano_id])).rows;
  const cicloRef = cicloRefDe(assinatura);
  for (const incluso of inclusos) {
    await client.query(
      `insert into assinatura_creditos (assinatura_id, servico_id, ciclo_ref, quantidade_total)
       values ($1,$2,$3,$4) on conflict (assinatura_id, servico_id, ciclo_ref) do nothing`,
      [assinatura.id, incluso.servico_id, cicloRef, incluso.quantidade_mes]);
  }
  return inclusos;
}

// Renovação simulada: ciclo vencido gera fatura pendente e pausa benefícios
// (status inadimplente) até o pagamento simulado renovar os créditos.
export async function processarRenovacaoTx(client, assinatura, agora = new Date()) {
  if (!assinatura || assinatura.status !== 'ativa') return assinatura;
  if (!assinatura.proximo_vencimento || new Date(assinatura.proximo_vencimento).getTime() > agora.getTime()) {
    return assinatura;
  }
  const plano = (await client.query(
    'select * from planos_manutencao where id = $1', [assinatura.plano_id])).rows[0];
  const cicloRef = dataLocalDe(assinatura.proximo_vencimento);
  const fatura = (await client.query(
    `insert into assinatura_faturas (assinatura_id, ciclo_ref, valor, vencimento, pix_copia_cola)
     values ($1,$2,$3,$4,$5) on conflict (assinatura_id, ciclo_ref) do nothing returning *`,
    [assinatura.id, cicloRef, plano.mensalidade, assinatura.proximo_vencimento,
     pixSimuladoTexto(plano.mensalidade, assinatura.id)])).rows[0];
  const atualizada = (await client.query(
    `update assinaturas set status = 'inadimplente', atualizado_em = now() where id = $1 returning *`,
    [assinatura.id])).rows[0];
  await registrarEvento('assinatura_inadimplente', assinatura.id, {
    ciclo_ref: cicloRef, fatura_id: fatura?.id ?? null, simulado: true,
  }, client);
  return atualizada;
}

// Confirma o pagamento (simulado) de uma fatura: ativa/renova o ciclo.
export async function confirmarFaturaTx(client, fatura) {
  const assinatura = (await client.query(
    'select * from assinaturas where id = $1 for update', [fatura.assinatura_id])).rows[0];
  if (!assinatura) throw new ErroApi('Assinatura não encontrada.', 404);
  if (assinatura.status === 'cancelada') throw new ErroApi('Esta assinatura foi cancelada.', 409);
  if (fatura.status === 'simulado_pago' || fatura.status === 'pago') {
    return { assinatura, fatura, ja_paga: true, renovada: false };
  }
  if (fatura.status !== 'pendente') throw new ErroApi('Esta fatura não está pendente.', 409);

  const primeira = assinatura.status === 'aguardando_pagamento';
  const cicloInicio = fatura.ciclo_ref;
  const proximoVencimento = new Date(new Date(fatura.vencimento).getTime() + CICLO_DIAS * DIA_MS);
  const faturaPaga = (await client.query(
    `update assinatura_faturas set status = 'simulado_pago', pago_em = now() where id = $1 returning *`,
    [fatura.id])).rows[0];
  const atualizada = (await client.query(
    `update assinaturas set status = 'ativa', ciclo_inicio = $1::date, proximo_vencimento = $2,
       ativada_em = coalesce(ativada_em, now()), atualizado_em = now()
     where id = $3 returning *`,
    [cicloInicio, proximoVencimento, assinatura.id])).rows[0];
  await criarCreditosDoCiclo(client, atualizada);
  await registrarEvento(primeira ? 'assinatura_ativada' : 'assinatura_renovada', assinatura.id, {
    ciclo_ref: cicloInicio, fatura_id: fatura.id, valor: Number(fatura.valor), simulado: true,
  }, client);
  return { assinatura: atualizada, fatura: faturaPaga, ja_paga: false, renovada: !primeira };
}

// ------------------------------------------------------------ leitura
async function assinaturaDoCliente(client, clienteId) {
  const executar = client ? (t, p) => client.query(t, p) : query;
  const r = await executar(
    `select a.*, p.nome as plano_nome, p.mensalidade, p.desconto_extras_pct, p.codigo as plano_codigo
     from assinaturas a join planos_manutencao p on p.id = a.plano_id
     where a.cliente_id = $1 and a.status in ('aguardando_pagamento','ativa','pausada','inadimplente')
     order by a.criada_em desc limit 1`, [clienteId]);
  return r.rows[0] ?? null;
}

async function creditoDisponivel(client, assinatura, servicoId) {
  if (!assinaturaVigente(assinatura)) return null;
  const r = await client.query(
    `select * from assinatura_creditos
     where assinatura_id = $1 and servico_id = $2 and ciclo_ref = $3`,
    [assinatura.id, servicoId, cicloRefDe(assinatura)]);
  const linha = r.rows[0];
  if (!linha || creditosRestantes(linha) <= 0) return null;
  return linha;
}

async function saldoPacoteDisponivel(client, clienteId, servicoId) {
  // Expira compras vencidas antes de oferecer saldo.
  await client.query(
    `update pacote_compras set status = 'expirada', atualizado_em = now()
     where cliente_id = $1 and status = 'ativa' and validade_ate is not null and validade_ate <= now()`,
    [clienteId]);
  const r = await client.query(
    `select s.*, c.pacote_id, c.validade_ate, p.nome as pacote_nome
     from pacote_saldos s
     join pacote_compras c on c.id = s.compra_id
     join pacotes p on p.id = c.pacote_id
     where c.cliente_id = $1 and c.status = 'ativa' and s.servico_id = $2
       and s.quantidade_usada < s.quantidade_total
     order by c.validade_ate asc nulls last, c.comprada_em asc limit 1`,
    [clienteId, servicoId]);
  return r.rows[0] ?? null;
}

// Benefícios disponíveis para exibição (cotação/Minha área) — sem consumir.
export async function beneficiosDoCliente(clienteId, servicoId, client = null) {
  const executar = client ? (t, p) => client.query(t, p) : query;
  let assinatura = await assinaturaDoCliente(client, clienteId);
  if (assinatura && client) assinatura = await processarRenovacaoTx(client, assinatura);
  const vigente = assinaturaVigente(assinatura);
  let credito = null;
  if (vigente && servicoId) {
    const linha = (await executar(
      `select * from assinatura_creditos where assinatura_id = $1 and servico_id = $2 and ciclo_ref = $3`,
      [assinatura.id, servicoId, cicloRefDe(assinatura)])).rows[0];
    if (linha) credito = { credito_id: linha.id, restantes: creditosRestantes(linha), total: Number(linha.quantidade_total) };
  }
  let pacote = null;
  if (servicoId) {
    const linha = (await executar(
      `select s.*, p.nome as pacote_nome from pacote_saldos s
       join pacote_compras c on c.id = s.compra_id join pacotes p on p.id = c.pacote_id
       where c.cliente_id = $1 and c.status = 'ativa' and s.servico_id = $2
         and (c.validade_ate is null or c.validade_ate > now())
         and s.quantidade_usada < s.quantidade_total
       order by c.validade_ate asc nulls last limit 1`, [clienteId, servicoId])).rows[0];
    if (linha) pacote = { saldo_id: linha.id, compra_id: linha.compra_id, restantes: saldoRestante(linha), pacote_nome: linha.pacote_nome };
  }
  return {
    assinatura: assinatura ? {
      assinatura_id: assinatura.id,
      plano_nome: assinatura.plano_nome,
      status: assinatura.status,
      vigente,
      desconto_extras_pct: vigente ? Number(assinatura.desconto_extras_pct) : 0,
      credito,
    } : null,
    pacote,
  };
}

// ------------------------------------------------------------ consumo
// Consome o benefício escolhido dentro da transação do agendamento.
// escolha: 'auto' (crédito > pacote > desconto) | 'assinatura' | 'pacote' | 'nenhum'
export async function consumirBeneficioTx(client, { clienteId, servico, calculo, escolha = 'auto' }) {
  const semBeneficio = () => {
    const aplicado = aplicarBeneficio(calculo, {});
    return {
      ...aplicado, tipo: null, creditoId: null, saldoId: null,
      sinal: calcularSinal(servico, aplicado.totalPagar), snapshot: null,
    };
  };
  if (escolha === 'nenhum') return semBeneficio();

  let assinatura = await assinaturaDoCliente(client, clienteId);
  if (assinatura) assinatura = await processarRenovacaoTx(client, assinatura);
  const vigente = assinaturaVigente(assinatura);
  const descontoPct = vigente ? Number(assinatura.desconto_extras_pct) : 0;

  let credito = vigente ? await creditoDisponivel(client, assinatura, servico.id) : null;
  let saldo = await saldoPacoteDisponivel(client, clienteId, servico.id);

  let tipo = null;
  if (escolha === 'assinatura') {
    if (!credito) throw new ErroApi('Você não tem crédito deste serviço no plano neste ciclo. Agende sem o benefício ou fale com a Carol.');
    tipo = 'assinatura_credito';
  } else if (escolha === 'pacote') {
    if (!saldo) throw new ErroApi('Você não tem saldo deste serviço em pacote ativo. Agende sem o benefício ou compre um pacote.');
    tipo = 'pacote';
  } else if (credito) {
    tipo = 'assinatura_credito';
  } else if (saldo) {
    tipo = 'pacote';
  } else if (vigente && descontoPct > 0 && calculo.itensOpcionais.length) {
    tipo = 'assinatura_desconto';
  }

  if (!tipo) return semBeneficio();

  let creditoId = null;
  let saldoId = null;
  let rotulo = null;
  if (tipo === 'assinatura_credito') {
    const u = await client.query(
      `update assinatura_creditos set quantidade_usada = quantidade_usada + 1
       where id = $1 and quantidade_usada < quantidade_total returning *`, [credito.id]);
    if (!u.rows[0]) throw new ErroApi('O crédito do plano acabou de ser usado. Agende sem o benefício.', 409);
    credito = u.rows[0];
    creditoId = credito.id;
    rotulo = `Crédito do plano ${assinatura.plano_nome}`;
    await registrarEvento('credito_usado', assinatura.id, {
      credito_id: credito.id, servico: servico.codigo, restantes: creditosRestantes(credito),
    }, client);
  }
  if (tipo === 'pacote') {
    const u = await client.query(
      `update pacote_saldos set quantidade_usada = quantidade_usada + 1
       where id = $1 and quantidade_usada < quantidade_total returning *`, [saldo.id]);
    if (!u.rows[0]) throw new ErroApi('O saldo do pacote acabou de ser usado. Agende sem o benefício.', 409);
    saldo = { ...saldo, ...u.rows[0] };
    saldoId = saldo.id;
    rotulo = `Saldo do pacote ${saldo.pacote_nome}`;
    await registrarEvento('pacote_usado', saldo.compra_id, {
      saldo_id: saldo.id, servico: servico.codigo, restantes: saldoRestante(saldo),
    }, client);
    const restantes = (await client.query(
      'select coalesce(sum(quantidade_total - quantidade_usada),0)::int as t from pacote_saldos where compra_id = $1',
      [saldo.compra_id])).rows[0].t;
    if (restantes === 0) {
      await client.query(
        `update pacote_compras set status = 'esgotada', atualizado_em = now() where id = $1 and status = 'ativa'`,
        [saldo.compra_id]);
    }
  }

  const aplicado = aplicarBeneficio(calculo, {
    tipo: tipo === 'assinatura_desconto' ? null : tipo,
    descontoExtrasPct: descontoPct,
  });
  return {
    ...aplicado,
    tipo,
    creditoId,
    saldoId,
    sinal: aplicado.semSinal ? { valor: 0, exigido: false } : calcularSinal(servico, aplicado.totalPagar),
    snapshot: {
      tipo,
      rotulo,
      assinatura_id: assinatura?.id ?? null,
      credito_id: creditoId,
      compra_id: saldo?.compra_id ?? null,
      saldo_id: saldoId,
      preco_catalogo: aplicado.precoCatalogo,
      componentes: aplicado.componentes,
    },
  };
}

// Devolve crédito/saldo ao cancelar o agendamento que os consumiu.
export async function devolverBeneficioTx(client, agendamento) {
  if (agendamento.assinatura_credito_id) {
    const u = await client.query(
      `update assinatura_creditos set quantidade_usada = greatest(0, quantidade_usada - 1)
       where id = $1 returning *`, [agendamento.assinatura_credito_id]);
    if (u.rows[0]) {
      await registrarEvento('credito_devolvido', u.rows[0].assinatura_id, {
        credito_id: u.rows[0].id, agendamento_id: agendamento.id, restantes: creditosRestantes(u.rows[0]),
      }, client);
    }
  }
  if (agendamento.pacote_saldo_id) {
    const u = await client.query(
      `update pacote_saldos set quantidade_usada = greatest(0, quantidade_usada - 1)
       where id = $1 returning *`, [agendamento.pacote_saldo_id]);
    if (u.rows[0]) {
      await client.query(
        `update pacote_compras set status = 'ativa', atualizado_em = now()
         where id = $1 and status = 'esgotada' and (validade_ate is null or validade_ate > now())`,
        [u.rows[0].compra_id]);
      await registrarEvento('pacote_devolvido', u.rows[0].compra_id, {
        saldo_id: u.rows[0].id, agendamento_id: agendamento.id, restantes: saldoRestante(u.rows[0]),
      }, client);
    }
  }
}
