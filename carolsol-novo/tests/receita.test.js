// Etapa 4 — Receita do salão: testes puros (sempre) + integração com banco
// descartável (CAROLSOL_TEST_DATABASE_URL), cobrindo: assinatura consome
// crédito e renova, pacote baixa saldo e expira, lista de espera recebe
// oferta ao cancelar e o aceite vira agendamento, produto na confirmação
// gera pedido com total certo, combo baixa estoque ao concluir e atacado
// só libera após aprovação. Preços sempre recalculados no servidor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aplicarBeneficio, vagaCompativel, periodoDe, proximoCiclo,
  validarPlano, validarPacote, economiaPacote, assinaturaVigente,
} from '../server/receita-precos.js';
import { instanteDeDataHoraLocal } from '../server/util.js';

// ------------------------------------------------------------- puros
test('aplicarBeneficio: crédito cobre a base e desconto incide só nos extras', () => {
  const calculo = {
    detalheBase: { tipo: 'ajuste', rotulo: 'Cabeça toda', preco: 360 },
    itensOpcionais: [{ nome: 'Lavagem e escova', preco: 50, duracao_min: 60 }],
    precoTotal: 410, duracaoMin: 240,
  };
  const r = aplicarBeneficio(calculo, { tipo: 'assinatura_credito', descontoExtrasPct: 10 });
  assert.equal(r.precoCatalogo, 410);
  assert.equal(r.componentes.base, 360);
  assert.equal(r.componentes.extras_bruto, 50);
  assert.equal(r.componentes.desconto_extras, 5);
  assert.equal(r.componentes.cobertura_beneficio, 360);
  assert.equal(r.totalPagar, 45);
  assert.equal(r.semSinal, true);
  const c = r.componentes;
  assert.equal(c.base + c.extras_bruto - c.desconto_extras - c.cobertura_beneficio, c.total);
});

test('aplicarBeneficio: sem benefício o total é o de catálogo; só desconto mantém a base', () => {
  const calculo = {
    detalheBase: { tipo: 'base', preco: 180 },
    itensOpcionais: [{ nome: 'Tratamento', preco: 90, duracao_min: 40 }],
    precoTotal: 270, duracaoMin: 130,
  };
  assert.equal(aplicarBeneficio(calculo, {}).totalPagar, 270);
  const d = aplicarBeneficio(calculo, { tipo: null, descontoExtrasPct: 10 });
  assert.equal(d.totalPagar, 261); // 180 + 90 − 9
  assert.equal(d.semSinal, false);
});

test('vagaCompativel: duração, período e data precisam caber', () => {
  const inicio = instanteDeDataHoraLocal('2026-12-23', '10:00'); // quarta 10h
  assert.equal(periodoDe(inicio), 'manha');
  const base = { espera: { periodo_preferencia: 'qualquer', data_preferencia: null }, duracaoNecessariaMin: 90, inicioLiberado: inicio, duracaoLiberadaMin: 90 };
  assert.equal(vagaCompativel(base), true);
  assert.equal(vagaCompativel({ ...base, duracaoNecessariaMin: 120 }), false);
  assert.equal(vagaCompativel({ ...base, espera: { periodo_preferencia: 'tarde', data_preferencia: null } }), false);
  assert.equal(vagaCompativel({ ...base, espera: { periodo_preferencia: 'manha', data_preferencia: '2026-12-23' } }), true);
  assert.equal(vagaCompativel({ ...base, espera: { periodo_preferencia: 'manha', data_preferencia: '2026-12-24' } }), false);
});

test('ciclo mensal de 30 dias e vigência da assinatura', () => {
  assert.deepEqual(proximoCiclo('2026-12-21'), {
    ciclo_inicio: '2026-12-21', ciclo_ref: '2026-12-21', proximo_ciclo: '2027-01-20',
  });
  const agora = new Date('2026-12-21T12:00:00Z');
  assert.equal(assinaturaVigente({ status: 'ativa', proximo_vencimento: '2027-01-20T00:00:00Z' }, agora), true);
  assert.equal(assinaturaVigente({ status: 'inadimplente', proximo_vencimento: '2027-01-20T00:00:00Z' }, agora), false);
  assert.equal(assinaturaVigente({ status: 'ativa', proximo_vencimento: '2026-12-20T00:00:00Z' }, agora), false);
});

test('validarPlano/validarPacote rejeitam cadastros inválidos', () => {
  assert.throws(() => validarPlano({ nome: '', mensalidade: 100, inclusos: [{ servico_id: 'x' }] }), /nome do plano/);
  assert.throws(() => validarPlano({ nome: 'Plano', mensalidade: 100, inclusos: [] }), /ao menos um serviço/);
  assert.throws(() => validarPacote({ nome: 'Pacote', preco_fechado: -1, itens: [{ servico_id: 'x' }] }), /preço fechado/);
  assert.throws(() => validarPacote({ nome: 'Pacote', preco_fechado: 100, itens: [{ servico_id: 'x', quantidade: 0 }] }), /Quantidade/);
  const eco = economiaPacote([{ preco_base: 290, quantidade: 1 }, { preco_base: 360, quantidade: 2 }], 649);
  assert.equal(eco.preco_avulso, 1010);
  assert.equal(eco.economia, 361);
});

// ------------------------------------------------------------- integração
const urlTeste = process.env.CAROLSOL_TEST_DATABASE_URL;
const opcoes = { skip: !urlTeste && 'CAROLSOL_TEST_DATABASE_URL não definida (integração pulada)' };

test('receita completa: plano, pacote, espera, produto, material e atacado', opcoes, async () => {
  process.env.DATABASE_URL = urlTeste;
  process.env.SESSION_SECRET = process.env.SESSION_SECRET ?? 'segredo-de-teste';
  process.env.ADMIN_EMAIL = 'teste@carolsol.local';
  process.env.ADMIN_INITIAL_PASSWORD = 'senha-inicial-teste';
  process.env.WHATSAPP_MODE = 'teste';
  process.env.PAYMENTS_MODE = 'simulado';

  const { migrar } = await import('../scripts/migrate.js');
  const { seed } = await import('../scripts/seed.js');
  const { queryUm, query, transacao, fecharPool } = await import('../server/db.js');
  const { criarAgendamento, cancelarAgendamento, aprovarAvaliacao, horariosDisponiveis } = await import('../server/agenda.js');
  const { criarPixSinal, confirmarPagamentoSimulado } = await import('../server/pagamentos.js');
  const receita = await import('../server/receita.js');
  const { processarRenovacaoTx } = await import('../server/beneficio.js');
  const { adminConcluir, adminEntrar } = await import('../server/admin.js');
  const { criarSessaoCliente } = await import('../server/auth.js');
  const loja = await import('../server/loja.js');
  const { somarDias, dataLocalDe } = await import('../server/util.js');

  async function migrarESeedComRetry() {
    for (let tentativa = 1; tentativa <= 6; tentativa++) {
      try {
        await migrar();
        await seed();
        await seed();
        return;
      } catch (err) {
        const corrida = err.code === '40P01' || err.code === '23505' || err.code === '42P07'
          || /deadlock|already exists/i.test(err.message ?? '');
        if (!corrida || tentativa === 6) throw err;
        await new Promise((r) => setTimeout(r, 400 * tentativa));
      }
    }
  }

  async function primeiroHorarioLivre(duracaoMin, aPartirDe = 2) {
    for (let i = aPartirDe; i <= aPartirDe + 20; i++) {
      const data = somarDias(dataLocalDe(new Date()), i);
      if ([0, 6].includes(new Date(`${data}T12:00:00Z`).getUTCDay())) continue;
      const { horarios } = await horariosDisponiveis({ duracaoMin, data });
      if (horarios.length) return horarios[0].inicio;
    }
    throw new Error('Sem horário livre para o teste.');
  }

  const reqCliente = async (clienteId) => {
    const { cookie } = await criarSessaoCliente(clienteId);
    return { headers: { cookie: cookie.split(';')[0] } };
  };
  const adminLogin = await adminEntrar({ email: 'teste@carolsol.local', senha: 'senha-inicial-teste' })
    .catch(() => null);

  try {
    await migrarESeedComRetry();
    // Banco reutilizado entre rodadas: limpa os dados das clientes de teste.
    await query(`delete from agendamentos where cliente_id in
      (select id from clientes where telefone like '55149888810%')`);
    await query(`delete from assinaturas where cliente_id in
      (select id from clientes where telefone like '55149888810%')`);
    await query(`delete from pacote_compras where cliente_id in
      (select id from clientes where telefone like '55149888810%')`);
    await query(`delete from lista_espera where cliente_id in
      (select id from clientes where telefone like '55149888810%')`);
    await query(`delete from loja_pedidos where cliente_id in
      (select id from clientes where telefone like '55149888810%')`);
    await query(`update clientes set profissional = false, atacado_status = 'nenhum'
      where telefone like '55149888810%'`);
    const reqAdmin = adminLogin
      ? { headers: { cookie: adminLogin.cookie.split(';')[0] } }
      : await (async () => {
          const login = await adminEntrar({ email: 'teste@carolsol.local', senha: 'senha-inicial-teste' });
          return { headers: { cookie: login.cookie.split(';')[0] } };
        })();

    const servico = async (codigo) => queryUm('select * from servicos where codigo = $1', [codigo]);
    const ajusteId = async (codigo, rotulo) => {
      const s = await servico(codigo);
      const a = await queryUm('select id from ajustes where servico_id = $1 and rotulo = $2', [s.id, rotulo]);
      return a.id;
    };
    const opcionalId = async (codigo) => (await queryUm('select id from opcionais where codigo = $1', [codigo])).id;
    const eventoExiste = async (tipo, referencia) => {
      const r = await queryUm(
        'select count(*)::int as t from eventos where tipo = $1 and referencia = $2', [tipo, referencia]);
      return r.t > 0;
    };

    // ------------------------------------------------ plano de manutenção
    const planoFita = await queryUm(`select id from planos_manutencao where codigo = 'plano-fita'`);
    const assinaturaResp = await receita.assinarPlano({
      nome: 'Assinante Teste', telefone: '(14) 98888-1001', plano_id: planoFita.id,
    });
    assert.equal(assinaturaResp.assinatura.status, 'aguardando_pagamento');
    const assinaturaId = assinaturaResp.assinatura.id;
    const ativacao = await receita.confirmarPagamentoAssinatura(assinaturaId);
    assert.equal(ativacao.assinatura.status, 'ativa');
    assert.equal(ativacao.renovada, false);
    const creditoManut = ativacao.assinatura.creditos.find((c) => c.servico_nome.includes('Manutenção Fita'));
    assert.equal(creditoManut.restantes, 1);
    assert.ok(await eventoExiste('assinatura_criada', assinaturaId));

    const manutFita = await servico('manutencao-fita');
    const ajusteCabeca = await ajusteId('manutencao-fita', 'Cabeça toda — remoção + aplicação');
    const lavagem = await opcionalId('lavagem-escova');
    const slot1 = await primeiroHorarioLivre(420); // 360 do ajuste + 60 da lavagem
    const ag1 = await criarAgendamento({
      nome: 'Assinante Teste', telefone: '(14) 98888-1001', servicoId: manutFita.id,
      ajusteId: ajusteCabeca, opcionais: [lavagem], inicio: slot1, canal: 'site', beneficio: 'auto',
    });
    // Crédito cobre a base (360), desconto de 10% nos extras (50 → 45), sem sinal.
    assert.equal(Number(ag1.agendamento.preco_total), 45);
    assert.equal(Number(ag1.agendamento.sinal_valor), 0);
    assert.equal(ag1.agendamento.status, 'confirmado');
    assert.equal(ag1.beneficio.tipo, 'assinatura_credito');
    const comp = ag1.beneficio.componentes;
    assert.equal(comp.base + comp.extras_bruto - comp.desconto_extras - comp.cobertura_beneficio, comp.total);
    let credito = await queryUm('select * from assinatura_creditos where id = $1', [ag1.agendamento.assinatura_credito_id]);
    assert.equal(credito.quantidade_usada, 1);
    assert.ok(await eventoExiste('credito_usado', assinaturaId));

    // Cancelar devolve o crédito.
    await cancelarAgendamento({ agendamentoId: ag1.agendamento.id });
    credito = await queryUm('select * from assinatura_creditos where id = $1', [credito.id]);
    assert.equal(credito.quantidade_usada, 0);
    assert.ok(await eventoExiste('credito_devolvido', assinaturaId));

    // Consome de novo e força a renovação: fatura gera e benefícios pausam.
    const slot2 = await primeiroHorarioLivre(420);
    const ag2 = await criarAgendamento({
      nome: 'Assinante Teste', telefone: '(14) 98888-1001', servicoId: manutFita.id,
      ajusteId: ajusteCabeca, opcionais: [lavagem], inicio: slot2, canal: 'site', beneficio: 'auto',
    });
    assert.equal(Number(ag2.agendamento.preco_total), 45);
    // Simula a passagem do ciclo: processa a renovação 1h após o vencimento.
    await transacao(async (client) => {
      const a = (await client.query('select * from assinaturas where id = $1', [assinaturaId])).rows[0];
      const depoisDoVencimento = new Date(new Date(a.proximo_vencimento).getTime() + 3600000);
      await processarRenovacaoTx(client, a, depoisDoVencimento);
    });
    let assinatura = await queryUm('select * from assinaturas where id = $1', [assinaturaId]);
    assert.equal(assinatura.status, 'inadimplente');
    const faturaPendente = await queryUm(
      `select * from assinatura_faturas where assinatura_id = $1 and status = 'pendente'`, [assinaturaId]);
    assert.ok(faturaPendente, 'renovação deve gerar fatura simulada pendente');

    // Inadimplente: agendamento sai pelo preço cheio, com sinal.
    const acidificacao = await servico('acidificacao');
    const ajusteAcido = await ajusteId('acidificacao', 'Curto a médio');
    const slot3 = await primeiroHorarioLivre(120);
    const ag3 = await criarAgendamento({
      nome: 'Assinante Teste', telefone: '(14) 98888-1001', servicoId: acidificacao.id,
      ajusteId: ajusteAcido, inicio: slot3, canal: 'site', beneficio: 'auto',
    });
    assert.equal(Number(ag3.agendamento.preco_total), 150);
    assert.equal(Number(ag3.agendamento.sinal_valor), 45); // 30% de 150
    await cancelarAgendamento({ agendamentoId: ag3.agendamento.id });

    // Pagar a fatura renova os créditos do novo ciclo.
    const renovacao = await receita.confirmarPagamentoAssinatura(assinaturaId);
    assert.equal(renovacao.renovada, true);
    assert.equal(renovacao.assinatura.status, 'ativa');
    const creditoNovo = renovacao.assinatura.creditos.find((c) => c.servico_nome.includes('Manutenção Fita'));
    assert.equal(creditoNovo.restantes, 1);
    assert.ok(await eventoExiste('assinatura_renovada', assinaturaId));
    await cancelarAgendamento({ agendamentoId: ag2.agendamento.id });

    // ------------------------------------------------------------ pacote
    const pacoteTrat = await queryUm(`select id from pacotes where codigo = 'pacote-tratamentos'`);
    const compraResp = await receita.comprarPacote({
      nome: 'Cliente Pacote', telefone: '(14) 98888-1002', pacote_id: pacoteTrat.id,
    });
    const compraId = compraResp.compra.id;
    const compraPaga = await receita.confirmarPagamentoPacote(compraId);
    assert.equal(compraPaga.compra.status, 'ativa');
    assert.equal(compraPaga.compra.saldos[0].restantes, 3);
    assert.ok(await eventoExiste('pacote_comprado', compraId));

    const slot4 = await primeiroHorarioLivre(120);
    const ag4 = await criarAgendamento({
      nome: 'Cliente Pacote', telefone: '(14) 98888-1002', servicoId: acidificacao.id,
      ajusteId: ajusteAcido, inicio: slot4, canal: 'site', beneficio: 'pacote',
    });
    assert.equal(Number(ag4.agendamento.preco_total), 0);
    assert.equal(Number(ag4.agendamento.sinal_valor), 0);
    assert.equal(ag4.beneficio.tipo, 'pacote');
    const saldo = await queryUm('select * from pacote_saldos where id = $1', [ag4.agendamento.pacote_saldo_id]);
    assert.equal(saldo.quantidade_usada, 1);
    assert.ok(await eventoExiste('pacote_usado', compraId));

    // Expiração: validade vencida derruba o saldo e o preço volta ao cheio.
    await query(`update pacote_compras set validade_ate = now() - interval '1 hour' where id = $1`, [compraId]);
    const slot5 = await primeiroHorarioLivre(120);
    const ag5 = await criarAgendamento({
      nome: 'Cliente Pacote', telefone: '(14) 98888-1002', servicoId: acidificacao.id,
      ajusteId: ajusteAcido, inicio: slot5, canal: 'site', beneficio: 'auto',
    });
    assert.equal(Number(ag5.agendamento.preco_total), 150);
    const compraExpirada = await queryUm('select status from pacote_compras where id = $1', [compraId]);
    assert.equal(compraExpirada.status, 'expirada');
    await cancelarAgendamento({ agendamentoId: ag4.agendamento.id });
    await cancelarAgendamento({ agendamentoId: ag5.agendamento.id });

    // ----------------------------------------------------- lista de espera
    const corte = await servico('corte');
    const slotCorte = await primeiroHorarioLivre(90, 3);
    const agCorte = await criarAgendamento({
      nome: 'Cliente Ocupa', telefone: '(14) 98888-1003', servicoId: corte.id, inicio: slotCorte, canal: 'site',
    });
    const pixCorte = await criarPixSinal(agCorte.agendamento.id);
    await confirmarPagamentoSimulado(pixCorte.pagamento_id);

    const esperaResp = await receita.entrarNaEspera({
      nome: 'Cliente Espera', telefone: '(14) 98888-1004', servico_id: corte.id,
      periodo_preferencia: 'qualquer',
    });
    const esperaId = esperaResp.espera.id;
    assert.ok(await eventoExiste('espera_entrada', esperaId));

    const cancelamento = await cancelarAgendamento({ agendamentoId: agCorte.agendamento.id });
    assert.ok(cancelamento.oferta_espera, 'cancelar deve gerar oferta para a lista de espera');
    const oferta = await queryUm(
      `select * from espera_ofertas where espera_id = $1 and status = 'pendente'`, [esperaId]);
    assert.ok(oferta);
    assert.equal(new Date(oferta.inicio).getTime(), new Date(slotCorte).getTime());
    const horasAteExpirar = (new Date(oferta.expira_em).getTime() - Date.now()) / 3600000;
    assert.ok(horasAteExpirar > 0 && horasAteExpirar <= 2.01, `oferta expira em ~2h (veio ${horasAteExpirar})`);
    assert.ok(await eventoExiste('espera_oferta', esperaId));
    assert.ok(await eventoExiste('whatsapp_simulado', esperaId), 'mensagem registrada, nunca enviada em teste');

    const clienteEspera = await queryUm(`select id from clientes where telefone = '5514988881004'`);
    const aceite = await receita.aceitarOferta(await reqCliente(clienteEspera.id), oferta.id);
    assert.equal(new Date(aceite.agendamento.inicio).getTime(), new Date(slotCorte).getTime());
    const esperaFinal = await queryUm('select status from lista_espera where id = $1', [esperaId]);
    assert.equal(esperaFinal.status, 'aceita');
    assert.ok(await eventoExiste('espera_aceita', esperaId));
    await cancelarAgendamento({ agendamentoId: aceite.agendamento.id });

    // ------------------------------------------- produto na confirmação
    const slot6 = await primeiroHorarioLivre(360);
    const ag6 = await criarAgendamento({
      nome: 'Cliente Produto', telefone: '(14) 98888-1005', servicoId: manutFita.id,
      ajusteId: ajusteCabeca, inicio: slot6, canal: 'site', beneficio: 'nenhum',
    });
    const recomendados = await receita.recomendadosParaServico({
      servicoId: manutFita.id, agendamentoId: ag6.agendamento.id,
    });
    assert.ok(recomendados.produtos.length >= 1 && recomendados.produtos.length <= 2);
    assert.ok(recomendados.produtos.some((p) => p.slug === 'oleo-reparador-capilar'));
    assert.ok(await eventoExiste('produto_oferecido', ag6.agendamento.id));

    const oleo = recomendados.produtos.find((p) => p.slug === 'oleo-reparador-capilar');
    const estoqueAntes = (await queryUm('select estoque from loja_produtos where id = $1', [oleo.id])).estoque;
    const pedidoResp = await receita.aceitarProdutosAgendamento(
      { headers: {} }, ag6.agendamento.id, { itens: [{ produto_id: oleo.id, quantidade: 1 }] });
    const pedido = pedidoResp.pedido;
    assert.equal(pedido.endereco.retirada_salao, true);
    assert.equal(pedido.frete, 0);
    assert.equal(pedido.subtotal, 49.9);
    assert.equal(pedido.desconto_pix, 2.5); // 5% de 49,90
    assert.equal(pedido.total, 47.4);
    assert.equal(
      pedidoResp.componentes.subtotal - pedidoResp.componentes.desconto_cupom
        - pedidoResp.componentes.desconto_pix + pedidoResp.componentes.frete,
      pedidoResp.componentes.total);
    const estoqueDepois = (await queryUm('select estoque from loja_produtos where id = $1', [oleo.id])).estoque;
    assert.equal(Number(estoqueDepois), Number(estoqueAntes) - 1, 'estoque reservado no pedido de retirada');
    assert.ok(await eventoExiste('produto_aceito', ag6.agendamento.id));
    const pago = await loja.confirmarPagamentoPedido(pedido.id);
    assert.equal(pago.pedido.status, 'pago');
    await cancelarAgendamento({ agendamentoId: ag6.agendamento.id });

    // ------------------------------------------------ combo baixa material
    const comboFita = await servico('combo-fita');
    assert.ok(comboFita.material_produto_id, 'seed vincula material ao combo-fita');
    const varianteMaterial = await queryUm(
      'select * from loja_variantes where id = $1', [comboFita.material_variante_id]);
    const slotAv = await primeiroHorarioLivre(15);
    const agAv = await criarAgendamento({
      nome: 'Cliente Combo', telefone: '(14) 98888-1006', servicoId: comboFita.id,
      grade: { comprimento: '60/65/70 cm', gramas: 150 }, inicio: slotAv, canal: 'site',
    });
    assert.equal(agAv.tipo, 'avaliacao');
    const pixAv = await criarPixSinal(agAv.agendamento.id);
    await confirmarPagamentoSimulado(pixAv.pagamento_id);
    const aprovacao = await aprovarAvaliacao(agAv.agendamento.id);
    const slotCombo = await primeiroHorarioLivre(180);
    const agCombo = await criarAgendamento({
      nome: 'Cliente Combo', telefone: '(14) 98888-1006', servicoId: comboFita.id,
      grade: { comprimento: '60/65/70 cm', gramas: 150 }, inicio: slotCombo, canal: 'site',
      liberacaoToken: aprovacao.token,
    });
    assert.equal(agCombo.agendamento.status, 'confirmado'); // combo-fita sem sinal
    const conclusao = await adminConcluir(reqAdmin, agCombo.agendamento.id, {});
    assert.equal(conclusao.material.baixado, true);
    assert.equal(conclusao.material.produto_nome, 'Fibra Russa Lisa Natural');
    const varianteDepois = await queryUm('select estoque from loja_variantes where id = $1', [varianteMaterial.id]);
    assert.equal(Number(varianteDepois.estoque), Number(varianteMaterial.estoque) - 1);
    assert.equal(conclusao.ficha.detalhes.material.baixado, true);
    assert.ok(await eventoExiste('material_baixado', agCombo.agendamento.id));
    const movimento = await queryUm(
      `select count(*)::int as t from loja_estoque_movimentos
       where produto_id = $1 and tipo = 'saida' and motivo like 'Material do combo%'`,
      [comboFita.material_produto_id]);
    assert.ok(movimento.t >= 1);

    // ------------------------------------------------------------ atacado
    const solicitacao = await receita.solicitarAtacado({ headers: {} }, {
      nome: 'Profissional Teste', telefone: '(14) 98888-1007', mensagem: 'Sou cabeleireira em Bauru.',
    });
    assert.equal(solicitacao.ja_aprovado, false);
    const clienteAtacado = await queryUm(`select * from clientes where telefone = '5514988881007'`);
    assert.equal(clienteAtacado.atacado_status, 'solicitado');
    assert.ok(await eventoExiste('atacado_solicitado', clienteAtacado.id));

    const reqAtacado = await reqCliente(clienteAtacado.id);
    const antes = await loja.listarProdutosLoja(reqAtacado, {});
    const oleoAntes = antes.produtos.find((p) => p.slug === 'oleo-reparador-capilar');
    assert.equal(oleoAntes.atacado, undefined, 'atacado não aparece antes da aprovação');

    await receita.adminDecidirAtacado(reqAdmin, clienteAtacado.id, true);
    assert.ok(await eventoExiste('atacado_aprovado', clienteAtacado.id));
    const depois = await loja.listarProdutosLoja(reqAtacado, {});
    const oleoDepois = depois.produtos.find((p) => p.slug === 'oleo-reparador-capilar');
    assert.equal(oleoDepois.atacado.preco, 39.9);
    assert.equal(oleoDepois.atacado.qtd_minima, 6);

    const sacolaAtacado = await loja.validarSacola({
      itens: [{ produto_id: oleoDepois.id, quantidade: 6 }],
      cliente: { ...clienteAtacado, profissional: true },
    });
    assert.equal(sacolaAtacado.linhas[0].preco_unitario, 39.9);
    assert.equal(sacolaAtacado.linhas[0].atacado_aplicado, true);
    const sacolaVarejo = await loja.validarSacola({
      itens: [{ produto_id: oleoDepois.id, quantidade: 6 }],
      cliente: { ...clienteAtacado, profissional: false },
    });
    assert.equal(sacolaVarejo.linhas[0].preco_unitario, 49.9);
    assert.equal(sacolaVarejo.linhas[0].atacado_aplicado, false);

    // Relatório de receita recorrente simulada responde com números.
    const relatorio = await receita.adminRelatorioReceita(reqAdmin);
    assert.equal(relatorio.simulado, true);
    assert.ok(relatorio.assinaturas_ativas >= 1);
    assert.ok(relatorio.receita_recorrente_mensal_simulada >= 159);
  } finally {
    await fecharPool();
  }
});
