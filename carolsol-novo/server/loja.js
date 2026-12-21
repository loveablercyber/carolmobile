// Loja Sol Hair Closet (Etapa 2): catálogo, sacola validada no servidor,
// checkout com Pix simulado, pedidos, estoque, cupons, favoritos, endereços,
// recompra, atacado para profissionais e importação AliExpress com revisão.
//
// Regras centrais:
// - O servidor recalcula TODOS os preços (server/loja-precos.js).
// - Dados do fornecedor (link/número/custo/margem) NUNCA vão à API pública:
//   a serialização pública usa lista fechada de campos.
// - Estoque físico é reservado na criação do pedido (movimento 'reserva'),
//   confirmado no pagamento e liberado no cancelamento ('liberacao').
// - Importado (AliExpress) é sob encomenda: sem estoque local, frete incluso
//   no preço e prazo internacional exibido com honestidade.
// - Pagamento real da loja ainda não está ativado: em PAYMENTS_MODE=simulado
//   o Pix é fictício e confirmado pelo botão de teste; em modo sumup o
//   checkout da loja responde que o pagamento real aguarda ativação.
import { query, queryUm, transacao, getConfig, registrarEvento } from './db.js';
import { exigirAdmin, exigirCliente, clienteDaRequisicao } from './auth.js';
import { modoPagamentos, pixSimuladoTexto } from './pagamentos.js';
import {
  arredondarDinheiro, normalizarTelefone, ErroApi,
} from './util.js';
import {
  configLoja, calcularPrecoImportado, precoPix, calcularTotalPedido,
  precoUnitario, estoqueDisponivel, transicaoPedidoValida, proximoStatusPedido,
  ROTULOS_STATUS_PEDIDO, validarEndereco, formatarCep, slugDe,
} from './loja-precos.js';

// ------------------------------------------------------------- serialização
// Lista FECHADA de campos públicos. Fornecedor/custo/margem jamais entram.
export function serializarProdutoPublico(produto, variantes = [], { profissional = false, config } = {}) {
  const cfg = configLoja(config ?? {});
  const fotos = Array.isArray(produto.fotos) ? produto.fotos : [];
  const variantesPublicas = variantes
    .filter((v) => v.ativo !== false)
    .map((v) => {
      const preco = precoUnitario({ produto, variante: v, profissional, quantidade: 1 });
      const estoque = estoqueDisponivel({ produto, variante: v });
      return {
        id: v.id,
        nome: v.nome,
        preco: preco.preco,
        preco_pix: precoPix(preco.preco, cfg.pixDescontoPct).valor_pix,
        estoque: estoque === Infinity ? null : estoque,
        disponivel: estoque > 0,
        sob_encomenda: produto.origem === 'aliexpress',
      };
    });
  const precos = variantesPublicas.length
    ? variantesPublicas.map((v) => v.preco)
    : [precoUnitario({ produto, profissional, quantidade: 1 }).preco];
  const precoMin = Math.min(...precos);
  const estoqueProduto = estoqueDisponivel({ produto });
  const disponivel = variantesPublicas.length
    ? variantesPublicas.some((v) => v.disponivel)
    : estoqueProduto > 0;
  const publico = {
    id: produto.id,
    slug: produto.slug,
    nome: produto.nome,
    descricao: produto.descricao ?? null,
    categoria_id: produto.categoria_id ?? null,
    categoria_nome: produto.categoria_nome ?? null,
    categoria_slug: produto.categoria_slug ?? null,
    fotos,
    foto: fotos[0] ?? null,
    preco: arredondarDinheiro(Number(produto.preco)),
    preco_promocional: produto.preco_promocional == null ? null : arredondarDinheiro(Number(produto.preco_promocional)),
    preco_a_partir_de: precoMin,
    preco_pix: precoPix(precoMin, cfg.pixDescontoPct).valor_pix,
    pix_desconto_pct: cfg.pixDescontoPct,
    origem: produto.origem,
    importado: produto.origem === 'aliexpress',
    selo_importado: produto.origem === 'aliexpress'
      ? `Importado · entrega em ${produto.prazo_entrega_dias_min ?? 15} a ${produto.prazo_entrega_dias_max ?? 25} dias`
      : null,
    prazo_entrega: {
      min_dias: produto.prazo_entrega_dias_min ?? (produto.origem === 'aliexpress' ? 15 : 2),
      max_dias: produto.prazo_entrega_dias_max ?? (produto.origem === 'aliexpress' ? 25 : 5),
    },
    destaque: produto.destaque === true,
    status: produto.status,
    disponivel,
    estoque: produto.origem === 'aliexpress' ? null : estoqueProduto,
    variantes: variantesPublicas,
  };
  // Atacado só aparece para cliente marcada como profissional.
  if (profissional && produto.atacado_preco != null && produto.atacado_qtd_min != null) {
    publico.atacado = {
      preco: arredondarDinheiro(Number(produto.atacado_preco)),
      qtd_minima: Number(produto.atacado_qtd_min),
    };
  }
  return publico;
}

export function serializarPedidoPublico(pedido, itens = []) {
  return {
    id: pedido.id,
    numero: pedido.numero,
    status: pedido.status,
    status_rotulo: ROTULOS_STATUS_PEDIDO[pedido.status] ?? pedido.status,
    subtotal: Number(pedido.subtotal),
    frete: Number(pedido.frete),
    desconto_cupom: Number(pedido.desconto_cupom),
    desconto_pix: Number(pedido.desconto_pix),
    total: Number(pedido.total),
    cupom_codigo: pedido.cupom_codigo ?? null,
    pagamento_status: pedido.pagamento_status,
    pix_copia_cola: pedido.pagamento_status === 'pendente' ? pedido.pix_copia_cola : null,
    ambiente_teste: pedido.pagamento_status !== 'pago',
    endereco: pedido.endereco ?? {},
    rastreio: pedido.rastreio ?? null,
    itens: itens.map((i) => ({
      produto_id: i.produto_id, variante_id: i.variante_id,
      nome: i.nome_snapshot, variante: i.variante_nome,
      preco_unitario: Number(i.preco_unitario), quantidade: i.quantidade,
      subtotal: Number(i.subtotal), origem: i.origem,
      atacado_aplicado: i.atacado_aplicado === true,
    })),
    pago_em: pedido.pago_em ?? null,
    criado_em: pedido.criado_em,
    atualizado_em: pedido.atualizado_em,
  };
}

async function variantesDeProdutos(ids) {
  if (!ids.length) return new Map();
  const r = await query(
    'select * from loja_variantes where produto_id = any($1) order by ordem, nome', [ids]);
  const mapa = new Map();
  for (const v of r.rows) {
    if (!mapa.has(v.produto_id)) mapa.set(v.produto_id, []);
    mapa.get(v.produto_id).push(v);
  }
  return mapa;
}

async function clienteOpcional(req) {
  try { return await clienteDaRequisicao(req); } catch { return null; }
}

// -------------------------------------------------------------- API pública
export async function listarCategoriasLoja() {
  const categorias = (await query(
    'select * from loja_categorias where ativo = true order by ordem, nome')).rows;
  return {
    categorias: categorias.map((c) => ({
      id: c.id, slug: c.slug, nome: c.nome, descricao: c.descricao, foto_url: c.foto_url,
    })),
  };
}

export async function listarProdutosLoja(req, { busca = '', categoria = '' } = {}) {
  const cliente = await clienteOpcional(req);
  const profissional = cliente?.profissional === true;
  const config = await getConfig();
  const params = [];
  let sql = `
    select p.*, c.nome as categoria_nome, c.slug as categoria_slug
    from loja_produtos p
    left join loja_categorias c on c.id = p.categoria_id
    where p.status = 'ativo'`;
  if (categoria) {
    params.push(String(categoria));
    sql += ` and c.slug = $${params.length}`;
  }
  if (busca) {
    params.push(`%${String(busca).replace(/[%_]/g, '').slice(0, 80)}%`);
    sql += ` and (p.nome ilike $${params.length} or p.descricao ilike $${params.length})`;
  }
  sql += ' order by p.destaque desc, p.ordem, p.nome limit 200';
  const produtos = (await query(sql, params)).rows;
  const variantes = await variantesDeProdutos(produtos.map((p) => p.id));
  const publicos = produtos
    .map((p) => serializarProdutoPublico(p, variantes.get(p.id) ?? [], { profissional, config }))
    // Físico sem estoque sai da vitrine; importado (sob encomenda) fica.
    .filter((p) => p.disponivel || p.importado);
  return {
    produtos: publicos,
    profissional,
    pix_desconto_pct: configLoja(config).pixDescontoPct,
    frete_gratis_acima: configLoja(config).freteGratisAcima,
  };
}

export async function buscarProdutoLoja(req, slug) {
  const cliente = await clienteOpcional(req);
  const produto = await queryUm(
    `select p.*, c.nome as categoria_nome, c.slug as categoria_slug
     from loja_produtos p left join loja_categorias c on c.id = p.categoria_id
     where p.slug = $1 and p.status = 'ativo'`, [String(slug)]);
  if (!produto) throw new ErroApi('Produto não encontrado.', 404);
  const variantes = await variantesDeProdutos([produto.id]);
  const config = await getConfig();
  const publico = serializarProdutoPublico(produto, variantes.get(produto.id) ?? [], {
    profissional: cliente?.profissional === true, config,
  });
  if (!publico.disponivel && !publico.importado) throw new ErroApi('Este produto está esgotado no momento.', 404);
  const favoritos = cliente
    ? (await query('select produto_id from loja_favoritos where cliente_id = $1', [cliente.id])).rows.map((f) => f.produto_id)
    : [];
  return { produto: { ...publico, favorito: favoritos.includes(produto.id) } };
}

// Valida a sacola (localStorage) contra o banco e recalcula tudo.
// itens: [{produto_id, variante_id?, quantidade}]
export async function validarSacola({ itens, cupomCodigo = null, cliente = null, client = null }) {
  const executar = client ? (t, p) => client.query(t, p) : query;
  if (!Array.isArray(itens) || !itens.length) throw new ErroApi('Sua sacola está vazia.');
  if (itens.length > 50) throw new ErroApi('Sacola muito grande. Divida o pedido, por favor.');
  const config = await getConfig();
  const profissional = cliente?.profissional === true;
  const linhas = [];
  const problemas = [];

  for (const item of itens) {
    const produtoId = item?.produto_id ?? item?.produtoId;
    const varianteId = item?.variante_id ?? item?.varianteId ?? null;
    const quantidade = Number(item?.quantidade);
    if (!produtoId || !Number.isInteger(quantidade) || quantidade < 1 || quantidade > 99) {
      problemas.push('Um item da sacola está inválido e foi ignorado.');
      continue;
    }
    const produto = (await executar(
      `select p.*, c.nome as categoria_nome, c.slug as categoria_slug
       from loja_produtos p left join loja_categorias c on c.id = p.categoria_id
       where p.id = $1`, [produtoId])).rows[0];
    if (!produto || produto.status !== 'ativo') {
      problemas.push('Um produto da sacola não está mais disponível.');
      continue;
    }
    let variante = null;
    if (varianteId) {
      variante = (await executar(
        'select * from loja_variantes where id = $1 and produto_id = $2', [varianteId, produto.id])).rows[0] ?? null;
      if (!variante || variante.ativo === false) {
        problemas.push(`A opção escolhida de "${produto.nome}" não está mais disponível.`);
        continue;
      }
    } else {
      const variantes = (await executar(
        'select * from loja_variantes where produto_id = $1 and ativo = true order by ordem', [produto.id])).rows;
      if (variantes.length) {
        problemas.push(`Escolha uma opção de "${produto.nome}" (cor/comprimento/quantidade).`);
        continue;
      }
    }
    const estoque = estoqueDisponivel({ produto, variante });
    if (estoque !== Infinity && estoque < quantidade) {
      problemas.push(estoque <= 0
        ? `"${produto.nome}"${variante ? ` (${variante.nome})` : ''} está esgotado.`
        : `Só restam ${estoque} un. de "${produto.nome}"${variante ? ` (${variante.nome})` : ''}. Ajuste a quantidade.`);
      continue;
    }
    const preco = precoUnitario({ produto, variante, profissional, quantidade });
    linhas.push({
      produto_id: produto.id,
      variante_id: variante?.id ?? null,
      slug: produto.slug,
      nome: produto.nome,
      variante_nome: variante?.nome ?? null,
      foto: Array.isArray(produto.fotos) ? (produto.fotos[0] ?? null) : null,
      preco_unitario: preco.preco,
      atacado_aplicado: preco.atacado_aplicado,
      quantidade,
      subtotal: arredondarDinheiro(preco.preco * quantidade),
      origem: produto.origem,
      importado: produto.origem === 'aliexpress',
      prazo_entrega: {
        min_dias: produto.prazo_entrega_dias_min ?? (produto.origem === 'aliexpress' ? 15 : 2),
        max_dias: produto.prazo_entrega_dias_max ?? (produto.origem === 'aliexpress' ? 25 : 5),
      },
      _produto: produto,
      _variante: variante,
    });
  }

  if (!linhas.length) {
    throw new ErroApi(problemas[0] ?? 'Sua sacola está vazia.');
  }

  let cupom = null;
  if (cupomCodigo) {
    cupom = (await executar(
      'select * from loja_cupons where upper(codigo) = upper($1)', [String(cupomCodigo).trim()])).rows[0] ?? null;
    if (!cupom) throw new ErroApi('Cupom não encontrado. Confira o código.');
    // Etapa 3: cupons têm escopo (loja|curso|ambos). A loja aceita loja|ambos.
    if (!['loja', 'ambos'].includes(cupom.escopo ?? 'loja')) {
      throw new ErroApi('Este cupom vale só para cursos. Confira o código ou fale com a Carol.');
    }
  }

  const totais = calcularTotalPedido({
    itens: linhas.map((l) => ({ precoUnitario: l.preco_unitario, quantidade: l.quantidade, origem: l.origem })),
    cupom,
    pagamentoPix: true,
    config,
  });

  return {
    linhas,
    problemas,
    cupom: cupom ? { codigo: cupom.codigo, tipo: cupom.tipo, valor: Number(cupom.valor) } : null,
    cupomRegistro: cupom,
    ...totais,
    prazo_max_dias: Math.max(...linhas.map((l) => l.prazo_entrega.max_dias)),
    tem_importado: linhas.some((l) => l.importado),
    profissional,
  };
}

export async function validarSacolaPublica(req, corpo) {
  const cliente = await clienteOpcional(req);
  const r = await validarSacola({
    itens: corpo.itens ?? [], cupomCodigo: corpo.cupom_codigo ?? null, cliente,
  });
  return {
    itens: r.linhas.map(({ _produto, _variante, ...linha }) => linha),
    problemas: r.problemas,
    subtotal: r.subtotal, desconto_cupom: r.desconto_cupom, desconto_pix: r.desconto_pix,
    pix_pct: r.pix_pct, frete: r.frete, frete_gratis: r.frete_gratis,
    frete_gratis_acima: r.frete_gratis_acima, total: r.total,
    componentes: r.componentes, cupom: r.cupom,
    prazo_max_dias: r.prazo_max_dias, tem_importado: r.tem_importado,
    ambiente_teste: modoPagamentos() === 'simulado',
  };
}

// --------------------------------------------------------------- estoque
async function moverEstoque(client, { produto, variante, delta, tipo, motivo, pedidoId = null }) {
  if (produto.origem === 'aliexpress') return null; // sob encomenda: sem estoque local
  if (variante) {
    const atual = (await client.query(
      'select * from loja_variantes where id = $1 for update', [variante.id])).rows[0];
    const antes = Number(atual.estoque);
    const depois = antes + delta;
    if (depois < 0) throw new ErroApi(`Estoque insuficiente de "${produto.nome}" (${variante.nome}).`, 409);
    await client.query('update loja_variantes set estoque = $1, atualizado_em = now() where id = $2', [depois, variante.id]);
    await client.query(
      `insert into loja_estoque_movimentos (produto_id, variante_id, pedido_id, tipo, quantidade, estoque_antes, estoque_depois, motivo)
       values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [produto.id, variante.id, pedidoId, tipo, delta, antes, depois, motivo]);
    await registrarEvento('estoque_movimento', produto.id, { variante_id: variante.id, tipo, quantidade: delta, antes, depois }, client);
    return depois;
  }
  const atual = (await client.query(
    'select * from loja_produtos where id = $1 for update', [produto.id])).rows[0];
  const antes = Number(atual.estoque);
  const depois = antes + delta;
  if (depois < 0) throw new ErroApi(`Estoque insuficiente de "${produto.nome}".`, 409);
  await client.query('update loja_produtos set estoque = $1, atualizado_em = now() where id = $2', [depois, produto.id]);
  await client.query(
    `insert into loja_estoque_movimentos (produto_id, variante_id, pedido_id, tipo, quantidade, estoque_antes, estoque_depois, motivo)
     values ($1,null,$2,$3,$4,$5,$6,$7)`,
    [produto.id, pedidoId, tipo, delta, antes, depois, motivo]);
  await registrarEvento('estoque_movimento', produto.id, { tipo, quantidade: delta, antes, depois }, client);
  return depois;
}

async function liberarEstoqueDoPedido(client, pedido, motivo) {
  const itens = (await client.query(
    'select * from loja_pedido_itens where pedido_id = $1', [pedido.id])).rows;
  for (const item of itens) {
    if (item.origem === 'aliexpress' || !item.produto_id) continue;
    const produto = (await client.query('select * from loja_produtos where id = $1', [item.produto_id])).rows[0];
    if (!produto) continue;
    const variante = item.variante_id
      ? (await client.query('select * from loja_variantes where id = $1', [item.variante_id])).rows[0]
      : null;
    await moverEstoque(client, {
      produto, variante, delta: Number(item.quantidade), tipo: 'liberacao', motivo, pedidoId: pedido.id,
    });
  }
}

// --------------------------------------------------------------- checkout
async function obterOuCriarCliente(client, { nome, telefoneBruto }) {
  const telefone = normalizarTelefone(telefoneBruto);
  if (!telefone) throw new ErroApi('Informe um WhatsApp válido com DDD.');
  const nomeLimpo = String(nome ?? '').trim().slice(0, 120);
  if (nomeLimpo.length < 2) throw new ErroApi('Informe seu nome para o pedido.');
  const r = await client.query(
    `insert into clientes (telefone, nome) values ($1,$2)
     on conflict (telefone) do update set nome = excluded.nome, atualizado_em = now()
     returning *`, [telefone, nomeLimpo]);
  return r.rows[0];
}

export async function checkoutLoja(corpo) {
  if (modoPagamentos() !== 'simulado') {
    throw new ErroApi('O pagamento real da loja ainda não foi ativado. Fale com a Carol no WhatsApp para concluir.', 503);
  }
  const endereco = validarEndereco(corpo.endereco ?? {});
  return transacao(async (client) => {
    const cliente = await obterOuCriarCliente(client, { nome: corpo.nome, telefoneBruto: corpo.telefone });
    if (corpo.salvar_endereco !== false) {
      const existente = (await client.query(
        `select id from loja_enderecos where cliente_id = $1 and cep = $2 and numero = $3 and rua = $4`,
        [cliente.id, endereco.cep, endereco.numero, endereco.rua])).rows[0];
      if (!existente) {
        const total = (await client.query(
          'select count(*)::int as t from loja_enderecos where cliente_id = $1', [cliente.id])).rows[0].t;
        await client.query(
          `insert into loja_enderecos (cliente_id, rotulo, destinatario, cep, rua, numero, complemento, bairro, cidade, estado, padrao)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [cliente.id, endereco.rotulo, endereco.destinatario, endereco.cep, endereco.rua, endereco.numero,
           endereco.complemento, endereco.bairro, endereco.cidade, endereco.estado, total === 0]);
      }
    }

    const validacao = await validarSacola({
      itens: corpo.itens ?? [], cupomCodigo: corpo.cupom_codigo ?? null, cliente, client,
    });
    if (validacao.problemas.length) throw new ErroApi(validacao.problemas[0]);

    const seq = (await client.query("select nextval('loja_pedido_numero_seq')::int as n")).rows[0].n;
    const ano = new Date().getFullYear();
    const numero = `SHC-${ano}-${String(seq).padStart(4, '0')}`;
    const itensSnapshot = validacao.linhas.map((l) => ({
      produto_id: l.produto_id, variante_id: l.variante_id, slug: l.slug, nome: l.nome,
      variante: l.variante_nome, preco_unitario: l.preco_unitario, quantidade: l.quantidade,
      subtotal: l.subtotal, origem: l.origem, atacado_aplicado: l.atacado_aplicado,
      prazo_entrega: l.prazo_entrega,
    }));
    const fornecedorLink = validacao.linhas.find((l) => l.importado)?._produto?.fornecedor_link ?? null;

    const pedido = (await client.query(
      `insert into loja_pedidos (numero, cliente_id, status, subtotal, frete, desconto_cupom, desconto_pix, total,
         metodo_pagamento, pagamento_status, cupom_codigo, endereco, fornecedor_link, itens_snapshot, observacoes)
       values ($1,$2,'aguardando_pagamento',$3,$4,$5,$6,$7,'pix','pendente',$8,$9,$10,$11,$12)
       returning *`,
      [numero, cliente.id, validacao.subtotal, validacao.frete, validacao.desconto_cupom,
       validacao.desconto_pix, validacao.total, validacao.cupom?.codigo ?? null,
       JSON.stringify({ ...endereco, cep_formatado: formatarCep(endereco.cep) }),
       fornecedorLink, JSON.stringify(itensSnapshot),
       String(corpo.observacoes ?? '').slice(0, 500) || null])).rows[0];

    for (const linha of validacao.linhas) {
      await client.query(
        `insert into loja_pedido_itens (pedido_id, produto_id, variante_id, nome_snapshot, variante_nome,
           preco_unitario, quantidade, subtotal, origem, atacado_aplicado)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [pedido.id, linha.produto_id, linha.variante_id, linha.nome, linha.variante_nome,
         linha.preco_unitario, linha.quantidade, linha.subtotal, linha.origem, linha.atacado_aplicado]);
      await moverEstoque(client, {
        produto: linha._produto, variante: linha._variante,
        delta: -linha.quantidade, tipo: 'reserva',
        motivo: `Reserva do pedido ${numero}`, pedidoId: pedido.id,
      });
    }

    const pix = pixSimuladoTexto(validacao.total, pedido.id);
    const atualizado = (await client.query(
      'update loja_pedidos set pix_copia_cola = $1, atualizado_em = now() where id = $2 returning *',
      [pix, pedido.id])).rows[0];

    await registrarEvento('pedido_criado', pedido.id, {
      numero, total: validacao.total, itens: itensSnapshot.length,
      cupom: validacao.cupom?.codigo ?? null, tem_importado: validacao.tem_importado,
    }, client);
    if (validacao.cupom) {
      await registrarEvento('cupom_usado', pedido.id, { codigo: validacao.cupom.codigo, desconto: validacao.desconto_cupom, momento: 'checkout' }, client);
    }

    const itens = (await client.query('select * from loja_pedido_itens where pedido_id = $1', [pedido.id])).rows;
    return {
      pedido: serializarPedidoPublico(atualizado, itens),
      ambiente_teste: true,
      instrucao_pagamento: 'Pagamento de teste: use o botão "Simular pagamento" para confirmar o Pix. Nenhum dinheiro real é movimentado.',
      prazo_max_dias: validacao.prazo_max_dias,
      tem_importado: validacao.tem_importado,
    };
  });
}

export async function confirmarPagamentoPedido(pedidoId) {
  if (modoPagamentos() !== 'simulado') {
    throw new ErroApi('Confirmação manual disponível apenas no modo de teste.', 403);
  }
  return transacao(async (client) => {
    const pedido = (await client.query(
      'select * from loja_pedidos where id = $1 for update', [pedidoId])).rows[0];
    if (!pedido) throw new ErroApi('Pedido não encontrado.', 404);
    if (pedido.pagamento_status === 'simulado_pago' || pedido.pagamento_status === 'pago') {
      const itens = (await client.query('select * from loja_pedido_itens where pedido_id = $1', [pedido.id])).rows;
      return { pedido: serializarPedidoPublico(pedido, itens), ja_pago: true };
    }
    if (pedido.status !== 'aguardando_pagamento') {
      throw new ErroApi('Este pedido não está aguardando pagamento.', 409);
    }
    // Cupom: uso é contabilizado no pagamento (não queima em pedido não pago).
    if (pedido.cupom_codigo) {
      const cupom = (await client.query(
        'select * from loja_cupons where upper(codigo) = upper($1) for update', [pedido.cupom_codigo])).rows[0];
      if (cupom) {
        if (cupom.usos_max != null && Number(cupom.usos) >= Number(cupom.usos_max)) {
          throw new ErroApi('O cupom deste pedido atingiu o limite de usos. Fale com a Carol.', 409);
        }
        await client.query('update loja_cupons set usos = usos + 1, atualizado_em = now() where id = $1', [cupom.id]);
        await registrarEvento('cupom_usado', pedido.id, { codigo: cupom.codigo, desconto: Number(pedido.desconto_cupom), momento: 'pagamento' }, client);
      }
    }
    const atualizado = (await client.query(
      `update loja_pedidos set status = 'pago', pagamento_status = 'simulado_pago', pago_em = now(), atualizado_em = now()
       where id = $1 returning *`, [pedido.id])).rows[0];
    await registrarEvento('pedido_pago', pedido.id, { numero: pedido.numero, total: Number(pedido.total), provedor: 'simulado' }, client);
    await registrarEvento('pedido_status', pedido.id, { de: 'aguardando_pagamento', para: 'pago', origem: 'pagamento_simulado' }, client);
    const itens = (await client.query('select * from loja_pedido_itens where pedido_id = $1', [pedido.id])).rows;
    return { pedido: serializarPedidoPublico(atualizado, itens), ja_pago: false };
  });
}

// --------------------------------------------------------- área da cliente
export async function meusPedidos(req) {
  const cliente = await exigirCliente(req);
  const pedidos = (await query(
    'select * from loja_pedidos where cliente_id = $1 order by criado_em desc limit 100', [cliente.id])).rows;
  const itens = pedidos.length
    ? (await query('select * from loja_pedido_itens where pedido_id = any($1)', [pedidos.map((p) => p.id)])).rows
    : [];
  return {
    pedidos: pedidos.map((p) => serializarPedidoPublico(p, itens.filter((i) => i.pedido_id === p.id))),
    profissional: cliente.profissional === true,
  };
}

export async function meuPedidoDetalhe(req, id) {
  const cliente = await exigirCliente(req);
  const pedido = await queryUm(
    'select * from loja_pedidos where id = $1 and cliente_id = $2', [id, cliente.id]);
  if (!pedido) throw new ErroApi('Pedido não encontrado.', 404);
  const itens = (await query('select * from loja_pedido_itens where pedido_id = $1', [id])).rows;
  return { pedido: serializarPedidoPublico(pedido, itens) };
}

export async function recompra(req, pedidoId) {
  const cliente = await exigirCliente(req);
  const pedido = await queryUm(
    'select * from loja_pedidos where id = $1 and cliente_id = $2', [pedidoId, cliente.id]);
  if (!pedido) throw new ErroApi('Pedido não encontrado.', 404);
  const itens = (await query('select * from loja_pedido_itens where pedido_id = $1', [pedidoId])).rows;
  const sacolaBruta = itens
    .filter((i) => i.produto_id)
    .map((i) => ({ produto_id: i.produto_id, variante_id: i.variante_id, quantidade: i.quantidade }));
  if (!sacolaBruta.length) throw new ErroApi('Os produtos deste pedido não estão mais disponíveis.');
  const validacao = await validarSacola({ itens: sacolaBruta, cliente });
  return {
    sacola: validacao.linhas.map((l) => ({
      produto_id: l.produto_id, variante_id: l.variante_id, quantidade: l.quantidade,
      nome: l.nome, variante_nome: l.variante_nome, foto: l.foto, slug: l.slug,
    })),
    avisos: validacao.problemas,
    aviso: 'Preços conferidos agora: o total pode ter mudado desde o pedido original.',
  };
}

export async function listarFavoritos(req) {
  const cliente = await exigirCliente(req);
  const config = await getConfig();
  const produtos = (await query(
    `select p.*, c.nome as categoria_nome, c.slug as categoria_slug
     from loja_favoritos f
     join loja_produtos p on p.id = f.produto_id
     left join loja_categorias c on c.id = p.categoria_id
     where f.cliente_id = $1 order by f.criado_em desc`, [cliente.id])).rows;
  const variantes = await variantesDeProdutos(produtos.map((p) => p.id));
  return {
    favoritos: produtos.map((p) => ({
      ...serializarProdutoPublico(p, variantes.get(p.id) ?? [], { profissional: cliente.profissional === true, config }),
      favorito: true,
    })),
  };
}

export async function adicionarFavorito(req, corpo) {
  const cliente = await exigirCliente(req);
  const produto = await queryUm('select id from loja_produtos where id = $1', [corpo.produto_id]);
  if (!produto) throw new ErroApi('Produto não encontrado.', 404);
  await query(
    'insert into loja_favoritos (cliente_id, produto_id) values ($1,$2) on conflict do nothing',
    [cliente.id, produto.id]);
  return { ok: true, favorito: true };
}

export async function removerFavorito(req, produtoId) {
  const cliente = await exigirCliente(req);
  await query('delete from loja_favoritos where cliente_id = $1 and produto_id = $2', [cliente.id, produtoId]);
  return { ok: true, favorito: false };
}

export async function listarEnderecos(req) {
  const cliente = await exigirCliente(req);
  const enderecos = (await query(
    'select * from loja_enderecos where cliente_id = $1 order by padrao desc, criado_em desc', [cliente.id])).rows;
  return { enderecos: enderecos.map((e) => ({ ...e, cep_formatado: formatarCep(e.cep) })) };
}

export async function salvarEndereco(req, corpo, id = null) {
  const cliente = await exigirCliente(req);
  const endereco = validarEndereco(corpo);
  return transacao(async (client) => {
    if (corpo.padrao === true) {
      await client.query('update loja_enderecos set padrao = false where cliente_id = $1', [cliente.id]);
    }
    if (id) {
      const r = await client.query(
        `update loja_enderecos set rotulo=$1, destinatario=$2, cep=$3, rua=$4, numero=$5, complemento=$6,
           bairro=$7, cidade=$8, estado=$9, padrao=$10, atualizado_em=now()
         where id=$11 and cliente_id=$12 returning *`,
        [endereco.rotulo, endereco.destinatario, endereco.cep, endereco.rua, endereco.numero,
         endereco.complemento, endereco.bairro, endereco.cidade, endereco.estado,
         corpo.padrao === true, id, cliente.id]);
      if (!r.rows[0]) throw new ErroApi('Endereço não encontrado.', 404);
      return { endereco: { ...r.rows[0], cep_formatado: formatarCep(r.rows[0].cep) } };
    }
    const total = (await client.query(
      'select count(*)::int as t from loja_enderecos where cliente_id = $1', [cliente.id])).rows[0].t;
    const r = await client.query(
      `insert into loja_enderecos (cliente_id, rotulo, destinatario, cep, rua, numero, complemento, bairro, cidade, estado, padrao)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *`,
      [cliente.id, endereco.rotulo, endereco.destinatario, endereco.cep, endereco.rua, endereco.numero,
       endereco.complemento, endereco.bairro, endereco.cidade, endereco.estado,
       corpo.padrao === true || total === 0]);
    return { endereco: { ...r.rows[0], cep_formatado: formatarCep(r.rows[0].cep) } };
  });
}

export async function excluirEndereco(req, id) {
  const cliente = await exigirCliente(req);
  const r = await query(
    'delete from loja_enderecos where id = $1 and cliente_id = $2 returning id', [id, cliente.id]);
  if (!r.rows[0]) throw new ErroApi('Endereço não encontrado.', 404);
  return { ok: true };
}

// ------------------------------------------------------------------- admin
function serializarPedidoAdmin(pedido, itens, cliente) {
  return {
    ...serializarPedidoPublico(pedido, itens),
    pix_copia_cola: pedido.pix_copia_cola,
    cliente: cliente ? {
      id: cliente.id, nome: cliente.nome, telefone: cliente.telefone,
      profissional: cliente.profissional === true,
    } : null,
    fornecedor_link: pedido.fornecedor_link ?? null,
    fornecedor_pedido: pedido.fornecedor_pedido ?? null,
    checklist_compra: pedido.checklist_compra ?? {},
    proximo_status: proximoStatusPedido(pedido.status),
    pode_cancelar: transicaoPedidoValida(pedido.status, 'cancelado'),
  };
}

export async function adminListarPedidos(req, status = '') {
  await exigirAdmin(req);
  const params = [];
  let sql = `
    select p.*, c.nome as cliente_nome, c.telefone as cliente_telefone
    from loja_pedidos p join clientes c on c.id = p.cliente_id`;
  if (status) { params.push(String(status)); sql += ` where p.status = $${params.length}`; }
  sql += ' order by p.criado_em desc limit 200';
  const pedidos = (await query(sql, params)).rows;
  const resumo = (await query(
    `select status, count(*)::int as total, coalesce(sum(total),0)::float as valor
     from loja_pedidos group by status`)).rows;
  return {
    pedidos: pedidos.map((p) => ({
      id: p.id, numero: p.numero, status: p.status,
      status_rotulo: ROTULOS_STATUS_PEDIDO[p.status] ?? p.status,
      total: Number(p.total), pagamento_status: p.pagamento_status,
      cliente_nome: p.cliente_nome, cliente_telefone: p.cliente_telefone,
      tem_importado: Array.isArray(p.itens_snapshot) && p.itens_snapshot.some((i) => i.origem === 'aliexpress'),
      rastreio: p.rastreio, criado_em: p.criado_em,
    })),
    resumo,
  };
}

export async function adminDetalhePedido(req, id) {
  await exigirAdmin(req);
  const pedido = await queryUm('select * from loja_pedidos where id = $1', [id]);
  if (!pedido) throw new ErroApi('Pedido não encontrado.', 404);
  const cliente = await queryUm('select * from clientes where id = $1', [pedido.cliente_id]);
  const itens = (await query('select * from loja_pedido_itens where pedido_id = $1', [id])).rows;
  const movimentos = (await query(
    'select * from loja_estoque_movimentos where pedido_id = $1 order by criado_em', [id])).rows;
  return { pedido: serializarPedidoAdmin(pedido, itens, cliente), movimentos_estoque: movimentos };
}

export async function adminMudarStatusPedido(req, id, corpo) {
  await exigirAdmin(req);
  const novo = String(corpo.status ?? '');
  return transacao(async (client) => {
    const pedido = (await client.query(
      'select * from loja_pedidos where id = $1 for update', [id])).rows[0];
    if (!pedido) throw new ErroApi('Pedido não encontrado.', 404);
    if (!transicaoPedidoValida(pedido.status, novo)) {
      throw new ErroApi(
        `Não é possível ir de "${ROTULOS_STATUS_PEDIDO[pedido.status]}" para "${ROTULOS_STATUS_PEDIDO[novo] ?? novo}". ` +
        'O pedido avança uma etapa por vez (novo → aguardando pagamento → pago → preparando → enviado → entregue).', 409);
    }
    if (novo === 'pago' && pedido.pagamento_status === 'pendente') {
      throw new ErroApi('Confirme o pagamento antes de marcar como pago (em teste, a cliente usa o botão de simular pagamento).', 409);
    }
    if (novo === 'cancelado') {
      await liberarEstoqueDoPedido(client, pedido, `Cancelamento do pedido ${pedido.numero}`);
    }
    const atualizado = (await client.query(
      `update loja_pedidos set status = $1, rastreio = coalesce($2, rastreio), atualizado_em = now()
       where id = $3 returning *`,
      [novo, corpo.rastreio ? String(corpo.rastreio).slice(0, 80) : null, id])).rows[0];
    await registrarEvento('pedido_status', id, { de: pedido.status, para: novo, origem: 'admin' }, client);
    const itens = (await client.query('select * from loja_pedido_itens where pedido_id = $1', [id])).rows;
    const cliente = (await client.query('select * from clientes where id = $1', [pedido.cliente_id])).rows[0];
    return { pedido: serializarPedidoAdmin(atualizado, itens, cliente) };
  });
}

export async function adminAtualizarFornecedor(req, id, corpo) {
  await exigirAdmin(req);
  const pedido = await queryUm('select * from loja_pedidos where id = $1', [id]);
  if (!pedido) throw new ErroApi('Pedido não encontrado.', 404);
  const checklist = corpo.checklist_compra && typeof corpo.checklist_compra === 'object'
    ? {
        comprado: corpo.checklist_compra.comprado === true,
        pago_fornecedor: corpo.checklist_compra.pago_fornecedor === true,
        rastreio_fornecedor: String(corpo.checklist_compra.rastreio_fornecedor ?? '').slice(0, 120) || null,
        observacao: String(corpo.checklist_compra.observacao ?? '').slice(0, 500) || null,
      }
    : (pedido.checklist_compra ?? {});
  const atualizado = await queryUm(
    `update loja_pedidos set fornecedor_link = $1, fornecedor_pedido = $2, checklist_compra = $3,
       rastreio = coalesce($4, rastreio), atualizado_em = now()
     where id = $5 returning *`,
    [corpo.fornecedor_link ? String(corpo.fornecedor_link).slice(0, 500) : pedido.fornecedor_link,
     corpo.fornecedor_pedido ? String(corpo.fornecedor_pedido).slice(0, 120) : pedido.fornecedor_pedido,
     JSON.stringify(checklist),
     corpo.rastreio ? String(corpo.rastreio).slice(0, 80) : null,
     id]);
  await registrarEvento('pedido_fornecedor_atualizado', id, { checklist }, null);
  const itens = (await query('select * from loja_pedido_itens where pedido_id = $1', [id])).rows;
  const cliente = await queryUm('select * from clientes where id = $1', [pedido.cliente_id]);
  return { pedido: serializarPedidoAdmin(atualizado, itens, cliente) };
}

// ------------------------------------------------------- produtos (admin)
function validarProduto(corpo) {
  const nome = String(corpo.nome ?? '').trim().slice(0, 160);
  if (!nome) throw new ErroApi('Informe o nome do produto.');
  const preco = Number(corpo.preco);
  if (!Number.isFinite(preco) || preco < 0) throw new ErroApi('Informe um preço válido.');
  const promocional = corpo.preco_promocional == null || corpo.preco_promocional === ''
    ? null : Number(corpo.preco_promocional);
  if (promocional != null && (!Number.isFinite(promocional) || promocional < 0 || promocional >= preco)) {
    throw new ErroApi('O preço promocional precisa ser menor que o preço cheio.');
  }
  const origem = corpo.origem === 'aliexpress' ? 'aliexpress' : 'fisico';
  const status = ['ativo', 'rascunho', 'esgotado', 'arquivado'].includes(corpo.status) ? corpo.status : 'rascunho';
  const fotos = Array.isArray(corpo.fotos)
    ? corpo.fotos.map((f) => String(f).slice(0, 500)).filter(Boolean).slice(0, 8)
    : (corpo.foto ? [String(corpo.foto).slice(0, 500)] : []);
  const atacadoPreco = corpo.atacado_preco == null || corpo.atacado_preco === '' ? null : Number(corpo.atacado_preco);
  const atacadoQtd = corpo.atacado_qtd_min == null || corpo.atacado_qtd_min === '' ? null : Number(corpo.atacado_qtd_min);
  if ((atacadoPreco == null) !== (atacadoQtd == null)) {
    throw new ErroApi('Atacado precisa de preço E quantidade mínima (ou nenhum dos dois).');
  }
  return {
    nome,
    slug: slugDe(corpo.slug || nome),
    categoria_id: corpo.categoria_id || null,
    descricao: String(corpo.descricao ?? '').trim().slice(0, 4000) || null,
    preco, preco_promocional: promocional, fotos, origem, status,
    destaque: corpo.destaque === true,
    prazo_entrega_dias_min: corpo.prazo_entrega_dias_min == null || corpo.prazo_entrega_dias_min === ''
      ? (origem === 'aliexpress' ? 15 : 2) : Number(corpo.prazo_entrega_dias_min),
    prazo_entrega_dias_max: corpo.prazo_entrega_dias_max == null || corpo.prazo_entrega_dias_max === ''
      ? (origem === 'aliexpress' ? 25 : 5) : Number(corpo.prazo_entrega_dias_max),
    estoque: Math.max(0, Number(corpo.estoque) || 0),
    atacado_preco: atacadoPreco, atacado_qtd_min: atacadoQtd,
    fornecedor_link: corpo.fornecedor_link ? String(corpo.fornecedor_link).slice(0, 500) : null,
    ordem: Number(corpo.ordem) || 0,
  };
}

export async function adminListarProdutos(req) {
  await exigirAdmin(req);
  const produtos = (await query(
    `select p.*, c.nome as categoria_nome, c.slug as categoria_slug
     from loja_produtos p left join loja_categorias c on c.id = p.categoria_id
     order by p.origem, p.ordem, p.nome limit 300`)).rows;
  const variantes = await variantesDeProdutos(produtos.map((p) => p.id));
  return {
    produtos: produtos.map((p) => ({ ...p, variantes: variantes.get(p.id) ?? [] })),
    categorias: (await query('select * from loja_categorias order by ordem, nome')).rows,
  };
}

export async function adminSalvarProduto(req, corpo, id = null) {
  await exigirAdmin(req);
  const dados = validarProduto(corpo);
  return transacao(async (client) => {
    let produto;
    try {
      if (id) {
        const r = await client.query(
          `update loja_produtos set slug=$1, categoria_id=$2, nome=$3, descricao=$4, preco=$5, preco_promocional=$6,
             fotos=$7, origem=$8, status=$9, destaque=$10, prazo_entrega_dias_min=$11, prazo_entrega_dias_max=$12,
             atacado_preco=$13, atacado_qtd_min=$14, fornecedor_link=$15, ordem=$16, atualizado_em=now()
           where id=$17 returning *`,
          [dados.slug, dados.categoria_id, dados.nome, dados.descricao, dados.preco, dados.preco_promocional,
           JSON.stringify(dados.fotos), dados.origem, dados.status, dados.destaque,
           dados.prazo_entrega_dias_min, dados.prazo_entrega_dias_max, dados.atacado_preco,
           dados.atacado_qtd_min, dados.fornecedor_link, dados.ordem, id]);
        produto = r.rows[0];
        if (!produto) throw new ErroApi('Produto não encontrado.', 404);
      } else {
        const r = await client.query(
          `insert into loja_produtos (slug, categoria_id, nome, descricao, preco, preco_promocional, fotos, origem,
             status, destaque, prazo_entrega_dias_min, prazo_entrega_dias_max, estoque, atacado_preco,
             atacado_qtd_min, fornecedor_link, ordem)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) returning *`,
          [dados.slug, dados.categoria_id, dados.nome, dados.descricao, dados.preco, dados.preco_promocional,
           JSON.stringify(dados.fotos), dados.origem, dados.status, dados.destaque,
           dados.prazo_entrega_dias_min, dados.prazo_entrega_dias_max, dados.estoque,
           dados.atacado_preco, dados.atacado_qtd_min, dados.fornecedor_link, dados.ordem]);
        produto = r.rows[0];
        if (dados.estoque > 0 && dados.origem === 'fisico') {
          await client.query(
            `insert into loja_estoque_movimentos (produto_id, tipo, quantidade, estoque_antes, estoque_depois, motivo)
             values ($1,'entrada',$2,0,$2,'Estoque inicial do cadastro')`, [produto.id, dados.estoque]);
        }
      }
    } catch (err) {
      if (err.code === '23505') throw new ErroApi('Já existe um produto com esse endereço (slug). Altere o nome ou o slug.');
      throw err;
    }

    if (Array.isArray(corpo.variantes)) {
      const existentes = (await client.query(
        'select * from loja_variantes where produto_id = $1', [produto.id])).rows;
      const porId = new Map(existentes.map((v) => [v.id, v]));
      const manter = new Set();
      let ordem = 0;
      for (const v of corpo.variantes) {
        const nomeV = String(v.nome ?? '').trim().slice(0, 120);
        if (!nomeV) continue;
        const precoV = v.preco == null || v.preco === '' ? null : Number(v.preco);
        const estoqueV = Math.max(0, Number(v.estoque) || 0);
        if (v.id && porId.has(v.id)) {
          manter.add(v.id);
          const anterior = porId.get(v.id);
          await client.query(
            `update loja_variantes set nome=$1, preco=$2, sku=$3, ordem=$4, ativo=$5, atualizado_em=now()
             where id=$6`,
            [nomeV, precoV, v.sku ? String(v.sku).slice(0, 60) : null, ordem++, v.ativo !== false, v.id]);
          if (Number(anterior.estoque) !== estoqueV) {
            await moverEstoque(client, {
              produto, variante: anterior, delta: estoqueV - Number(anterior.estoque),
              tipo: 'ajuste', motivo: 'Ajuste no cadastro do produto',
            });
          }
        } else {
          const nova = (await client.query(
            `insert into loja_variantes (produto_id, nome, preco, estoque, sku, ordem)
             values ($1,$2,$3,$4,$5,$6) returning *`,
            [produto.id, nomeV, precoV, estoqueV, v.sku ? String(v.sku).slice(0, 60) : null, ordem++])).rows[0];
          manter.add(nova.id);
          if (estoqueV > 0 && produto.origem === 'fisico') {
            await client.query(
              `insert into loja_estoque_movimentos (produto_id, variante_id, tipo, quantidade, estoque_antes, estoque_depois, motivo)
               values ($1,$2,'entrada',$3,0,$3,'Estoque inicial da variante')`, [produto.id, nova.id, estoqueV]);
          }
        }
      }
      for (const antiga of existentes) {
        if (!manter.has(antiga.id)) {
          await client.query('update loja_variantes set ativo = false where id = $1', [antiga.id]);
        }
      }
    }
    await registrarEvento('admin_loja_produto_salvo', produto.id, { slug: produto.slug, origem: produto.origem }, client);
    const variantes = (await client.query(
      'select * from loja_variantes where produto_id = $1 order by ordem', [produto.id])).rows;
    return { produto: { ...produto, variantes } };
  });
}

export async function adminExcluirProduto(req, id) {
  await exigirAdmin(req);
  const emPedidos = await queryUm(
    'select count(*)::int as t from loja_pedido_itens where produto_id = $1', [id]);
  if (emPedidos.t > 0) {
    await query(`update loja_produtos set status = 'arquivado', atualizado_em = now() where id = $1`, [id]);
    return { ok: true, arquivado: true, aviso: 'Produto com pedidos foi arquivado (sai da vitrine, histórico preservado).' };
  }
  await query('delete from loja_produtos where id = $1', [id]);
  return { ok: true };
}

export async function adminAjustarEstoque(req, produtoId, corpo) {
  await exigirAdmin(req);
  return transacao(async (client) => {
    const produto = (await client.query('select * from loja_produtos where id = $1', [produtoId])).rows[0];
    if (!produto) throw new ErroApi('Produto não encontrado.', 404);
    if (produto.origem === 'aliexpress') throw new ErroApi('Produto importado é sob encomenda e não tem estoque local.');
    const variante = corpo.variante_id
      ? (await client.query('select * from loja_variantes where id = $1 and produto_id = $2', [corpo.variante_id, produtoId])).rows[0]
      : null;
    if (corpo.variante_id && !variante) throw new ErroApi('Variante não encontrada.', 404);
    const atual = variante ? Number(variante.estoque) : Number(produto.estoque);
    let delta;
    if (corpo.estoque_novo != null && corpo.estoque_novo !== '') {
      const novo = Number(corpo.estoque_novo);
      if (!Number.isInteger(novo) || novo < 0) throw new ErroApi('Estoque novo inválido.');
      delta = novo - atual;
    } else {
      delta = Number(corpo.quantidade);
      if (!Number.isInteger(delta) || delta === 0) throw new ErroApi('Informe a quantidade do ajuste (ex.: +10 ou −2) ou o estoque novo.');
    }
    const tipo = ['entrada', 'saida', 'ajuste'].includes(corpo.tipo) ? corpo.tipo : (delta > 0 ? 'entrada' : 'ajuste');
    const depois = await moverEstoque(client, {
      produto, variante, delta, tipo,
      motivo: String(corpo.motivo ?? 'Ajuste manual no painel').slice(0, 300),
    });
    return { ok: true, estoque: depois, produto_id: produtoId, variante_id: variante?.id ?? null };
  });
}

// ------------------------------------------------------ categorias/cupons
export async function adminSalvarCategoriaLoja(req, corpo, id = null) {
  await exigirAdmin(req);
  const nome = String(corpo.nome ?? '').trim().slice(0, 80);
  if (!nome) throw new ErroApi('Informe o nome da categoria.');
  const slug = slugDe(corpo.slug || nome, 'categoria');
  try {
    if (id) {
      const r = await query(
        `update loja_categorias set slug=$1, nome=$2, descricao=$3, foto_url=$4, ordem=$5, ativo=$6, atualizado_em=now()
         where id=$7 returning *`,
        [slug, nome, corpo.descricao ?? null, corpo.foto_url ?? null, Number(corpo.ordem) || 0, corpo.ativo !== false, id]);
      if (!r.rows[0]) throw new ErroApi('Categoria não encontrada.', 404);
      return { categoria: r.rows[0] };
    }
    const r = await query(
      `insert into loja_categorias (slug, nome, descricao, foto_url, ordem) values ($1,$2,$3,$4,$5) returning *`,
      [slug, nome, corpo.descricao ?? null, corpo.foto_url ?? null, Number(corpo.ordem) || 0]);
    return { categoria: r.rows[0] };
  } catch (err) {
    if (err.code === '23505') throw new ErroApi('Já existe uma categoria com esse endereço (slug).');
    throw err;
  }
}

export async function adminExcluirCategoriaLoja(req, id) {
  await exigirAdmin(req);
  const emUso = await queryUm('select count(*)::int as t from loja_produtos where categoria_id = $1', [id]);
  if (emUso.t > 0) throw new ErroApi('Esta categoria tem produtos. Mova os produtos antes de excluir.');
  await query('delete from loja_categorias where id = $1', [id]);
  return { ok: true };
}

export async function adminListarCupons(req) {
  await exigirAdmin(req);
  return { cupons: (await query('select * from loja_cupons order by criado_em desc')).rows };
}

export async function adminSalvarCupom(req, corpo, id = null) {
  await exigirAdmin(req);
  const codigo = String(corpo.codigo ?? '').trim().toUpperCase().replace(/\s+/g, '').slice(0, 40);
  if (!codigo) throw new ErroApi('Informe o código do cupom (ex.: BEMVINDA10).');
  const tipo = corpo.tipo === 'valor' ? 'valor' : 'percentual';
  const valor = Number(corpo.valor);
  if (!Number.isFinite(valor) || valor <= 0) throw new ErroApi('Informe o valor do desconto.');
  if (tipo === 'percentual' && valor > 90) throw new ErroApi('Desconto percentual máximo de 90%.');
  const escopo = ['loja', 'curso', 'ambos'].includes(corpo.escopo) ? corpo.escopo : 'loja';
  const dados = [
    codigo, tipo, valor, Math.max(0, Number(corpo.minimo) || 0),
    corpo.validade ? new Date(corpo.validade) : null,
    corpo.usos_max == null || corpo.usos_max === '' ? null : Number(corpo.usos_max),
    corpo.ativo !== false,
    escopo,
  ];
  try {
    if (id) {
      const r = await query(
        `update loja_cupons set codigo=$1, tipo=$2, valor=$3, minimo=$4, validade=$5, usos_max=$6, ativo=$7, escopo=$8, atualizado_em=now()
         where id=$9 returning *`, [...dados, id]);
      if (!r.rows[0]) throw new ErroApi('Cupom não encontrado.', 404);
      return { cupom: r.rows[0] };
    }
    const r = await query(
      `insert into loja_cupons (codigo, tipo, valor, minimo, validade, usos_max, ativo, escopo) values ($1,$2,$3,$4,$5,$6,$7,$8) returning *`,
      dados);
    return { cupom: r.rows[0] };
  } catch (err) {
    if (err.code === '23505') throw new ErroApi('Já existe um cupom com esse código.');
    throw err;
  }
}

export async function adminExcluirCupom(req, id) {
  await exigirAdmin(req);
  await query('delete from loja_cupons where id = $1', [id]);
  return { ok: true };
}

// ------------------------------------------------- importações AliExpress
// Sem API oficial do AliExpress nesta etapa: o link é guardado e a revisão é
// manual (título PT, custo, frete, fotos). Quando a página pública do link é
// acessível, tentamos extrair título/foto (og:title/og:image) só como ajuda;
// o que foi extraído fica registrado em `metadados.extracao` e a Carol
// confere tudo na revisão antes de publicar. Caminho de ativação futura:
// API oficial AliExpress (app key/secret da conta aprovada) substituindo
// `tentarExtrairMetadados` por chamada autenticada — fila e margem não mudam.
function urlPublicaSegura(bruta) {
  let url;
  try { url = new URL(String(bruta ?? '').trim()); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol)) return null;
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host === '::1') return null;
  if (/^(127\.|10\.|192\.168\.|169\.254\.)/.test(host)) return null;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return null;
  return url;
}

export async function tentarExtrairMetadados(link) {
  const url = urlPublicaSegura(link);
  if (!url) return { extracao: 'manual', motivo: 'link_invalido_ou_privado' };
  try {
    const resposta = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(6000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CarolSolLoja/1.0)', Accept: 'text/html' },
    });
    if (!resposta.ok) return { extracao: 'manual', motivo: `http_${resposta.status}` };
    const html = (await resposta.text()).slice(0, 400000);
    const pegar = (padrao) => {
      const m = padrao.exec(html);
      return m ? m[1].replace(/&amp;/g, '&').slice(0, 300) : null;
    };
    const titulo = pegar(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)
      ?? pegar(/<title[^>]*>([^<]+)<\/title>/i);
    const foto = pegar(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
    if (!titulo && !foto) return { extracao: 'manual', motivo: 'sem_metadados_na_pagina' };
    return { extracao: 'pagina_publica', titulo_original: titulo, fotos: foto ? [foto] : [] };
  } catch (err) {
    return { extracao: 'manual', motivo: 'pagina_inacessivel' };
  }
}

function calcularImportacao(dados, config) {
  const cfg = configLoja(config ?? {});
  const calculo = calcularPrecoImportado({
    custo: dados.custo, frete: dados.frete,
    impostoPct: dados.imposto_pct ?? cfg.importacaoImpostoPct,
    taxaPct: dados.taxa_pagamento_pct ?? cfg.importacaoTaxaPct,
    margemPct: dados.margem_pct ?? cfg.importacaoMargemPct,
  });
  return calculo;
}

export async function adminListarImportacoes(req) {
  await exigirAdmin(req);
  const importacoes = (await query(
    `select i.*, c.nome as categoria_nome from loja_importacoes i
     left join loja_categorias c on c.id = i.categoria_id
     order by i.criado_em desc limit 200`)).rows;
  return {
    importacoes,
    categorias: (await query('select * from loja_categorias order by ordem, nome')).rows,
    aviso_manual: 'Importação assistida: sem API oficial do AliExpress nesta etapa. Cole o link, confira título/custo/frete/fotos na revisão (a página pública ajuda quando acessível) e publique com 1 clique. A compra no fornecedor continua manual, registrada no pedido.',
  };
}

export async function adminCriarImportacao(req, corpo) {
  await exigirAdmin(req);
  const link = String(corpo.link ?? '').trim().slice(0, 600);
  if (!urlPublicaSegura(link)) throw new ErroApi('Cole um link válido do produto (http/https).');
  const config = await getConfig();
  const extraido = corpo.titulo_original || corpo.fotos?.length
    ? { extracao: 'manual', motivo: 'campos_informados' }
    : await tentarExtrairMetadados(link);
  const dados = {
    link,
    titulo_original: String(corpo.titulo_original ?? extraido.titulo_original ?? '').trim().slice(0, 300) || null,
    titulo_pt: String(corpo.titulo_pt ?? '').trim().slice(0, 200) || null,
    descricao_pt: String(corpo.descricao_pt ?? '').trim().slice(0, 4000) || null,
    fotos: Array.isArray(corpo.fotos) && corpo.fotos.length
      ? corpo.fotos.map((f) => String(f).slice(0, 500)).slice(0, 8)
      : (extraido.fotos ?? []),
    custo: Number(corpo.custo) || 0,
    frete: Number(corpo.frete) || 0,
    imposto_pct: corpo.imposto_pct == null || corpo.imposto_pct === '' ? null : Number(corpo.imposto_pct),
    taxa_pagamento_pct: corpo.taxa_pagamento_pct == null || corpo.taxa_pagamento_pct === '' ? null : Number(corpo.taxa_pagamento_pct),
    margem_pct: corpo.margem_pct == null || corpo.margem_pct === '' ? null : Number(corpo.margem_pct),
    prazo_dias_min: Number(corpo.prazo_dias_min) || 15,
    prazo_dias_max: Number(corpo.prazo_dias_max) || 25,
    categoria_id: corpo.categoria_id || null,
  };
  const calculo = calcularImportacao(dados, config);
  const cfg = configLoja(config);
  const importacao = await queryUm(
    `insert into loja_importacoes (link, titulo_original, titulo_pt, descricao_pt, fotos, custo, frete,
       imposto_pct, taxa_pagamento_pct, margem_pct, preco_final, componentes, prazo_dias_min, prazo_dias_max,
       categoria_id, metadados)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) returning *`,
    [dados.link, dados.titulo_original, dados.titulo_pt, dados.descricao_pt, JSON.stringify(dados.fotos),
     dados.custo, dados.frete,
     dados.imposto_pct ?? cfg.importacaoImpostoPct, dados.taxa_pagamento_pct ?? cfg.importacaoTaxaPct,
     dados.margem_pct ?? cfg.importacaoMargemPct, calculo.preco_final, JSON.stringify(calculo),
     dados.prazo_dias_min, dados.prazo_dias_max, dados.categoria_id,
     JSON.stringify({ extracao: extraido.extracao, motivo: extraido.motivo ?? null })]);
  await registrarEvento('importacao_criada', importacao.id, { extracao: extraido.extracao });
  return { importacao, extracao: extraido };
}

export async function adminRevisarImportacao(req, id, corpo) {
  await exigirAdmin(req);
  const atual = await queryUm('select * from loja_importacoes where id = $1', [id]);
  if (!atual) throw new ErroApi('Importação não encontrada.', 404);
  if (atual.status === 'publicado') throw new ErroApi('Esta importação já foi publicada. Edite o produto na aba Produtos.');
  const config = await getConfig();
  const dados = {
    titulo_pt: corpo.titulo_pt != null ? String(corpo.titulo_pt).trim().slice(0, 200) || null : atual.titulo_pt,
    descricao_pt: corpo.descricao_pt != null ? String(corpo.descricao_pt).trim().slice(0, 4000) || null : atual.descricao_pt,
    fotos: Array.isArray(corpo.fotos) ? corpo.fotos.map((f) => String(f).slice(0, 500)).slice(0, 8) : atual.fotos,
    custo: corpo.custo != null ? Number(corpo.custo) : Number(atual.custo),
    frete: corpo.frete != null ? Number(corpo.frete) : Number(atual.frete),
    imposto_pct: corpo.imposto_pct != null ? Number(corpo.imposto_pct) : Number(atual.imposto_pct),
    taxa_pagamento_pct: corpo.taxa_pagamento_pct != null ? Number(corpo.taxa_pagamento_pct) : Number(atual.taxa_pagamento_pct),
    margem_pct: corpo.margem_pct != null ? Number(corpo.margem_pct) : Number(atual.margem_pct),
    prazo_dias_min: corpo.prazo_dias_min != null ? Number(corpo.prazo_dias_min) : atual.prazo_dias_min,
    prazo_dias_max: corpo.prazo_dias_max != null ? Number(corpo.prazo_dias_max) : atual.prazo_dias_max,
    categoria_id: corpo.categoria_id !== undefined ? (corpo.categoria_id || null) : atual.categoria_id,
  };
  const calculo = calcularImportacao(dados, config);
  const status = corpo.aprovar === true ? 'aprovado' : atual.status === 'recusado' ? 'aguardando_revisao' : atual.status;
  const importacao = await queryUm(
    `update loja_importacoes set titulo_pt=$1, descricao_pt=$2, fotos=$3, custo=$4, frete=$5, imposto_pct=$6,
       taxa_pagamento_pct=$7, margem_pct=$8, preco_final=$9, componentes=$10, prazo_dias_min=$11,
       prazo_dias_max=$12, categoria_id=$13, status=$14, atualizado_em=now()
     where id=$15 returning *`,
    [dados.titulo_pt, dados.descricao_pt, JSON.stringify(dados.fotos), dados.custo, dados.frete,
     dados.imposto_pct, dados.taxa_pagamento_pct, dados.margem_pct, calculo.preco_final,
     JSON.stringify(calculo), dados.prazo_dias_min, dados.prazo_dias_max, dados.categoria_id, status, id]);
  return { importacao, calculo };
}

export async function adminPublicarImportacao(req, id) {
  await exigirAdmin(req);
  return transacao(async (client) => {
    const importacao = (await client.query(
      'select * from loja_importacoes where id = $1 for update', [id])).rows[0];
    if (!importacao) throw new ErroApi('Importação não encontrada.', 404);
    if (importacao.status === 'publicado' && importacao.produto_id) {
      const produto = (await client.query('select * from loja_produtos where id = $1', [importacao.produto_id])).rows[0];
      return { importacao, produto, ja_publicado: true };
    }
    if (importacao.status === 'recusado') throw new ErroApi('Esta importação foi recusada. Revise e aprove antes de publicar.');
    const nome = String(importacao.titulo_pt ?? '').trim();
    if (!nome) throw new ErroApi('Dê um título em português ao produto antes de publicar.');
    if (Number(importacao.preco_final) <= 0) throw new ErroApi('Informe custo/frete e confira a margem: o preço final está zerado.');
    const baseSlug = slugDe(nome);
    let slug = baseSlug;
    for (let i = 2; ; i++) {
      const existe = (await client.query('select id from loja_produtos where slug = $1', [slug])).rows[0];
      if (!existe) break;
      slug = `${baseSlug}-${i}`;
    }
    const produto = (await client.query(
      `insert into loja_produtos (slug, categoria_id, nome, descricao, preco, fotos, origem, status,
         prazo_entrega_dias_min, prazo_entrega_dias_max, estoque, fornecedor_link)
       values ($1,$2,$3,$4,$5,$6,'aliexpress','ativo',$7,$8,0,$9) returning *`,
      [slug, importacao.categoria_id, nome,
       importacao.descricao_pt ?? 'Produto importado selecionado pela Carol Sol. Prazo internacional exibido na página do produto.',
       importacao.preco_final, JSON.stringify(importacao.fotos ?? []),
       importacao.prazo_dias_min, importacao.prazo_dias_max, importacao.link])).rows[0];
    const atualizada = (await client.query(
      `update loja_importacoes set status = 'publicado', produto_id = $1, atualizado_em = now()
       where id = $2 returning *`, [produto.id, id])).rows[0];
    await registrarEvento('importacao_publicada', id, { produto_id: produto.id, slug, preco_final: Number(importacao.preco_final) }, client);
    return { importacao: atualizada, produto, ja_publicado: false };
  });
}

export async function adminRecusarImportacao(req, id) {
  await exigirAdmin(req);
  const r = await query(
    `update loja_importacoes set status = 'recusado', atualizado_em = now()
     where id = $1 and status <> 'publicado' returning *`, [id]);
  if (!r.rows[0]) throw new ErroApi('Importação não encontrada ou já publicada.', 404);
  return { importacao: r.rows[0] };
}

// ------------------------------------------------------- clientes/atacado
export async function adminClientesLoja(req) {
  await exigirAdmin(req);
  const clientes = (await query(
    `select c.id, c.nome, c.telefone, c.profissional,
       count(p.id)::int as total_pedidos,
       coalesce(sum(case when p.status <> 'cancelado' then p.total else 0 end),0)::float as total_gasto,
       max(p.criado_em) as ultimo_pedido
     from clientes c left join loja_pedidos p on p.cliente_id = c.id
     group by c.id order by total_gasto desc, c.nome limit 300`)).rows;
  return { clientes };
}

export async function adminAlternarProfissional(req, clienteId, corpo) {
  await exigirAdmin(req);
  const profissional = corpo.profissional === true;
  const r = await query(
    `update clientes set profissional = $1,
       atacado_status = case when $1 then 'aprovado' else atacado_status end,
       atacado_decidido_em = case when $1 then now() else atacado_decidido_em end,
       atualizado_em = now() where id = $2
     returning id, nome, telefone, profissional, atacado_status`,
    [profissional, clienteId]);
  if (!r.rows[0]) throw new ErroApi('Cliente não encontrada.', 404);
  await registrarEvento('cliente_profissional_alterado', clienteId, { profissional });
  if (profissional) await registrarEvento('atacado_aprovado', clienteId, { origem: 'painel_clientes' });
  return { cliente: r.rows[0] };
}

// ------------------------------------------- Etapa 4: material e retirada
// Baixa o estoque do material vinculado a um combo ao concluir o atendimento.
// Produto importado é sob encomenda (sem estoque local): registra sem baixar.
export async function baixarEstoqueMaterial(client, { produtoId, varianteId = null, quantidade = 1, motivo }) {
  const produto = (await client.query('select * from loja_produtos where id = $1', [produtoId])).rows[0];
  if (!produto) throw new ErroApi('Produto de material vinculado não foi encontrado. Confira o cadastro do serviço.', 404);
  const variante = varianteId
    ? (await client.query('select * from loja_variantes where id = $1 and produto_id = $2', [varianteId, produtoId])).rows[0]
    : null;
  if (varianteId && !variante) throw new ErroApi('Variante do material vinculado não foi encontrada. Confira o cadastro do serviço.', 404);
  const qtd = Math.max(1, Number(quantidade) || 1);
  if (produto.origem === 'aliexpress') {
    return {
      baixado: false, motivo_sem_baixa: 'Produto importado sob encomenda: sem estoque local para baixar.',
      produto_id: produto.id, produto_nome: produto.nome, variante_nome: variante?.nome ?? null, quantidade: qtd,
    };
  }
  const estoqueDepois = await moverEstoque(client, {
    produto, variante, delta: -qtd, tipo: 'saida', motivo,
  });
  return {
    baixado: true, produto_id: produto.id, produto_nome: produto.nome,
    variante_id: variante?.id ?? null, variante_nome: variante?.nome ?? null,
    quantidade: qtd, estoque_depois: estoqueDepois,
  };
}

// Pedido da loja com retirada no salão (produto aceito na confirmação do
// agendamento): frete 0, Pix simulado próprio (separado do sinal), total
// recalculado no servidor — subtotal − cupom − desconto Pix + frete 0.
export async function criarPedidoRetiradaSalao({ cliente, itens, agendamentoId, dataRetirada }) {
  if (modoPagamentos() !== 'simulado') {
    throw new ErroApi('O pagamento real da loja ainda não foi ativado. Fale com a Carol no WhatsApp para concluir.', 503);
  }
  return transacao(async (client) => {
    const clienteTx = (await client.query('select * from clientes where id = $1', [cliente.id])).rows[0];
    const validacao = await validarSacola({ itens, cliente: clienteTx, client });
    if (validacao.problemas.length) throw new ErroApi(validacao.problemas[0]);
    const total = arredondarDinheiro(validacao.subtotal - validacao.desconto_cupom - validacao.desconto_pix);
    const seq = (await client.query("select nextval('loja_pedido_numero_seq')::int as n")).rows[0].n;
    const numero = `SHC-${new Date().getFullYear()}-${String(seq).padStart(4, '0')}`;
    const itensSnapshot = validacao.linhas.map((l) => ({
      produto_id: l.produto_id, variante_id: l.variante_id, slug: l.slug, nome: l.nome,
      variante: l.variante_nome, preco_unitario: l.preco_unitario, quantidade: l.quantidade,
      subtotal: l.subtotal, origem: l.origem, atacado_aplicado: l.atacado_aplicado,
      prazo_entrega: l.prazo_entrega,
    }));
    const pedido = (await client.query(
      `insert into loja_pedidos (numero, cliente_id, status, subtotal, frete, desconto_cupom, desconto_pix, total,
         metodo_pagamento, pagamento_status, endereco, itens_snapshot, observacoes)
       values ($1,$2,'aguardando_pagamento',$3,0,$4,$5,$6,'pix','pendente',$7,$8,$9) returning *`,
      [numero, clienteTx.id, validacao.subtotal, validacao.desconto_cupom, validacao.desconto_pix, total,
       JSON.stringify({
         retirada_salao: true, agendamento_id: agendamentoId,
         data_retirada: dataRetirada ? new Date(dataRetirada).toISOString() : null,
         destinatario: clienteTx.nome,
       }),
       JSON.stringify(itensSnapshot),
       'Retirada no salão no dia do agendamento (produto aceito na confirmação).'])).rows[0];
    for (const linha of validacao.linhas) {
      await client.query(
        `insert into loja_pedido_itens (pedido_id, produto_id, variante_id, nome_snapshot, variante_nome,
           preco_unitario, quantidade, subtotal, origem, atacado_aplicado)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [pedido.id, linha.produto_id, linha.variante_id, linha.nome, linha.variante_nome,
         linha.preco_unitario, linha.quantidade, linha.subtotal, linha.origem, linha.atacado_aplicado]);
      await moverEstoque(client, {
        produto: linha._produto, variante: linha._variante,
        delta: -linha.quantidade, tipo: 'reserva',
        motivo: `Reserva do pedido ${numero} (retirada no salão)`, pedidoId: pedido.id,
      });
    }
    const pix = pixSimuladoTexto(total, pedido.id);
    const atualizado = (await client.query(
      'update loja_pedidos set pix_copia_cola = $1, atualizado_em = now() where id = $2 returning *',
      [pix, pedido.id])).rows[0];
    await registrarEvento('pedido_criado', pedido.id, {
      numero, total, itens: itensSnapshot.length, retirada_salao: true, agendamento_id: agendamentoId,
    }, client);
    const itensPedido = (await client.query('select * from loja_pedido_itens where pedido_id = $1', [pedido.id])).rows;
    return {
      pedido: serializarPedidoPublico(atualizado, itensPedido),
      ambiente_teste: true,
      instrucao_pagamento: 'Pagamento de teste (Pix separado do sinal): use o botão "Simular pagamento" para confirmar. Você retira no salão no dia do atendimento, sem frete.',
      componentes: {
        subtotal: validacao.subtotal, desconto_cupom: validacao.desconto_cupom,
        desconto_pix: validacao.desconto_pix, frete: 0, total,
      },
    };
  });
}

const CHAVES_CONFIG_LOJA = [
  'loja_frete_fixo', 'loja_frete_gratis_acima', 'loja_pix_desconto_pct',
  'loja_importacao_imposto_pct', 'loja_importacao_taxa_pct', 'loja_importacao_margem_pct',
];

export async function adminConfigLoja(req) {
  await exigirAdmin(req);
  const config = await getConfig(true);
  const loja = {};
  for (const chave of CHAVES_CONFIG_LOJA) loja[chave] = config[chave] ?? null;
  return { configuracoes: loja, efetivo: configLoja(config) };
}

export async function adminSalvarConfigLoja(req, corpo) {
  await exigirAdmin(req);
  for (const chave of CHAVES_CONFIG_LOJA) {
    if (corpo[chave] == null) continue;
    const valor = Number(corpo[chave]);
    if (!Number.isFinite(valor) || valor < 0) throw new ErroApi(`Valor inválido para ${chave}.`);
    await query(
      `insert into configuracoes (chave, valor) values ($1,$2)
       on conflict (chave) do update set valor = excluded.valor, atualizado_em = now()`,
      [chave, String(valor)]);
  }
  await registrarEvento('admin_loja_configuracoes', null, { chaves: Object.keys(corpo) });
  return adminConfigLoja(req);
}
