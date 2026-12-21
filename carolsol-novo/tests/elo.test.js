// Testes do Projeto Elo (Etapa 3).
// Parte pura (protocolos, trava de ordem, validações) roda sempre.
// Parte de integração (doação ponta a ponta, triagem, acompanhamento,
// solicitação, transparência) só com CAROLSOL_TEST_DATABASE_URL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  transicaoDoacaoValida, transicaoSolicitacaoValida,
  protocoloDoacao, protocoloSolicitacao,
  validarDoacao, validarSolicitacao, validarTransparencia, mesAtualLocal,
} from '../server/elo-regras.js';

// ------------------------------------------------------------------ protocolos
test('protocolos: formato ELO-AAAA-NNNN e ELO-SOL-AAAA-NNNN', () => {
  assert.equal(protocoloDoacao(2026, 7), 'ELO-2026-0007');
  assert.equal(protocoloDoacao(2026, 1234), 'ELO-2026-1234');
  assert.equal(protocoloSolicitacao(2026, 3), 'ELO-SOL-2026-0003');
});

// ------------------------------------------------------------ trava de ordem
test('doação: avança uma etapa por vez, nunca pula nem volta', () => {
  assert.equal(transicaoDoacaoValida('recebida', 'em_triagem'), true);
  assert.equal(transicaoDoacaoValida('em_triagem', 'aprovada'), true);
  assert.equal(transicaoDoacaoValida('aprovada', 'em_preparo'), true);
  assert.equal(transicaoDoacaoValida('em_preparo', 'entregue'), true);
  assert.equal(transicaoDoacaoValida('recebida', 'aprovada'), false);
  assert.equal(transicaoDoacaoValida('recebida', 'entregue'), false);
  assert.equal(transicaoDoacaoValida('entregue', 'em_triagem'), false);
  assert.equal(transicaoDoacaoValida('recebida', 'recebida'), false);
});

test('doação: recusar só antes do preparo', () => {
  assert.equal(transicaoDoacaoValida('recebida', 'recusada'), true);
  assert.equal(transicaoDoacaoValida('em_triagem', 'recusada'), true);
  assert.equal(transicaoDoacaoValida('em_preparo', 'recusada'), false);
  assert.equal(transicaoDoacaoValida('entregue', 'recusada'), false);
});

test('solicitação: avança uma etapa por vez; recusar só na análise', () => {
  assert.equal(transicaoSolicitacaoValida('recebida', 'em_analise'), true);
  assert.equal(transicaoSolicitacaoValida('em_analise', 'aprovada'), true);
  assert.equal(transicaoSolicitacaoValida('aprovada', 'atendida'), true);
  assert.equal(transicaoSolicitacaoValida('recebida', 'aprovada'), false);
  assert.equal(transicaoSolicitacaoValida('aprovada', 'recusada'), false);
  assert.equal(transicaoSolicitacaoValida('atendida', 'em_analise'), false);
});

// ----------------------------------------------------------------- validações
test('doação: valida tipo, nome, e-mail e descrição do cabelo', () => {
  assert.throws(() => validarDoacao({ tipo: 'outro', nome: 'Maria' }), /Escolha o que você quer doar/);
  assert.throws(() => validarDoacao({ tipo: 'cabelo', nome: 'M', descricao: '30cm' }), /Informe seu nome/);
  assert.throws(() => validarDoacao({ tipo: 'cabelo', nome: 'Maria' }), /Conte um pouco sobre o cabelo/);
  assert.throws(() => validarDoacao({ tipo: 'peruca', nome: 'Maria', email: 'invalido' }), /e-mail/);
  const ok = validarDoacao({ tipo: 'cabelo', nome: 'Maria', descricao: '30cm sem química' });
  assert.equal(ok.tipo, 'cabelo');
});

test('solicitação: exige nome e necessidade com detalhe', () => {
  assert.throws(() => validarSolicitacao({ nome: 'Ana', necessidade: 'curta' }), /necessidade/);
  const ok = validarSolicitacao({ nome: 'Ana', necessidade: 'Preciso de peruca castanha durante o tratamento' });
  assert.equal(ok.nome, 'Ana');
});

test('transparência: números inteiros não negativos; mês local AAAA-MM', () => {
  assert.deepEqual(
    validarTransparencia({ perucas_entregues: 851, mulheres_atendidas: 1201, parceiros: 46 }),
    { perucas_entregues: 851, mulheres_atendidas: 1201, parceiros: 46 });
  assert.throws(() => validarTransparencia({ perucas_entregues: -1, mulheres_atendidas: 0, parceiros: 0 }), /número válido/);
  assert.match(mesAtualLocal(new Date('2026-12-21T12:00:00Z')), /^\d{4}-\d{2}$/);
});

// --------------------------------------------------------------- integração
const urlTeste = process.env.CAROLSOL_TEST_DATABASE_URL;
const opcoesIntegracao = { skip: !urlTeste && 'CAROLSOL_TEST_DATABASE_URL não definida (integração do Elo pulada)' };

test('elo: doação, triagem com trava, acompanhamento, solicitação e transparência ponta a ponta', opcoesIntegracao, async () => {
  process.env.DATABASE_URL = urlTeste;
  process.env.SESSION_SECRET = process.env.SESSION_SECRET ?? 'segredo-de-teste';
  process.env.ADMIN_EMAIL = 'teste@carolsol.local';
  process.env.ADMIN_INITIAL_PASSWORD = 'senha-inicial-teste';
  process.env.WHATSAPP_MODE = 'teste';
  process.env.PAYMENTS_MODE = 'simulado';

  const { migrar } = await import('../scripts/migrate.js');
  const { seed } = await import('../scripts/seed.js');
  const { queryUm, query, fecharPool } = await import('../server/db.js');
  const elo = await import('../server/elo.js');
  const { criarSessaoAdmin, criarSessaoCliente } = await import('../server/auth.js');

  function reqComCookie(cookie) {
    return { headers: { cookie: cookie.split(';')[0] } };
  }

  const sufixo = String(Date.now() % 10000).padStart(4, '0');
  const telefoneDoadora = `(14) 96666-${sufixo}`;
  const telefoneDigitos = `551496666${sufixo}`;

  async function migrarESeedComRetry() {
    for (let tentativa = 1; tentativa <= 6; tentativa++) {
      try {
        await migrar();
        await seed();
        await seed();
        return;
      } catch (err) {
        // Arquivos de integração rodam em paralelo no mesmo banco: além de
        // deadlock, a criação simultânea de tabelas pode gerar 23505/42P07.
        const corrida = err.code === '40P01' || err.code === '23505' || err.code === '42P07'
          || /deadlock|already exists/i.test(err.message ?? '');
        if (!corrida || tentativa === 6) throw err;
        await new Promise((r) => setTimeout(r, 400 * tentativa));
      }
    }
  }

  try {
    await migrarESeedComRetry();

    // Transparência pública semeada com os números atuais
    const transp = await elo.transparenciaPublica();
    assert.ok(transp.transparencia.perucas_entregues >= 850);
    assert.ok(transp.transparencia.mulheres_atendidas >= 1200);
    assert.ok(transp.transparencia.parceiros >= 45);

    // Doar gera protocolo e aparece no painel
    const doacaoResp = await elo.criarDoacao({
      tipo: 'cabelo', nome: 'Doadora Teste', whatsapp: telefoneDoadora,
      descricao: 'Cabelo de 35 cm, sem química, já cortado e amarrado.',
    });
    const doacao = doacaoResp.doacao;
    assert.match(doacao.protocolo, /^ELO-\d{4}-\d{4}$/);
    assert.equal(doacao.status, 'recebida');

    const admin = await queryUm("select id from admin_usuarios where email = 'teste@carolsol.local'");
    const sessaoAdmin = await criarSessaoAdmin(admin.id);
    const reqAdmin = reqComCookie(sessaoAdmin.cookie);
    const lista = await elo.adminListarDoacoes(reqAdmin, '');
    assert.ok(lista.doacoes.some((d) => d.protocolo === doacao.protocolo), 'doação deveria aparecer no painel');

    // Triagem: trava de ordem + avanço etapa a etapa
    await assert.rejects(
      elo.adminMudarStatusDoacao(reqAdmin, doacao.id, { status: 'aprovada' }),
      /uma etapa por vez/);
    const triagem = await elo.adminMudarStatusDoacao(reqAdmin, doacao.id, { status: 'em_triagem' });
    assert.equal(triagem.doacao.status, 'em_triagem');
    await elo.adminMudarStatusDoacao(reqAdmin, doacao.id, { status: 'aprovada' });
    await elo.adminMudarStatusDoacao(reqAdmin, doacao.id, { status: 'em_preparo' });
    const entregue = await elo.adminMudarStatusDoacao(reqAdmin, doacao.id, { status: 'entregue' });
    assert.equal(entregue.doacao.status, 'entregue');
    const eventos = await query('select tipo from eventos where referencia = $1', [doacao.id]);
    assert.ok(eventos.rows.some((e) => e.tipo === 'elo_doacao_recebida'));
    assert.ok(eventos.rows.some((e) => e.tipo === 'elo_status'));

    // Doadora acompanha na Minha área (mesmo login) e por protocolo público
    const cliente = await queryUm('select * from clientes where telefone = $1', [telefoneDigitos]);
    assert.ok(cliente, 'perfil automático da doadora deveria existir');
    const sessaoCliente = await criarSessaoCliente(cliente.id);
    const reqCliente = reqComCookie(sessaoCliente.cookie);
    const meu = await elo.meuElo(reqCliente);
    assert.ok(meu.doacoes.some((d) => d.protocolo === doacao.protocolo && d.status === 'entregue'));
    const acompanhamento = await elo.acompanharElo({ protocolo: doacao.protocolo, whatsapp: telefoneDoadora });
    assert.equal(acompanhamento.doacao.status, 'entregue');
    await assert.rejects(
      elo.acompanharElo({ protocolo: doacao.protocolo, whatsapp: '(14) 90000-0000' }),
      /Não encontramos/);

    // Solicitação ponta a ponta
    const solResp = await elo.criarSolicitacao({
      nome: 'Solicitante Teste', whatsapp: telefoneDoadora,
      necessidade: 'Estou em tratamento e gostaria de uma peruca castanha de comprimento médio.',
    });
    assert.match(solResp.solicitacao.protocolo, /^ELO-SOL-\d{4}-\d{4}$/);
    await assert.rejects(
      elo.adminMudarStatusSolicitacao(reqAdmin, solResp.solicitacao.id, { status: 'atendida' }),
      /uma etapa por vez/);
    await elo.adminMudarStatusSolicitacao(reqAdmin, solResp.solicitacao.id, { status: 'em_analise' });
    await elo.adminMudarStatusSolicitacao(reqAdmin, solResp.solicitacao.id, { status: 'aprovada' });
    const atendida = await elo.adminMudarStatusSolicitacao(reqAdmin, solResp.solicitacao.id, { status: 'atendida' });
    assert.equal(atendida.solicitacao.status, 'atendida');
    const meu2 = await elo.meuElo(reqCliente);
    assert.ok(meu2.solicitacoes.some((s) => s.protocolo === solResp.solicitacao.protocolo));

    // Transparência editável reflete na página pública
    const antes = (await elo.transparenciaPublica()).transparencia;
    await elo.adminSalvarTransparencia(reqAdmin, {
      perucas_entregues: antes.perucas_entregues + 1,
      mulheres_atendidas: antes.mulheres_atendidas + 1,
      parceiros: antes.parceiros,
    });
    const depois = (await elo.transparenciaPublica()).transparencia;
    assert.equal(depois.perucas_entregues, antes.perucas_entregues + 1);
    assert.equal(depois.mulheres_atendidas, antes.mulheres_atendidas + 1);
  } finally {
    await fecharPool();
  }
});
