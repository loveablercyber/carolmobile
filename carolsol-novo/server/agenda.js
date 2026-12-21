// Agenda única da Carol: horários livres, criação transacional sem dupla
// reserva, remarcar/cancelar, avaliação paga e liberação do serviço final.
import { query, queryUm, transacao, getConfig, registrarEvento } from './db.js';
import { validarSelecao, montarSnapshot } from './catalogo.js';
import { slotsLivres } from './precos.js';
import { agendarLembretesDoAgendamento, cancelarLembretesDoAgendamento } from './lembretes.js';
import { consumirBeneficioTx, devolverBeneficioTx } from './beneficio.js';
import { oferecerVagaLiberada } from './espera.js';
import {
  normalizarTelefone, dataValida, dataLocalDe, somarDias, gerarToken, hashToken,
  arredondarDinheiro, ErroApi,
} from './util.js';

const LOCK_AGENDA = 727272; // advisory lock da agenda única

// Oferta à lista de espera dentro de savepoint: uma falha na espera nunca
// derruba o cancelamento/remarcação que liberou a vaga.
async function oferecerVagaSeguro(client, args) {
  await client.query('savepoint espera_oferta');
  try {
    const oferta = await oferecerVagaLiberada(client, args);
    await client.query('release savepoint espera_oferta');
    return oferta;
  } catch (err) {
    await client.query('rollback to savepoint espera_oferta').catch(() => {});
    console.error('[espera] falha ao oferecer vaga:', err.message);
    return null;
  }
}

async function ocupadosDoDia(data, client = null, ignorarAgendamentoId = null) {
  const texto = `select inicio, fim from agendamentos
     where status in ('confirmado','aguardando_sinal')
       and inicio < ($1::date + interval '1 day')::timestamptz
       and fim > ($1::date)::timestamptz
       ${ignorarAgendamentoId ? 'and id <> $2' : ''}`;
  const params = ignorarAgendamentoId ? [data, ignorarAgendamentoId] : [data];
  const r = client ? await client.query(texto, params) : await query(texto, params);
  return r.rows.map((l) => ({ inicio: new Date(l.inicio), fim: new Date(l.fim) }));
}

// Horários livres de um dia para uma duração total.
export async function horariosDisponiveis({ duracaoMin, data, ignorarAgendamentoId = null }) {
  if (!dataValida(data)) throw new ErroApi('Data inválida.');
  const config = await getConfig();
  const horizonte = Number(config.horizonte_dias) || 30;
  const hoje = dataLocalDe(new Date());
  if (data < hoje) return { data, horarios: [] };
  if (data > somarDias(hoje, horizonte)) throw new ErroApi(`Agendamos com até ${horizonte} dias de antecedência.`);
  const ocupados = await ocupadosDoDia(data, null, ignorarAgendamentoId);
  const livres = slotsLivres({ data, duracaoMin: Number(duracaoMin), ocupados, config });
  return { data, horarios: livres.map((s) => ({ hora: s.hora, inicio: s.inicio.toISOString() })) };
}

async function upsertCliente(client, nome, telefone) {
  const nomeLimpo = String(nome ?? '').trim().slice(0, 120);
  if (nomeLimpo.length < 2) throw new ErroApi('Informe seu nome.');
  const r = await client.query(
    `insert into clientes (telefone, nome) values ($1,$2)
     on conflict (telefone) do update set nome = excluded.nome, atualizado_em = now()
     returning *`, [telefone, nomeLimpo]);
  return r.rows[0];
}

// Cria o agendamento (ou a avaliação, quando o serviço exige avaliação prévia).
// O preço é recalculado no servidor; conflito é barrado por lock + constraint.
export async function criarAgendamento({
  nome, telefone: telefoneBruto, servicoId, grade = null, ajusteId = null,
  opcionais = [], inicio: inicioBruto, canal = 'site', liberacaoToken = null,
  beneficio = 'auto',
}) {
  const telefone = normalizarTelefone(telefoneBruto);
  if (!telefone) throw new ErroApi('Informe um WhatsApp válido com DDD.');
  const inicio = new Date(inicioBruto);
  if (Number.isNaN(inicio.getTime())) throw new ErroApi('Horário inválido.');

  const config = await getConfig();
  const selecao = await validarSelecao(servicoId, { grade, ajuste_id: ajusteId, opcionais });
  const { servico, calculo, sinal } = selecao;

  // Liberação pós-avaliação: valida token e abate o valor da avaliação.
  let avaliacao = null;
  let abatimento = 0;
  if (liberacaoToken) {
    avaliacao = await queryUm(
      `select * from agendamentos
       where snapshot -> 'liberacao' ->> 'token_hash' = $1 and status = 'concluido'`,
      [hashToken(liberacaoToken)]);
    if (!avaliacao) throw new ErroApi('Link de liberação inválido ou expirado. Fale com a Carol pelo WhatsApp.', 403);
    if (avaliacao.snapshot?.liberacao?.usada_em) {
      throw new ErroApi('Este link de liberação já foi usado. Fale com a Carol pelo WhatsApp.', 403);
    }
    if (avaliacao.snapshot?.liberacao?.servico_id !== servico.id) {
      throw new ErroApi('Este link de liberação é para outro serviço.', 403);
    }
    abatimento = Number(avaliacao.snapshot?.liberacao?.abatimento ?? config.avaliacao_preco) || 0;
  } else if (servico.precisa_avaliacao) {
    // Sem liberação, o que se agenda é a avaliação de 15 min (R$ 40 abatidos depois).
    return criarAgendamentoAvaliacao({ nome, telefone, servico, selecao, inicio, canal, config });
  }

  return transacao(async (client) => {
    await client.query('select pg_advisory_xact_lock($1)', [LOCK_AGENDA]);
    const cliente = await upsertCliente(client, nome, telefone);
    const data = dataLocalDe(inicio);
    const ocupados = await ocupadosDoDia(data, client);
    const livres = slotsLivres({ data, duracaoMin: calculo.duracaoMin, ocupados, config });
    if (!livres.some((s) => s.inicio.getTime() === inicio.getTime())) {
      throw new ErroApi('Esse horário não está mais disponível. Escolha outro, por favor.', 409);
    }
    // Etapa 4: benefício (crédito do plano / saldo de pacote / desconto em
    // extras) consumido na mesma transação. Crédito/saldo cobrem a base e
    // dispensam o sinal; o abatimento da avaliação incide sobre o sinal
    // restante (se o benefício já zerou o sinal, fica registrado sem uso).
    const beneficioAplicado = await consumirBeneficioTx(client, {
      clienteId: cliente.id, servico, calculo, escolha: beneficio,
    });
    const precoFinal = beneficioAplicado.totalPagar;
    const sinalBase = beneficioAplicado.sinal.valor;
    const sinalFinal = abatimento > 0 ? Math.max(0, arredondarDinheiro(sinalBase - abatimento)) : sinalBase;
    const snapshot = montarSnapshot({
      servico, calculo, sinal: { ...sinal, valor: sinalFinal }, config,
      extra: {
        ...(beneficioAplicado.snapshot ? { beneficio: beneficioAplicado.snapshot } : {}),
        ...(abatimento > 0
          ? {
              abatimento_avaliacao: abatimento, avaliacao_id: avaliacao.id,
              saldo_no_dia: arredondarDinheiro(precoFinal - sinalFinal - Math.max(0, abatimento - sinalBase)),
              ...(sinalBase === 0 ? { abatimento_nao_utilizado: abatimento } : {}),
            }
          : {}),
      },
    });
    snapshot.preco_total = precoFinal;
    let agendamento;
    try {
      const r = await client.query(
        `insert into agendamentos
           (cliente_id, servico_id, inicio, duracao_min, preco_total, sinal_valor, sinal_status, status, canal, snapshot, avaliacao_id, assinatura_credito_id, pacote_saldo_id)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning *`,
        [cliente.id, servico.id, inicio, calculo.duracaoMin, precoFinal, sinalFinal,
         sinalFinal > 0 ? 'aguardando' : 'nao_exigido',
         sinalFinal > 0 ? 'aguardando_sinal' : 'confirmado',
         canal, JSON.stringify(snapshot), avaliacao?.id ?? null,
         beneficioAplicado.creditoId, beneficioAplicado.saldoId]);
      agendamento = r.rows[0];
    } catch (err) {
      if (err.code === '23P01') throw new ErroApi('Esse horário acabou de ser reservado. Escolha outro, por favor.', 409);
      throw err;
    }
    for (const item of calculo.itensOpcionais) {
      await client.query(
        `insert into agendamento_opcionais (agendamento_id, opcional_id, nome, rotulo_ajuste, preco, duracao_min)
         values ($1,$2,$3,$4,$5,$6)`,
        [agendamento.id, item.opcional_id, item.nome, item.rotulo_ajuste, item.preco, item.duracao_min]);
    }
    if (avaliacao) {
      // Token de liberação é de uso único.
      const snapshotAvaliacao = {
        ...avaliacao.snapshot,
        liberacao: { ...avaliacao.snapshot.liberacao, usada_em: new Date().toISOString(), agendamento_final_id: agendamento.id },
      };
      await client.query('update agendamentos set snapshot = $1 where id = $2',
        [JSON.stringify(snapshotAvaliacao), avaliacao.id]);
    }
    if (agendamento.status === 'confirmado') {
      await agendarLembretesDoAgendamento(agendamento, cliente, config, client);
    }
    await registrarEvento('agendamento_criado', agendamento.id, {
      canal, servico: servico.codigo, beneficio: beneficioAplicado.tipo,
    }, client);
    return { agendamento, cliente, tipo: 'servico', beneficio: beneficioAplicado.snapshot };
  });
}

async function criarAgendamentoAvaliacao({ nome, telefone, servico, selecao, inicio, canal, config }) {
  const servicoAvaliacao = await queryUm(
    `select s.* from servicos s join categorias c on c.id = s.categoria_id
     where c.codigo = 'avaliacao' and s.ativo = true order by s.ordem limit 1`);
  if (!servicoAvaliacao) throw new ErroApi('Serviço de avaliação não configurado. Fale com a Carol.', 500);

  const precoAvaliacao = Number(config.avaliacao_preco) || 40;
  const duracaoAvaliacao = Number(config.avaliacao_duracao_min) || 15;
  const snapshot = {
    servico: { id: servicoAvaliacao.id, codigo: servicoAvaliacao.codigo, nome: servicoAvaliacao.nome },
    avaliacao_para: {
      servico_id: servico.id, servico_nome: servico.nome,
      selecao: {
        grade: selecao.grade ? { comprimento: selecao.grade.comprimento, gramas: Number(selecao.grade.gramas) } : null,
        ajuste_id: selecao.ajuste?.id ?? null,
        opcionais: selecao.calculo.itensOpcionais,
      },
      preco_estimado: selecao.calculo.precoTotal,
      duracao_estimada_min: selecao.calculo.duracaoMin,
    },
    preco_total: precoAvaliacao,
    duracao_min: duracaoAvaliacao,
    sinal: { tipo: 'fixo', valor: precoAvaliacao, exigido: true, abatido_no_servico: true },
    politica_cancelamento: config.politica_cancelamento ?? null,
  };

  return transacao(async (client) => {
    await client.query('select pg_advisory_xact_lock($1)', [LOCK_AGENDA]);
    const cliente = await upsertCliente(client, nome, telefone);
    const data = dataLocalDe(inicio);
    const ocupados = await ocupadosDoDia(data, client);
    const livres = slotsLivres({ data, duracaoMin: duracaoAvaliacao, ocupados, config });
    if (!livres.some((s) => s.inicio.getTime() === inicio.getTime())) {
      throw new ErroApi('Esse horário não está mais disponível. Escolha outro, por favor.', 409);
    }
    let agendamento;
    try {
      const r = await client.query(
        `insert into agendamentos
           (cliente_id, servico_id, inicio, duracao_min, preco_total, sinal_valor, sinal_status, status, canal, snapshot)
         values ($1,$2,$3,$4,$5,$6,'aguardando','aguardando_sinal',$7,$8) returning *`,
        [cliente.id, servicoAvaliacao.id, inicio, duracaoAvaliacao, precoAvaliacao, precoAvaliacao, canal, JSON.stringify(snapshot)]);
      agendamento = r.rows[0];
    } catch (err) {
      if (err.code === '23P01') throw new ErroApi('Esse horário acabou de ser reservado. Escolha outro, por favor.', 409);
      throw err;
    }
    await registrarEvento('avaliacao_agendada', agendamento.id, { canal, servico_final: servico.codigo }, client);
    return { agendamento, cliente, tipo: 'avaliacao' };
  });
}

// Carol aprova a avaliação: libera o serviço final com token (link direto).
// Avaliação agendada direto (sem serviço-alvo) recebe o serviço final no corpo.
export async function aprovarAvaliacao(agendamentoAvaliacaoId, servicoIdManual = null) {
  const config = await getConfig();
  return transacao(async (client) => {
    const r = await client.query('select * from agendamentos where id = $1 for update', [agendamentoAvaliacaoId]);
    const avaliacao = r.rows[0];
    if (!avaliacao) throw new ErroApi('Agendamento não encontrado.', 404);
    let alvo = avaliacao.snapshot?.avaliacao_para;
    if (!alvo) {
      if (!servicoIdManual) throw new ErroApi('Informe o serviço final liberado por esta avaliação (servico_id).');
      const servico = (await client.query('select * from servicos where id = $1 and ativo = true', [servicoIdManual])).rows[0];
      if (!servico) throw new ErroApi('Serviço final não encontrado.', 404);
      alvo = { servico_id: servico.id, servico_nome: servico.nome };
    }
    if (avaliacao.snapshot?.liberacao) throw new ErroApi('Esta avaliação já foi aprovada.');

    const token = gerarToken(24);
    const snapshot = {
      ...avaliacao.snapshot,
      avaliacao_para: avaliacao.snapshot?.avaliacao_para ?? alvo,
      liberacao: {
        servico_id: alvo.servico_id,
        token_hash: hashToken(token),
        abatimento: Number(config.avaliacao_preco) || 40,
        aprovada_em: new Date().toISOString(),
      },
    };
    await client.query(
      `update agendamentos set status = 'concluido', snapshot = $1 where id = $2`,
      [JSON.stringify(snapshot), avaliacao.id]);
    await registrarEvento('avaliacao_aprovada', avaliacao.id, { servico_id: alvo.servico_id }, client);
    const appUrl = String(process.env.APP_URL ?? '').replace(/\/$/, '');
    const link = `${appUrl}/agendar?liberacao=${token}&servico=${alvo.servico_id}`;
    return { avaliacao: { ...avaliacao, snapshot }, link, token };
  });
}

// ------------------------------------------------------------------ remarcar
export async function remarcarAgendamento({ agendamentoId, novoInicio, clienteId = null }) {
  const inicio = new Date(novoInicio);
  if (Number.isNaN(inicio.getTime())) throw new ErroApi('Novo horário inválido.');
  const config = await getConfig();
  return transacao(async (client) => {
    await client.query('select pg_advisory_xact_lock($1)', [LOCK_AGENDA]);
    const r = await client.query('select * from agendamentos where id = $1 for update', [agendamentoId]);
    const atual = r.rows[0];
    if (!atual) throw new ErroApi('Agendamento não encontrado.', 404);
    if (clienteId && atual.cliente_id !== clienteId) throw new ErroApi('Agendamento não encontrado.', 404);
    if (!['confirmado', 'aguardando_sinal'].includes(atual.status)) {
      throw new ErroApi('Este agendamento não pode mais ser remarcado.');
    }
    const data = dataLocalDe(inicio);
    const ocupados = await ocupadosDoDia(data, client, atual.id);
    const livres = slotsLivres({ data, duracaoMin: atual.duracao_min, ocupados, config });
    if (!livres.some((s) => s.inicio.getTime() === inicio.getTime())) {
      throw new ErroApi('Esse horário não está disponível. Escolha outro, por favor.', 409);
    }
    let atualizado;
    try {
      const u = await client.query(
        'update agendamentos set inicio = $1 where id = $2 returning *', [inicio, atual.id]);
      atualizado = u.rows[0];
    } catch (err) {
      if (err.code === '23P01') throw new ErroApi('Esse horário acabou de ser reservado. Escolha outro, por favor.', 409);
      throw err;
    }
    await cancelarLembretesDoAgendamento(atual.id, client);
    const cliente = (await client.query('select * from clientes where id = $1', [atual.cliente_id])).rows[0];
    if (atualizado.status === 'confirmado') {
      await agendarLembretesDoAgendamento(atualizado, cliente, config, client);
    }
    await registrarEvento('agendamento_remarcado', atual.id, { de: atual.inicio, para: inicio }, client);
    // Etapa 4: o horário antigo liberado é oferecido à lista de espera.
    const oferta = await oferecerVagaSeguro(client, {
      agendamentoLiberado: atual, inicioLiberado: atual.inicio,
      duracaoLiberadaMin: atual.duracao_min, config,
    });
    return { agendamento: atualizado, cliente, oferta_espera: oferta };
  });
}

// ------------------------------------------------------------------ cancelar
export async function cancelarAgendamento({ agendamentoId, clienteId = null, origem = 'cliente' }) {
  return transacao(async (client) => {
    const r = await client.query('select * from agendamentos where id = $1 for update', [agendamentoId]);
    const atual = r.rows[0];
    if (!atual) throw new ErroApi('Agendamento não encontrado.', 404);
    if (clienteId && atual.cliente_id !== clienteId) throw new ErroApi('Agendamento não encontrado.', 404);
    if (!['confirmado', 'aguardando_sinal'].includes(atual.status)) {
      throw new ErroApi('Este agendamento já não está ativo.');
    }
    const horasAntes = (new Date(atual.inicio).getTime() - Date.now()) / 3600000;
    const sinalPago = ['pago', 'simulado_pago'].includes(atual.sinal_status);
    const destinoSinal = !sinalPago ? 'sem_sinal_pago' : horasAntes >= 24 ? 'credito_proximo_agendamento' : 'retido_politica';
    const u = await client.query(
      `update agendamentos set status = 'cancelado' where id = $1 returning *`, [atual.id]);
    await cancelarLembretesDoAgendamento(atual.id, client);
    // Etapa 4: cancelar devolve crédito/saldo consumidos e oferece a vaga
    // liberada à lista de espera (oferta de 2h, mensagem registrada).
    await devolverBeneficioTx(client, atual);
    await registrarEvento('agendamento_cancelado', atual.id, { origem, horas_antes: Math.round(horasAntes), destino_sinal: destinoSinal }, client);
    const config = await getConfig();
    const oferta = await oferecerVagaSeguro(client, {
      agendamentoLiberado: atual, inicioLiberado: atual.inicio,
      duracaoLiberadaMin: atual.duracao_min, config,
    });
    const cliente = (await client.query('select * from clientes where id = $1', [atual.cliente_id])).rows[0];
    return { agendamento: u.rows[0], cliente, destinoSinal, oferta_espera: oferta };
  });
}

export async function buscarAgendamento(id) {
  return queryUm('select * from agendamentos where id = $1', [id]);
}
