// Motor puro de preços da Loja Sol Hair Closet (Etapa 2).
// O servidor é a fonte da verdade: o cliente nunca define preço.
// Todas as funções são puras (sem banco) e testáveis isoladamente.
import { arredondarDinheiro, ErroApi } from './util.js';

export const CONFIG_LOJA_PADRAO = {
  loja_frete_fixo: 20,
  loja_frete_gratis_acima: 299,
  loja_pix_desconto_pct: 5,
  loja_importacao_imposto_pct: 20,
  loja_importacao_taxa_pct: 5,
  loja_importacao_margem_pct: 40,
};

export function configLoja(config = {}) {
  const num = (chave) => {
    const v = Number(config[chave]);
    return Number.isFinite(v) && v >= 0 ? v : CONFIG_LOJA_PADRAO[chave];
  };
  return {
    freteFixo: num('loja_frete_fixo'),
    freteGratisAcima: num('loja_frete_gratis_acima'),
    pixDescontoPct: num('loja_pix_desconto_pct'),
    importacaoImpostoPct: num('loja_importacao_imposto_pct'),
    importacaoTaxaPct: num('loja_importacao_taxa_pct'),
    importacaoMargemPct: num('loja_importacao_margem_pct'),
  };
}

// ------------------------------------------------------------------ importado
// Preço final AliExpress = custo + frete + imposto + taxa de pagamento + margem.
// Imposto incide sobre (custo+frete); taxa sobre o subtotal com imposto;
// margem sobre o subtotal com taxa. Cada componente é arredondado em centavos
// e a margem absorve o resíduo de arredondamento, de modo que a soma dos
// componentes é EXATAMENTE o preço final.
export function calcularPrecoImportado({ custo, frete = 0, impostoPct, taxaPct, margemPct } = {}) {
  const c = Number(custo);
  const f = Number(frete) || 0;
  if (!Number.isFinite(c) || c < 0) throw new ErroApi('Custo do produto importado inválido.');
  if (!Number.isFinite(f) || f < 0) throw new ErroApi('Frete do produto importado inválido.');
  const impPct = Number(impostoPct);
  const txPct = Number(taxaPct);
  const mgPct = Number(margemPct);
  for (const [nome, v] of [['imposto', impPct], ['taxa de pagamento', txPct], ['margem', mgPct]]) {
    if (!Number.isFinite(v) || v < 0 || v > 1000) throw new ErroApi(`Percentual de ${nome} inválido.`);
  }
  const custoR = arredondarDinheiro(c);
  const freteR = arredondarDinheiro(f);
  const base = custoR + freteR;
  const imposto = arredondarDinheiro((base * impPct) / 100);
  const subtotalComImposto = base + imposto;
  const taxaPagamento = arredondarDinheiro((subtotalComImposto * txPct) / 100);
  const subtotalComTaxa = subtotalComImposto + taxaPagamento;
  const totalBruto = subtotalComTaxa * (1 + mgPct / 100);
  const precoFinal = arredondarDinheiro(totalBruto);
  // Margem fecha a conta: componentes somam exatamente o preço final.
  const margem = arredondarDinheiro(precoFinal - subtotalComTaxa);
  return {
    custo: custoR,
    frete: freteR,
    imposto,
    taxa_pagamento: taxaPagamento,
    margem,
    preco_final: precoFinal,
    percentuais: { imposto_pct: impPct, taxa_pagamento_pct: txPct, margem_pct: mgPct },
  };
}

// ------------------------------------------------------------------------ Pix
// Pix com desconto (padrão −5%, como na loja atual) sobre o total de produtos.
export function precoPix(totalProdutos, pct = 5) {
  const total = arredondarDinheiro(Number(totalProdutos) || 0);
  const desconto = arredondarDinheiro((total * Number(pct)) / 100);
  return { desconto, valor_pix: arredondarDinheiro(total - desconto), pct: Number(pct) };
}

// --------------------------------------------------------------------- cupons
// Valida e calcula o desconto do cupom. Lança ErroApi com mensagem clara
// quando o cupom não pode ser usado. `agora` é injetável para testes.
export function aplicarCupom({ subtotal, cupom, agora = new Date() } = {}) {
  if (!cupom) return { desconto: 0, cupom: null };
  const base = arredondarDinheiro(Number(subtotal) || 0);
  if (cupom.ativo === false) throw new ErroApi('Este cupom não está ativo.');
  if (cupom.validade && new Date(cupom.validade) < agora) throw new ErroApi('Este cupom já venceu.');
  if (cupom.usos_max != null && Number(cupom.usos) >= Number(cupom.usos_max)) {
    throw new ErroApi('Este cupom já atingiu o limite de usos.');
  }
  const minimo = Number(cupom.minimo) || 0;
  if (base < minimo) {
    throw new ErroApi(`Este cupom vale para compras a partir de ${minimo.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}.`);
  }
  let desconto;
  if (cupom.tipo === 'percentual') {
    desconto = arredondarDinheiro((base * Number(cupom.valor)) / 100);
  } else {
    desconto = arredondarDinheiro(Number(cupom.valor));
  }
  desconto = Math.min(desconto, base);
  return { desconto: arredondarDinheiro(desconto), cupom };
}

// ---------------------------------------------------------------------- frete
// Regra simples e configurável:
// - subtotal (após cupom) >= limite → frete grátis;
// - pedido só com importados → frete incluso no preço (prazo internacional);
// - demais casos → frete fixo configurado.
export function calcularFrete({ subtotalAposCupom, origens = [], config } = {}) {
  const cfg = configLoja(config ?? {});
  const base = arredondarDinheiro(Number(subtotalAposCupom) || 0);
  if (base >= cfg.freteGratisAcima && cfg.freteGratisAcima > 0) {
    return { frete: 0, gratis: true, motivo: 'gratis_acima_do_minimo', limite: cfg.freteGratisAcima };
  }
  const temFisico = origens.some((o) => o !== 'aliexpress');
  if (origens.length && !temFisico) {
    return { frete: 0, gratis: true, motivo: 'importado_frete_incluso', limite: cfg.freteGratisAcima };
  }
  return { frete: arredondarDinheiro(cfg.freteFixo), gratis: false, motivo: 'fixo', limite: cfg.freteGratisAcima };
}

// ---------------------------------------------------------- preço do produto
// Preço unitário vigente: atacado (só profissional + quantidade mínima) >
// preço da variante > preço promocional > preço cheio.
export function precoUnitario({ produto, variante = null, profissional = false, quantidade = 1 } = {}) {
  if (!produto) throw new ErroApi('Produto inválido.');
  const qtd = Math.max(1, Number(quantidade) || 1);
  if (
    profissional &&
    produto.atacado_preco != null &&
    produto.atacado_qtd_min != null &&
    qtd >= Number(produto.atacado_qtd_min)
  ) {
    return { preco: arredondarDinheiro(Number(produto.atacado_preco)), atacado_aplicado: true, fonte: 'atacado' };
  }
  if (variante && variante.preco != null) {
    return { preco: arredondarDinheiro(Number(variante.preco)), atacado_aplicado: false, fonte: 'variante' };
  }
  if (produto.preco_promocional != null) {
    return { preco: arredondarDinheiro(Number(produto.preco_promocional)), atacado_aplicado: false, fonte: 'promocional' };
  }
  return { preco: arredondarDinheiro(Number(produto.preco)), atacado_aplicado: false, fonte: 'cheio' };
}

// Estoque disponível: importado é sob encomenda (sem limite local);
// físico usa o estoque da variante (ou do produto, quando sem variantes).
export function estoqueDisponivel({ produto, variante = null } = {}) {
  if (!produto) return 0;
  if (produto.origem === 'aliexpress') return Infinity;
  if (variante) return Math.max(0, Number(variante.estoque) || 0);
  return Math.max(0, Number(produto.estoque) || 0);
}

// -------------------------------------------------------------- total do pedido
// itens: [{precoUnitario, quantidade, origem}]
// Total = subtotal − desconto do cupom − desconto Pix + frete.
// Os componentes retornados somam exatamente o total.
export function calcularTotalPedido({ itens = [], cupom = null, pagamentoPix = true, config, agora = new Date() } = {}) {
  const cfg = configLoja(config ?? {});
  if (!itens.length) throw new ErroApi('Sua sacola está vazia.');
  let subtotal = 0;
  for (const item of itens) {
    const preco = Number(item.precoUnitario);
    const qtd = Number(item.quantidade);
    if (!Number.isFinite(preco) || preco < 0) throw new ErroApi('Preço de item inválido na sacola.');
    if (!Number.isInteger(qtd) || qtd < 1 || qtd > 99) throw new ErroApi('Quantidade inválida na sacola (1 a 99 por item).');
    subtotal += arredondarDinheiro(preco * qtd);
  }
  subtotal = arredondarDinheiro(subtotal);
  const { desconto: descontoCupom } = aplicarCupom({ subtotal, cupom, agora });
  const baseAposCupom = arredondarDinheiro(subtotal - descontoCupom);
  const pix = pagamentoPix ? precoPix(baseAposCupom, cfg.pixDescontoPct) : { desconto: 0, valor_pix: baseAposCupom, pct: 0 };
  const freteInfo = calcularFrete({
    subtotalAposCupom: baseAposCupom,
    origens: itens.map((i) => i.origem ?? 'fisico'),
    config,
  });
  const total = arredondarDinheiro(baseAposCupom - pix.desconto + freteInfo.frete);
  return {
    subtotal,
    desconto_cupom: descontoCupom,
    desconto_pix: pix.desconto,
    pix_pct: pix.pct,
    frete: freteInfo.frete,
    frete_gratis: freteInfo.gratis,
    frete_motivo: freteInfo.motivo,
    frete_gratis_acima: freteInfo.limite,
    total,
    componentes: [
      { rotulo: 'Produtos', valor: subtotal },
      ...(descontoCupom > 0 ? [{ rotulo: 'Cupom', valor: -descontoCupom }] : []),
      ...(pix.desconto > 0 ? [{ rotulo: `Pix −${pix.pct}%`, valor: -pix.desconto }] : []),
      { rotulo: freteInfo.gratis ? 'Frete grátis' : 'Frete', valor: freteInfo.frete },
      { rotulo: 'Total', valor: total },
    ],
  };
}

// ---------------------------------------------------------- máquina de status
export const ORDEM_STATUS_PEDIDO = [
  'novo', 'aguardando_pagamento', 'pago', 'preparando', 'enviado', 'entregue',
];

export const ROTULOS_STATUS_PEDIDO = {
  novo: 'Novo',
  aguardando_pagamento: 'Aguardando pagamento',
  pago: 'Pago',
  preparando: 'Preparando',
  enviado: 'Enviado',
  entregue: 'Entregue',
  cancelado: 'Cancelado',
};

// Trava de etapa: só avança um passo por vez na ordem; cancelar é permitido
// antes do envio (novo/aguardando/pago/preparando). Nunca volta etapa.
export function transicaoPedidoValida(atual, novo) {
  if (atual === novo) return false;
  if (novo === 'cancelado') {
    return ['novo', 'aguardando_pagamento', 'pago', 'preparando'].includes(atual);
  }
  const i = ORDEM_STATUS_PEDIDO.indexOf(atual);
  const j = ORDEM_STATUS_PEDIDO.indexOf(novo);
  if (i < 0 || j < 0) return false;
  return j === i + 1;
}

export function proximoStatusPedido(atual) {
  const i = ORDEM_STATUS_PEDIDO.indexOf(atual);
  return i >= 0 && i < ORDEM_STATUS_PEDIDO.length - 1 ? ORDEM_STATUS_PEDIDO[i + 1] : null;
}

// ------------------------------------------------------------------ endereço
export function validarEndereco(bruto = {}) {
  const cep = String(bruto.cep ?? '').replace(/\D/g, '');
  const endereco = {
    rotulo: String(bruto.rotulo ?? '').trim().slice(0, 60) || null,
    destinatario: String(bruto.destinatario ?? '').trim().slice(0, 120),
    cep,
    rua: String(bruto.rua ?? '').trim().slice(0, 160),
    numero: String(bruto.numero ?? '').trim().slice(0, 20),
    complemento: String(bruto.complemento ?? '').trim().slice(0, 80) || null,
    bairro: String(bruto.bairro ?? '').trim().slice(0, 80),
    cidade: String(bruto.cidade ?? '').trim().slice(0, 80),
    estado: String(bruto.estado ?? '').trim().toUpperCase().slice(0, 2),
  };
  if (endereco.destinatario.length < 2) throw new ErroApi('Informe o nome de quem recebe o pedido.');
  if (cep.length !== 8) throw new ErroApi('Informe um CEP válido com 8 dígitos.');
  if (!endereco.rua) throw new ErroApi('Informe a rua/avenida do endereço.');
  if (!endereco.numero) throw new ErroApi('Informe o número do endereço.');
  if (!endereco.bairro) throw new ErroApi('Informe o bairro.');
  if (!endereco.cidade) throw new ErroApi('Informe a cidade.');
  if (!/^[A-Z]{2}$/.test(endereco.estado)) throw new ErroApi('Informe a UF com 2 letras (ex.: SP).');
  return endereco;
}

export function formatarCep(cep) {
  const d = String(cep ?? '').replace(/\D/g, '');
  return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : String(cep ?? '');
}

// Slug seguro a partir de um nome (sem acentos, minúsculo, com hífens).
export function slugDe(texto, reserva = 'produto') {
  const base = String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
  return base || reserva;
}
