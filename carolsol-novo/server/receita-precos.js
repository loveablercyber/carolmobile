// Motor puro da receita do salão (Etapa 4): benefício no agendamento,
// ciclo da assinatura, saldo de pacote e compatibilidade da lista de espera.
// O servidor é a fonte da verdade — nada aqui confia em preço do cliente.
// Componentes sempre somam exatamente ao total (base + extras − desconto
// − cobertura = total a pagar no dia).
import { arredondarDinheiro, dataLocalDe, somarDias, horaLocalDe, minutosDeHora, ErroApi } from './util.js';

export const CICLO_DIAS = 30; // ciclo mensal da assinatura

// Aplica o benefício ao cálculo do servidor (calcularPrecoTempo).
// beneficio: {tipo:'assinatura_credito'|'pacote'|'assinatura_desconto'|null,
//             descontoExtrasPct} — crédito/pacote cobrem o preço-base;
// o desconto do plano incide só nos extras (opcionais), nunca na base avulsa.
export function aplicarBeneficio(calculo, beneficio = {}) {
  const base = arredondarDinheiro(calculo.detalheBase.preco);
  const extrasBruto = arredondarDinheiro(
    calculo.itensOpcionais.reduce((acc, i) => acc + Number(i.preco), 0));
  const pct = Math.min(90, Math.max(0, Number(beneficio.descontoExtrasPct) || 0));
  const descontoExtras = pct > 0
    ? arredondarDinheiro((extrasBruto * pct) / 100) : 0;
  const cobreBase = beneficio.tipo === 'assinatura_credito' || beneficio.tipo === 'pacote';
  const cobertura = cobreBase ? base : 0;
  const totalPagar = arredondarDinheiro(base + extrasBruto - descontoExtras - cobertura);
  return {
    precoCatalogo: arredondarDinheiro(base + extrasBruto),
    totalPagar,
    componentes: {
      base,
      extras_bruto: extrasBruto,
      desconto_extras: descontoExtras,
      desconto_extras_pct: pct,
      cobertura_beneficio: cobertura,
      total: totalPagar,
    },
    cobreBase,
    semSinal: cobreBase,
  };
}

// Créditos restantes de uma linha de assinatura_creditos.
export function creditosRestantes(linha) {
  return Math.max(0, Number(linha.quantidade_total) - Number(linha.quantidade_usada));
}

// Saldo restante de uma linha de pacote_saldos.
export function saldoRestante(linha) {
  return Math.max(0, Number(linha.quantidade_total) - Number(linha.quantidade_usada));
}

// Pacote compra esgotada quando todos os saldos zeraram.
export function pacoteEsgotado(saldos) {
  return saldos.length > 0 && saldos.every((s) => saldoRestante(s) === 0);
}

// Próximo ciclo a partir de uma data local (AAAA-MM-DD): +30 dias.
export function proximoCiclo(inicioISO) {
  const fim = somarDias(inicioISO, CICLO_DIAS);
  return { ciclo_inicio: inicioISO, ciclo_ref: inicioISO, proximo_ciclo: fim };
}

// Referência do ciclo vigente de uma assinatura (pela data de início).
// O pg devolve colunas `date` como Date (meia-noite UTC): normaliza p/ AAAA-MM-DD.
export function cicloRefDe(assinatura) {
  const v = assinatura?.ciclo_inicio;
  if (!v) return null;
  if (v instanceof Date) {
    return `${v.getUTCFullYear()}-${String(v.getUTCMonth() + 1).padStart(2, '0')}-${String(v.getUTCDate()).padStart(2, '0')}`;
  }
  return String(v).slice(0, 10);
}

// Assinatura vigente para benefícios: ativa e dentro do ciclo pago.
// Pausada/cancelada/inadimplente/aguardando não dão benefício.
export function assinaturaVigente(assinatura, agora = new Date()) {
  if (!assinatura || assinatura.status !== 'ativa') return false;
  if (!assinatura.proximo_vencimento) return true;
  return new Date(assinatura.proximo_vencimento).getTime() > agora.getTime();
}

// Período do dia de um instante local: manha (<12h) · tarde (12–17h) · noite (≥17h).
export function periodoDe(instante) {
  const minutos = minutosDeHora(horaLocalDe(instante));
  if (minutos == null) return 'qualquer';
  if (minutos < 12 * 60) return 'manha';
  if (minutos < 17 * 60) return 'tarde';
  return 'noite';
}

export function periodoCompativel(preferencia, instante) {
  if (!preferencia || preferencia === 'qualquer') return true;
  return periodoDe(instante) === preferencia;
}

// Compatibilidade da vaga liberada com uma entrada da lista de espera:
// duração cabe no intervalo liberado, período bate e a data (se pedida) bate.
export function vagaCompativel({ espera, duracaoNecessariaMin, inicioLiberado, duracaoLiberadaMin }) {
  if (!(Number(duracaoNecessariaMin) > 0)) return false;
  if (Number(duracaoNecessariaMin) > Number(duracaoLiberadaMin)) return false;
  if (!periodoCompativel(espera.periodo_preferencia, inicioLiberado)) return false;
  if (espera.data_preferencia) {
    const desejada = String(espera.data_preferencia).slice(0, 10);
    if (dataLocalDe(inicioLiberado) !== desejada) return false;
  }
  return true;
}

// Valida plano (nome/mensalidade/inclusos) — usado no Admin e no seed.
export function validarPlano(corpo) {
  const nome = String(corpo.nome ?? '').trim().slice(0, 120);
  if (!nome) throw new ErroApi('Informe o nome do plano.');
  const mensalidade = Number(corpo.mensalidade);
  if (!Number.isFinite(mensalidade) || mensalidade < 0) throw new ErroApi('Informe uma mensalidade válida.');
  const desconto = Number(corpo.desconto_extras_pct ?? 0);
  if (!Number.isFinite(desconto) || desconto < 0 || desconto > 90) {
    throw new ErroApi('Desconto em extras entre 0% e 90%.');
  }
  const inclusos = Array.isArray(corpo.inclusos) ? corpo.inclusos : [];
  const vistos = new Set();
  const inclusosValidos = [];
  for (const item of inclusos) {
    const servicoId = item?.servico_id ?? item?.servicoId;
    const qtd = Number(item?.quantidade_mes ?? item?.quantidade ?? 1);
    if (!servicoId || vistos.has(servicoId)) continue;
    if (!Number.isInteger(qtd) || qtd < 1 || qtd > 30) {
      throw new ErroApi('Quantidade mensal de cada serviço incluso: de 1 a 30.');
    }
    vistos.add(servicoId);
    inclusosValidos.push({ servico_id: servicoId, quantidade_mes: qtd });
  }
  if (!inclusosValidos.length) throw new ErroApi('O plano precisa de ao menos um serviço incluso.');
  return {
    nome,
    descricao: String(corpo.descricao ?? '').trim().slice(0, 1000) || null,
    mensalidade: arredondarDinheiro(mensalidade),
    desconto_extras_pct: desconto,
    ativo: corpo.ativo !== false,
    ordem: Number(corpo.ordem) || 0,
    inclusos: inclusosValidos,
  };
}

// Valida pacote fechado (nome/preço/itens/validade).
export function validarPacote(corpo) {
  const nome = String(corpo.nome ?? '').trim().slice(0, 120);
  if (!nome) throw new ErroApi('Informe o nome do pacote.');
  const preco = Number(corpo.preco_fechado ?? corpo.preco);
  if (!Number.isFinite(preco) || preco < 0) throw new ErroApi('Informe um preço fechado válido.');
  const validade = Number(corpo.validade_dias ?? 180);
  if (!Number.isInteger(validade) || validade < 1 || validade > 1095) {
    throw new ErroApi('Validade do pacote: de 1 a 1095 dias.');
  }
  const itens = Array.isArray(corpo.itens) ? corpo.itens : [];
  const vistos = new Set();
  const itensValidos = [];
  for (const item of itens) {
    const servicoId = item?.servico_id ?? item?.servicoId;
    const qtd = Number(item?.quantidade ?? 1);
    if (!servicoId || vistos.has(servicoId)) continue;
    if (!Number.isInteger(qtd) || qtd < 1 || qtd > 50) {
      throw new ErroApi('Quantidade de cada serviço do pacote: de 1 a 50.');
    }
    vistos.add(servicoId);
    itensValidos.push({ servico_id: servicoId, quantidade: qtd });
  }
  if (!itensValidos.length) throw new ErroApi('O pacote precisa de ao menos um serviço.');
  return {
    nome,
    descricao: String(corpo.descricao ?? '').trim().slice(0, 1000) || null,
    preco_fechado: arredondarDinheiro(preco),
    validade_dias: validade,
    ativo: corpo.ativo !== false,
    ordem: Number(corpo.ordem) || 0,
    itens: itensValidos,
  };
}

// Economia do pacote x avulso (exibição honesta: só com preços-base conhecidos).
export function economiaPacote(itensComPrecoBase, precoFechado) {
  const avulso = itensComPrecoBase.reduce(
    (acc, i) => acc + Number(i.preco_base ?? 0) * Number(i.quantidade), 0);
  const economia = arredondarDinheiro(avulso - Number(precoFechado));
  return { preco_avulso: arredondarDinheiro(avulso), economia: Math.max(0, economia) };
}

export const ROTULOS_ASSINATURA = {
  aguardando_pagamento: 'Aguardando pagamento',
  ativa: 'Ativa',
  pausada: 'Pausada',
  cancelada: 'Cancelada',
  inadimplente: 'Inadimplente (benefícios pausados)',
};

export const ROTULOS_PACOTE_COMPRA = {
  aguardando_pagamento: 'Aguardando pagamento',
  ativa: 'Ativo',
  esgotada: 'Esgotado',
  expirada: 'Expirado',
  cancelada: 'Cancelado',
};
