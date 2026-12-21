// Integração com banco real — só roda se CAROLSOL_TEST_DATABASE_URL existir
// (banco descartável de teste). Sem a variável, os testes são pulados.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const urlTeste = process.env.CAROLSOL_TEST_DATABASE_URL;
const opcoes = { skip: !urlTeste && 'CAROLSOL_TEST_DATABASE_URL não definida (integração pulada)' };

test('migrate + seed + agendamento + conflito de agenda', opcoes, async () => {
  process.env.DATABASE_URL = urlTeste;
  process.env.SESSION_SECRET = process.env.SESSION_SECRET ?? 'segredo-de-teste';
  process.env.ADMIN_EMAIL = 'teste@carolsol.local';
  process.env.ADMIN_INITIAL_PASSWORD = 'senha-inicial-teste';
  process.env.WHATSAPP_MODE = 'teste';
  process.env.PAYMENTS_MODE = 'simulado';

  const { migrar } = await import('../scripts/migrate.js');
  const { seed } = await import('../scripts/seed.js');
  const { queryUm, query, fecharPool } = await import('../server/db.js');
  const { criarAgendamento, aprovarAvaliacao, horariosDisponiveis } = await import('../server/agenda.js');
  const { criarPixSinal, confirmarPagamentoSimulado } = await import('../server/pagamentos.js');
  const { somarDias, dataLocalDe } = await import('../server/util.js');

  // Arquivos de integração rodam em paralelo no mesmo banco: migrate/seed
  // simultâneos podem gerar deadlock/corrida de DDL — tenta de novo.
  async function migrarESeedComRetry() {
    for (let tentativa = 1; tentativa <= 6; tentativa++) {
      try {
        await migrar();
        await seed();
        await seed(); // idempotência: segunda rodada não duplica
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

    const servicos = await queryUm('select count(*)::int as total from servicos');
    assert.ok(servicos.total >= 20, `esperado ao menos 20 serviços do seed, veio ${servicos.total}`);
    const grades = await queryUm('select count(*)::int as total from grade_precos');
    assert.ok(grades.total >= 48, `esperado ao menos 48 células de grade, veio ${grades.total}`);

    // Próximo dia útil com vaga livre para a duração pedida (robusto em banco reutilizado)
    async function primeiroHorarioLivre(duracaoMin, aPartirDe = 1) {
      for (let i = aPartirDe; i <= aPartirDe + 14; i++) {
        const data = somarDias(dataLocalDe(new Date()), i);
        if ([0, 6].includes(new Date(`${data}T12:00:00Z`).getUTCDay())) continue;
        const { horarios } = await horariosDisponiveis({ duracaoMin, data });
        if (horarios.length) return { data, inicio: horarios[0].inicio };
      }
      throw new Error('Sem horário livre para o teste.');
    }

    const corte = await queryUm(`select id from servicos where codigo = 'corte'`);
    const slotCorte = await primeiroHorarioLivre(90);
    const inicio = slotCorte.inicio;
    const r1 = await criarAgendamento({
      nome: 'Cliente Teste', telefone: '(14) 99999-0001', servicoId: corte.id, inicio, canal: 'site',
    });
    assert.equal(r1.agendamento.status, 'aguardando_sinal'); // corte tem sinal 30%
    assert.equal(Number(r1.agendamento.sinal_valor), 54);

    // Conflito: mesmo horário para outra cliente deve falhar
    await assert.rejects(
      criarAgendamento({
        nome: 'Outra Cliente', telefone: '(14) 99999-0002', servicoId: corte.id, inicio, canal: 'site',
      }),
      /não está mais disponível|acabou de ser reservado/);

    // Pix simulado confirma e agenda lembretes
    const pix = await criarPixSinal(r1.agendamento.id);
    assert.equal(pix.ambiente_teste, true);
    const confirmado = await confirmarPagamentoSimulado(pix.pagamento_id);
    assert.equal(confirmado.agendamento.status, 'confirmado');
    assert.equal(confirmado.agendamento.sinal_status, 'simulado_pago');
    const lembretes = await query(
      'select tipo from lembretes where agendamento_id = $1 order by agendado_para', [r1.agendamento.id]);
    assert.ok(lembretes.rows.some((l) => l.tipo === 'confirmacao'));

    // Serviço com avaliação: agenda avaliação, aprova e libera o final com abatimento
    const combo = await queryUm(`select id from servicos where codigo = 'combo-ponto'`);
    const slotAv = await primeiroHorarioLivre(15);
    const rAv = await criarAgendamento({
      nome: 'Cliente Teste', telefone: '(14) 99999-0001', servicoId: combo.id,
      grade: { comprimento: '60/65/70 cm', gramas: 200 }, inicio: slotAv.inicio, canal: 'site',
    });
    assert.equal(rAv.tipo, 'avaliacao');
    assert.equal(Number(rAv.agendamento.preco_total), 40);
    const pixAv = await criarPixSinal(rAv.agendamento.id);
    await confirmarPagamentoSimulado(pixAv.pagamento_id);
    const aprovacao = await aprovarAvaliacao(rAv.agendamento.id);
    assert.ok(aprovacao.link.includes('liberacao='));

    const slotFinal = await primeiroHorarioLivre(240);
    const rFinal = await criarAgendamento({
      nome: 'Cliente Teste', telefone: '(14) 99999-0001', servicoId: combo.id,
      grade: { comprimento: '60/65/70 cm', gramas: 200 }, inicio: slotFinal.inicio, canal: 'site',
      liberacaoToken: aprovacao.token,
    });
    assert.equal(Number(rFinal.agendamento.preco_total), 500);
    assert.equal(Number(rFinal.agendamento.sinal_valor), 10); // 50 - 40 abatidos
    assert.equal(rFinal.agendamento.avaliacao_id, rAv.agendamento.id);
  } finally {
    await fecharPool();
  }
});
