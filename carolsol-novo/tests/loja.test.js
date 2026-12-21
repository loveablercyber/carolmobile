// Testes da Loja Sol Hair Closet (Etapa 2).
// Parte pura (preços/margem/cupom/frete/status/serialização) roda sempre.
// Parte de integração (checkout ponta a ponta etc.) só com
// CAROLSOL_TEST_DATABASE_URL, como em tests/integracao.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  calcularPrecoImportado, precoPix, aplicarCupom, calcularFrete,
  calcularTotalPedido, precoUnitario, transicaoPedidoValida, validarEndereco,
} from '../server/loja-precos.js';
import { serializarProdutoPublico, serializarPedidoPublico } from '../server/loja.js';

// ------------------------------------------------------------ margem importado
test('importado: componentes somam exatamente o preço final', () => {
  const r = calcularPrecoImportado({ custo: 89, frete: 18, impostoPct: 20, taxaPct: 5, margemPct: 40 });
  const soma = r.custo + r.frete + r.imposto + r.taxa_pagamento + r.margem;
  assert.equal(Math.round(soma * 100), Math.round(r.preco_final * 100));
  // custo 89 + frete 18 = 107; imposto 20% = 21,40; subtotal 128,40;
  // taxa 5% = 6,42; subtotal 134,82; margem 40% → total 188,75 (134,82×1,4=188,748)
  assert.equal(r.imposto, 21.4);
  assert.equal(r.taxa_pagamento, 6.42);
  assert.equal(r.preco_final, 188.75);
  assert.ok(r.margem > 0);
});

test('importado: margem editável muda o preço final mantendo a soma', () => {
  const r = calcularPrecoImportado({ custo: 100, frete: 0, impostoPct: 0, taxaPct: 0, margemPct: 50 });
  assert.equal(r.preco_final, 150);
  assert.equal(r.margem, 50);
});

test('importado: custo inválido gera erro', () => {
  assert.throws(() => calcularPrecoImportado({ custo: -1, frete: 0, impostoPct: 20, taxaPct: 5, margemPct: 40 }));
});

// ------------------------------------------------------------------------ Pix
test('Pix −5%: produto real R$ 285,44 → R$ 271,17 (como na loja atual)', () => {
  const r = precoPix(285.44, 5);
  assert.equal(r.valor_pix, 271.17);
  assert.equal(r.desconto, 14.27);
});

// ---------------------------------------------------------------------- cupom
test('cupom percentual: 10% sobre o subtotal', () => {
  const r = aplicarCupom({
    subtotal: 300,
    cupom: { tipo: 'percentual', valor: 10, minimo: 100, ativo: true, usos: 0, usos_max: null },
  });
  assert.equal(r.desconto, 30);
});

test('cupom valor fixo nunca passa do subtotal', () => {
  const r = aplicarCupom({
    subtotal: 40,
    cupom: { tipo: 'valor', valor: 50, minimo: 0, ativo: true, usos: 0, usos_max: null },
  });
  assert.equal(r.desconto, 40);
});

test('cupom abaixo do mínimo é recusado', () => {
  assert.throws(() => aplicarCupom({
    subtotal: 50,
    cupom: { tipo: 'percentual', valor: 10, minimo: 100, ativo: true, usos: 0, usos_max: null },
  }), /a partir de/);
});

test('cupom vencido ou esgotado é recusado', () => {
  assert.throws(() => aplicarCupom({
    subtotal: 300,
    cupom: { tipo: 'percentual', valor: 10, minimo: 0, ativo: true, usos: 0, validade: '2020-01-01T00:00:00Z' },
    agora: new Date('2026-12-21T00:00:00Z'),
  }), /venceu/);
  assert.throws(() => aplicarCupom({
    subtotal: 300,
    cupom: { tipo: 'percentual', valor: 10, minimo: 0, ativo: true, usos: 5, usos_max: 5 },
  }), /limite de usos/);
});

// ---------------------------------------------------------------------- frete
test('frete grátis acima do mínimo configurável (R$ 299)', () => {
  const gratis = calcularFrete({ subtotalAposCupom: 299, origens: ['fisico'] });
  assert.equal(gratis.frete, 0);
  assert.equal(gratis.gratis, true);
  const pago = calcularFrete({ subtotalAposCupom: 298.99, origens: ['fisico'] });
  assert.equal(pago.frete, 20);
});

test('frete: pedido só de importados tem frete incluso', () => {
  const r = calcularFrete({ subtotalAposCupom: 100, origens: ['aliexpress', 'aliexpress'] });
  assert.equal(r.frete, 0);
  assert.equal(r.motivo, 'importado_frete_incluso');
});

test('frete: pedido misto abaixo do mínimo paga o frete fixo', () => {
  const r = calcularFrete({ subtotalAposCupom: 100, origens: ['fisico', 'aliexpress'] });
  assert.equal(r.frete, 20);
});

// ------------------------------------------------------------- total do pedido
test('total: subtotal − cupom − Pix + frete, componentes somando ao total', () => {
  const r = calcularTotalPedido({
    itens: [{ precoUnitario: 285.44, quantidade: 1, origem: 'fisico' }],
    cupom: { tipo: 'percentual', valor: 10, minimo: 100, ativo: true, usos: 0, usos_max: null, codigo: 'BEMVINDA10' },
  });
  assert.equal(r.subtotal, 285.44);
  assert.equal(r.desconto_cupom, 28.54);
  // base 256,90 → Pix 5% = 12,85 (256,90×0,05=12,845 → 12,85)
  assert.equal(r.desconto_pix, 12.85);
  assert.equal(r.frete, 20); // 256,90 < 299
  assert.equal(r.total, 264.05);
  const somaComponentes = r.componentes.slice(0, -1).reduce((acc, c) => acc + c.valor, 0);
  assert.equal(Math.round(somaComponentes * 100), Math.round(r.total * 100));
});

test('total: frete grátis quando o subtotal após cupom atinge o mínimo', () => {
  const r = calcularTotalPedido({
    itens: [{ precoUnitario: 219.9, quantidade: 2, origem: 'fisico' }],
  });
  assert.equal(r.subtotal, 439.8);
  assert.equal(r.frete, 0);
  assert.equal(r.frete_gratis, true);
  assert.equal(r.total, Math.round((439.8 - 21.99) * 100) / 100);
});

// --------------------------------------------------------------------- atacado
test('atacado: só profissional com quantidade mínima paga o preço de atacado', () => {
  const produto = { preco: 49.9, atacado_preco: 39.9, atacado_qtd_min: 6 };
  assert.equal(precoUnitario({ produto, profissional: true, quantidade: 6 }).preco, 39.9);
  assert.equal(precoUnitario({ produto, profissional: true, quantidade: 6 }).atacado_aplicado, true);
  assert.equal(precoUnitario({ produto, profissional: true, quantidade: 5 }).preco, 49.9);
  assert.equal(precoUnitario({ produto, profissional: false, quantidade: 12 }).preco, 49.9);
});

test('preço: variante manda sobre o promocional e o cheio', () => {
  const produto = { preco: 200, preco_promocional: 180 };
  assert.equal(precoUnitario({ produto, variante: { preco: 150 } }).preco, 150);
  assert.equal(precoUnitario({ produto }).preco, 180);
});

// ------------------------------------------------------------ trava de status
test('status: avança uma etapa por vez, nunca pula', () => {
  assert.equal(transicaoPedidoValida('aguardando_pagamento', 'pago'), true);
  assert.equal(transicaoPedidoValida('pago', 'preparando'), true);
  assert.equal(transicaoPedidoValida('pago', 'enviado'), false);
  assert.equal(transicaoPedidoValida('aguardando_pagamento', 'preparando'), false);
  assert.equal(transicaoPedidoValida('enviado', 'pago'), false);
  assert.equal(transicaoPedidoValida('pago', 'pago'), false);
});

test('status: cancelar só antes do envio', () => {
  assert.equal(transicaoPedidoValida('pago', 'cancelado'), true);
  assert.equal(transicaoPedidoValida('preparando', 'cancelado'), true);
  assert.equal(transicaoPedidoValida('enviado', 'cancelado'), false);
  assert.equal(transicaoPedidoValida('entregue', 'cancelado'), false);
  assert.equal(transicaoPedidoValida('cancelado', 'pago'), false);
});

// ------------------------------------------------------- fornecedor nunca vaza
test('API pública: fornecedor/custo/margem nunca aparecem no produto', () => {
  const produto = {
    id: 'p1', slug: 'importado-x', nome: 'Importado X', descricao: 'desc',
    preco: 188.75, preco_promocional: null, fotos: ['/x.jpg'], origem: 'aliexpress',
    status: 'ativo', destaque: false, prazo_entrega_dias_min: 15, prazo_entrega_dias_max: 25,
    estoque: 0, atacado_preco: 100, atacado_qtd_min: 6,
    fornecedor_link: 'https://pt.aliexpress.com/item/123.html',
    custo: 89, margem_pct: 40, categoria_nome: 'Fibra Russa', categoria_slug: 'fibra-russa',
  };
  const publico = serializarProdutoPublico(produto, [], { profissional: false });
  const texto = JSON.stringify(publico);
  assert.ok(!texto.includes('aliexpress.com/item'), 'link do fornecedor vazou');
  assert.ok(!('fornecedor_link' in publico));
  assert.ok(!('custo' in publico));
  assert.ok(!('atacado' in publico), 'atacado vazou para cliente comum');
  assert.equal(publico.importado, true);
  assert.ok(publico.selo_importado.includes('15 a 25 dias'));

  const profissional = serializarProdutoPublico(produto, [], { profissional: true });
  assert.equal(profissional.atacado.preco, 100);
  assert.ok(!JSON.stringify(profissional).includes('aliexpress.com/item'));
});

test('API pública: pedido da cliente não carrega dados do fornecedor', () => {
  const pedido = {
    id: 'ped1', numero: 'SHC-2026-0001', status: 'pago', subtotal: 100, frete: 0,
    desconto_cupom: 0, desconto_pix: 5, total: 95, cupom_codigo: null,
    pagamento_status: 'simulado_pago', pix_copia_cola: 'x', endereco: {},
    rastreio: null, fornecedor_link: 'https://pt.aliexpress.com/item/123.html',
    fornecedor_pedido: '999', checklist_compra: { comprado: true },
    criado_em: new Date(), atualizado_em: new Date(), pago_em: new Date(),
  };
  const publico = serializarPedidoPublico(pedido, []);
  const texto = JSON.stringify(publico);
  assert.ok(!texto.includes('aliexpress.com/item'));
  assert.ok(!texto.includes('fornecedor'));
  assert.equal(publico.total, 95);
});

// ------------------------------------------------------------------- endereço
test('endereço: valida CEP/UF e normaliza', () => {
  const e = validarEndereco({
    destinatario: 'Maria', cep: '17000-000', rua: 'Rua A', numero: '10',
    bairro: 'Centro', cidade: 'Bauru', estado: 'sp',
  });
  assert.equal(e.cep, '17000000');
  assert.equal(e.estado, 'SP');
  assert.throws(() => validarEndereco({ destinatario: 'Maria', cep: '123', rua: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'Bauru', estado: 'SP' }), /CEP/);
});

// --------------------------------------------------------------- integração
const urlTeste = process.env.CAROLSOL_TEST_DATABASE_URL;
const opcoesIntegracao = { skip: !urlTeste && 'CAROLSOL_TEST_DATABASE_URL não definida (integração da loja pulada)' };

test('loja: checkout ponta a ponta, estoque, trava, cancelamento, importação, recompra e atacado', opcoesIntegracao, async () => {
  process.env.DATABASE_URL = urlTeste;
  process.env.SESSION_SECRET = process.env.SESSION_SECRET ?? 'segredo-de-teste';
  process.env.ADMIN_EMAIL = 'teste@carolsol.local';
  process.env.ADMIN_INITIAL_PASSWORD = 'senha-inicial-teste';
  process.env.WHATSAPP_MODE = 'teste';
  process.env.PAYMENTS_MODE = 'simulado';

  const { migrar } = await import('../scripts/migrate.js');
  const { seed } = await import('../scripts/seed.js');
  const { queryUm, query, fecharPool } = await import('../server/db.js');
  const loja = await import('../server/loja.js');
  const { criarSessaoAdmin, criarSessaoCliente } = await import('../server/auth.js');

  function reqComCookie(cookie) {
    return { headers: { cookie: cookie.split(';')[0] } };
  }

  // Telefone único por rodada: o banco de teste pode ser reutilizado e a
  // suíte roda arquivos em paralelo (integracao.test.js usa o mesmo banco).
  const sufixo = String(Date.now() % 10000).padStart(4, '0');
  const telefoneTeste = `(14) 98888-${sufixo}`;
  const telefoneDigitos = `551498888${sufixo}`;

  async function migrarESeedComRetry() {
    for (let tentativa = 1; tentativa <= 6; tentativa++) {
      try {
        await migrar();
        await seed();
        await seed(); // idempotência do seed da loja
        return;
      } catch (err) {
        const corrida = err.code === '40P01' || err.code === '23505' || err.code === '42P07'
          || /deadlock|already exists/i.test(err.message ?? '');
        if (!corrida || tentativa === 6) throw err;
        await new Promise((r) => setTimeout(r, 400 * tentativa));
      }
    }
  }

  try {
    await migrarESeedComRetry();

    const produtos = await queryUm("select count(*)::int as t from loja_produtos where status = 'ativo'");
    assert.ok(produtos.t >= 8, `esperado ao menos 8 produtos ativos, veio ${produtos.t}`);

    // Vitrine pública não vaza fornecedor
    const vitrine = await loja.listarProdutosLoja({ headers: {} }, {});
    const textoVitrine = JSON.stringify(vitrine);
    assert.ok(!textoVitrine.includes('aliexpress.com/item'), 'fornecedor vazou na vitrine');
    assert.ok(vitrine.produtos.some((p) => p.slug === 'fibra-russa-loiro-platinado-2'));
    assert.ok(vitrine.produtos.some((p) => p.importado && p.selo_importado));

    // Checkout: sacola → pedido → pago → estoque baixa
    const oleo = await queryUm("select * from loja_produtos where slug = 'oleo-reparador-capilar'");
    const estoqueAntes = Number(oleo.estoque);
    const resultado = await loja.checkoutLoja({
      nome: 'Cliente Loja Teste', telefone: telefoneTeste,
      itens: [{ produto_id: oleo.id, quantidade: 2 }],
      cupom_codigo: null,
      endereco: {
        destinatario: 'Cliente Loja Teste', cep: '17000000', rua: 'Rua das Flores',
        numero: '100', bairro: 'Centro', cidade: 'Bauru', estado: 'SP',
      },
    });
    assert.match(resultado.pedido.numero, /^SHC-\d{4}-\d{4}$/);
    assert.equal(resultado.pedido.status, 'aguardando_pagamento');
    assert.equal(resultado.ambiente_teste, true);
    assert.ok(resultado.pedido.pix_copia_cola.includes('TESTE'));
    // 2 × 49,90 = 99,80; Pix −5% = 4,99; frete 20 → total 114,81
    assert.equal(resultado.pedido.subtotal, 99.8);
    assert.equal(resultado.pedido.total, 114.81);

    const pago = await loja.confirmarPagamentoPedido(resultado.pedido.id);
    assert.equal(pago.pedido.status, 'pago');
    assert.equal(pago.pedido.pagamento_status, 'simulado_pago');
    const oleoDepois = await queryUm('select estoque from loja_produtos where id = $1', [oleo.id]);
    assert.equal(Number(oleoDepois.estoque), estoqueAntes - 2);
    const movimentos = await query(
      "select tipo from loja_estoque_movimentos where pedido_id = $1", [resultado.pedido.id]);
    assert.ok(movimentos.rows.some((m) => m.tipo === 'reserva'));
    const eventos = await query(
      "select tipo from eventos where referencia = $1", [resultado.pedido.id]);
    assert.ok(eventos.rows.some((e) => e.tipo === 'pedido_criado'));
    assert.ok(eventos.rows.some((e) => e.tipo === 'pedido_pago'));

    // Admin: trava de etapa + cancelamento devolve estoque
    const admin = await queryUm("select id from admin_usuarios where email = 'teste@carolsol.local'");
    const sessaoAdmin = await criarSessaoAdmin(admin.id);
    const reqAdmin = reqComCookie(sessaoAdmin.cookie);
    await assert.rejects(
      loja.adminMudarStatusPedido(reqAdmin, resultado.pedido.id, { status: 'enviado' }),
      /uma etapa por vez/);
    const preparando = await loja.adminMudarStatusPedido(reqAdmin, resultado.pedido.id, { status: 'preparando' });
    assert.equal(preparando.pedido.status, 'preparando');
    const cancelado = await loja.adminMudarStatusPedido(reqAdmin, resultado.pedido.id, { status: 'cancelado' });
    assert.equal(cancelado.pedido.status, 'cancelado');
    const oleoRestaurado = await queryUm('select estoque from loja_produtos where id = $1', [oleo.id]);
    assert.equal(Number(oleoRestaurado.estoque), estoqueAntes);

    // Cliente: sessão, meus pedidos, favorito, endereço, recompra
    const cliente = await queryUm('select * from clientes where telefone = $1', [telefoneDigitos]);
    const sessaoCliente = await criarSessaoCliente(cliente.id);
    const reqCliente = reqComCookie(sessaoCliente.cookie);
    const meus = await loja.meusPedidos(reqCliente);
    assert.ok(meus.pedidos.some((p) => p.id === resultado.pedido.id), 'pedido do checkout deveria estar em Meus pedidos');
    assert.ok(!JSON.stringify(meus).includes('aliexpress.com/item'));

    await loja.adicionarFavorito(reqCliente, { produto_id: oleo.id });
    const favoritos = await loja.listarFavoritos(reqCliente);
    assert.equal(favoritos.favoritos.length, 1);
    await loja.removerFavorito(reqCliente, oleo.id);
    assert.equal((await loja.listarFavoritos(reqCliente)).favoritos.length, 0);

    const enderecos = await loja.listarEnderecos(reqCliente);
    assert.ok(enderecos.enderecos.length >= 1, 'endereço do checkout deveria estar salvo');
    const novoEndereco = await loja.salvarEndereco(reqCliente, {
      destinatario: 'Cliente Loja Teste', cep: '17010000', rua: 'Av. Central', numero: '55',
      bairro: 'Vila Souto', cidade: 'Bauru', estado: 'SP', padrao: true,
    });
    assert.equal(novoEndereco.endereco.padrao, true);
    await loja.excluirEndereco(reqCliente, novoEndereco.endereco.id);

    const recompra = await loja.recompra(reqCliente, resultado.pedido.id);
    assert.equal(recompra.sacola.length, 1);
    assert.equal(recompra.sacola[0].quantidade, 2);

    // Atacado: só depois de marcar profissional
    const sacolaComum = await loja.validarSacolaPublica(reqCliente, {
      itens: [{ produto_id: oleo.id, quantidade: 6 }],
    });
    assert.equal(sacolaComum.itens[0].preco_unitario, 49.9);
    assert.equal(sacolaComum.itens[0].atacado_aplicado, false);
    await loja.adminAlternarProfissional(reqAdmin, cliente.id, { profissional: true });
    const sacolaAtacado = await loja.validarSacolaPublica(reqCliente, {
      itens: [{ produto_id: oleo.id, quantidade: 6 }],
    });
    assert.equal(sacolaAtacado.itens[0].preco_unitario, 39.9);
    assert.equal(sacolaAtacado.itens[0].atacado_aplicado, true);
    await loja.adminAlternarProfissional(reqAdmin, cliente.id, { profissional: false });

    // Cupom no checkout (BEMVINDA10: 10% a partir de R$ 100)
    const comCupom = await loja.validarSacolaPublica({ headers: {} }, {
      itens: [{ produto_id: oleo.id, quantidade: 3 }],
      cupom_codigo: 'BEMVINDA10',
    });
    assert.equal(comCupom.desconto_cupom, 14.97);

    // Importação: criar (manual) → revisar → publicar cria produto
    const criada = await loja.adminCriarImportacao(reqAdmin, {
      link: 'https://pt.aliexpress.com/item/1005009999999999.html',
      titulo_original: 'Wavy Hair Test', titulo_pt: 'Cabelo Ondulado Teste',
      custo: 50, frete: 10, margem_pct: 40,
    });
    assert.equal(criada.importacao.status, 'aguardando_revisao');
    assert.ok(criada.importacao.preco_final > 0);
    const publicada = await loja.adminPublicarImportacao(reqAdmin, criada.importacao.id);
    assert.equal(publicada.importacao.status, 'publicado');
    assert.equal(publicada.produto.origem, 'aliexpress');
    assert.equal(publicada.produto.status, 'ativo');
    const produtoPublico = await loja.buscarProdutoLoja({ headers: {} }, publicada.produto.slug);
    assert.equal(produtoPublico.produto.importado, true);
    assert.ok(!JSON.stringify(produtoPublico).includes('aliexpress.com/item'));
    const eventoPub = await queryUm(
      "select tipo from eventos where referencia = $1 and tipo = 'importacao_publicada'", [criada.importacao.id]);
    assert.ok(eventoPub);

    // Pedido importado guarda fornecedor só no Admin
    const pedidoImportado = await loja.checkoutLoja({
      nome: 'Cliente Loja Teste', telefone: telefoneTeste,
      itens: [{ produto_id: publicada.produto.id, quantidade: 1 }],
      endereco: {
        destinatario: 'Cliente Loja Teste', cep: '17000000', rua: 'Rua das Flores',
        numero: '100', bairro: 'Centro', cidade: 'Bauru', estado: 'SP',
      },
    });
    assert.equal(pedidoImportado.pedido.frete, 0); // frete incluso no importado
    const detalheAdmin = await loja.adminDetalhePedido(reqAdmin, pedidoImportado.pedido.id);
    assert.ok(detalheAdmin.pedido.fornecedor_link.includes('aliexpress.com'));
    const detalheCliente = await loja.meuPedidoDetalhe(reqCliente, pedidoImportado.pedido.id);
    assert.ok(!JSON.stringify(detalheCliente).includes('aliexpress.com/item'));
  } finally {
    await fecharPool();
  }
});
