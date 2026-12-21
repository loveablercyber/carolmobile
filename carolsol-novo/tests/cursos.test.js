// Testes da Invisible Academy (Etapa 3).
// Parte pura (preço da matrícula, cupom com escopo, progresso, certificado,
// vídeo incorporado) roda sempre. Parte de integração (matrícula ponta a
// ponta, acesso, progresso, certificado, kit, cupom, Admin) só com
// CAROLSOL_TEST_DATABASE_URL, como em tests/loja.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  precoCursoVigente, calcularMatricula, progressoPercentual,
  certificadoElegivel, proximaAula, videoIncorporado,
  gerarCodigoCertificado, codigoCertificadoValidoFormato,
} from '../server/cursos-precos.js';

// ------------------------------------------------------------------- preços
test('curso: promocional menor manda; promocional maior é ignorado', () => {
  assert.equal(precoCursoVigente({ preco: 297, preco_promocional: 247 }).preco, 247);
  assert.equal(precoCursoVigente({ preco: 297, preco_promocional: 350 }).preco, 297);
  assert.equal(precoCursoVigente({ preco: 297 }).preco, 297);
});

test('matrícula: curso + kit − cupom, componentes somando ao total', () => {
  const r = calcularMatricula({
    curso: { preco: 297, kit_preco: null },
    produtoKit: { preco: 149.9 },
    comKit: true,
    cupom: { tipo: 'percentual', valor: 10, minimo: 0, ativo: true, usos: 0, escopo: 'curso', codigo: 'ALUNA10' },
  });
  assert.equal(r.preco_curso, 297);
  assert.equal(r.desconto_cupom, 29.7);
  assert.equal(r.preco_kit, 149.9);
  assert.equal(r.valor_total, 417.2);
  const soma = r.componentes.slice(0, -1).reduce((acc, c) => acc + c.valor, 0);
  assert.equal(Math.round(soma * 100), Math.round(r.valor_total * 100));
});

test('matrícula: kit_preco do curso manda sobre o preço do produto', () => {
  const r = calcularMatricula({
    curso: { preco: 100, kit_preco: 99 },
    produtoKit: { preco: 149.9 },
    comKit: true,
  });
  assert.equal(r.preco_kit, 99);
  assert.equal(r.valor_total, 199);
});

test('cupom: escopo loja é recusado no curso; curso e ambos aceitos', () => {
  const base = { tipo: 'percentual', valor: 10, minimo: 0, ativo: true, usos: 0, codigo: 'X10' };
  assert.throws(
    () => calcularMatricula({ curso: { preco: 200 }, cupom: { ...base, escopo: 'loja' } }),
    /só para a loja/);
  assert.equal(calcularMatricula({ curso: { preco: 200 }, cupom: { ...base, escopo: 'curso' } }).desconto_cupom, 20);
  assert.equal(calcularMatricula({ curso: { preco: 200 }, cupom: { ...base, escopo: 'ambos' } }).desconto_cupom, 20);
});

// ------------------------------------------------------------------ progresso
test('progresso: percentual arredonda e certificado exige 100%', () => {
  assert.equal(progressoPercentual({ totalAulas: 24, aulasConcluidas: 12 }), 50);
  assert.equal(progressoPercentual({ totalAulas: 3, aulasConcluidas: 1 }), 33);
  assert.equal(progressoPercentual({ totalAulas: 0, aulasConcluidas: 0 }), 0);
  assert.equal(certificadoElegivel({ totalAulas: 24, aulasConcluidas: 23 }), false);
  assert.equal(certificadoElegivel({ totalAulas: 24, aulasConcluidas: 24 }), true);
  assert.equal(certificadoElegivel({ totalAulas: 0, aulasConcluidas: 0 }), false);
});

test('continuar de onde parou: primeira aula não concluída', () => {
  const aulas = [{ id: 'a1' }, { id: 'a2' }, { id: 'a3' }];
  assert.equal(proximaAula(aulas, ['a1']).id, 'a2');
  assert.equal(proximaAula(aulas, ['a1', 'a2', 'a3']), null);
  assert.equal(proximaAula(aulas, []).id, 'a1');
});

// ---------------------------------------------------------------------- vídeo
test('vídeo: YouTube e Vimeo viram embed oficial; MP4 vira vídeo direto', () => {
  assert.deepEqual(
    videoIncorporado('https://www.youtube.com/watch?v=abc123XYZ_-'),
    { tipo: 'iframe', src: 'https://www.youtube-nocookie.com/embed/abc123XYZ_-', provedor: 'youtube' });
  assert.equal(videoIncorporado('https://youtu.be/abc123XYZ_-').provedor, 'youtube');
  assert.deepEqual(
    videoIncorporado('https://vimeo.com/123456789'),
    { tipo: 'iframe', src: 'https://player.vimeo.com/video/123456789', provedor: 'vimeo' });
  assert.equal(videoIncorporado('https://exemplo.com/aula.mp4').tipo, 'video');
  assert.equal(videoIncorporado(''), null);
  assert.equal(videoIncorporado('javascript:alert(1)'), null);
  assert.equal(videoIncorporado('https://exemplo.com/pagina'), null);
});

// ---------------------------------------------------------------- certificado
test('certificado: código no formato IA-AAAA-XXXXXX', () => {
  const codigo = gerarCodigoCertificado(2026, () => 0.5);
  assert.match(codigo, /^IA-2026-[A-Z2-9]{6}$/);
  assert.equal(codigoCertificadoValidoFormato(codigo), true);
  assert.equal(codigoCertificadoValidoFormato('IA-2026-ABC'), false);
  assert.equal(codigoCertificadoValidoFormato('qualquer'), false);
});

// --------------------------------------------------------------- integração
const urlTeste = process.env.CAROLSOL_TEST_DATABASE_URL;
const opcoesIntegracao = { skip: !urlTeste && 'CAROLSOL_TEST_DATABASE_URL não definida (integração de cursos pulada)' };

test('cursos: matrícula, acesso, progresso, certificado, kit, cupom e Admin ponta a ponta', opcoesIntegracao, async () => {
  process.env.DATABASE_URL = urlTeste;
  process.env.SESSION_SECRET = process.env.SESSION_SECRET ?? 'segredo-de-teste';
  process.env.ADMIN_EMAIL = 'teste@carolsol.local';
  process.env.ADMIN_INITIAL_PASSWORD = 'senha-inicial-teste';
  process.env.WHATSAPP_MODE = 'teste';
  process.env.PAYMENTS_MODE = 'simulado';

  const { migrar } = await import('../scripts/migrate.js');
  const { seed } = await import('../scripts/seed.js');
  const { queryUm, query, fecharPool } = await import('../server/db.js');
  const cursos = await import('../server/cursos.js');
  const { criarSessaoAdmin, criarSessaoCliente } = await import('../server/auth.js');

  function reqComCookie(cookie) {
    return { headers: { cookie: cookie.split(';')[0] } };
  }

  const sufixo = String(Date.now() % 10000).padStart(4, '0');
  const telefoneTeste = `(14) 97777-${sufixo}`;
  const telefoneDigitos = `551497777${sufixo}`;

  async function migrarESeedComRetry() {
    for (let tentativa = 1; tentativa <= 6; tentativa++) {
      try {
        await migrar();
        await seed();
        await seed(); // idempotência (grade preservada)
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

    // Seed: 5 cursos ativos; Métodos Clássicos com 24 aulas e preço real
    const lista = await cursos.listarCursosPublicos({ headers: {} });
    assert.equal(lista.cursos.length, 5);
    const classicos = lista.cursos.find((c) => c.slug === 'mega-hair-metodos-classicos');
    assert.equal(classicos.preco, 297);
    assert.equal(classicos.carga_horas, 30);
    assert.equal(classicos.total_aulas, 24);
    assert.ok(classicos.kit, 'Métodos Clássicos deveria ter kit vinculado');
    assert.ok(lista.cursos.every((c) => c.preco > 0 && c.total_aulas > 0), 'preço e aulas visíveis na vitrine');

    // Grade pública: títulos visíveis, conteúdo fechado; preview acessível
    const detalhe = await cursos.buscarCursoPublico({ headers: {} }, 'mega-hair-metodos-classicos');
    assert.equal(detalhe.grade.length, 4);
    const todasAulas = detalhe.grade.flatMap((m) => m.aulas);
    assert.equal(todasAulas.length, 24);
    const preview = todasAulas.find((a) => a.gratuita_preview);
    const paga = todasAulas.find((a) => !a.gratuita_preview);
    assert.ok(preview && preview.acessivel);
    assert.equal(paga.acessivel, false);
    const aulaPreview = await cursos.buscarAulaAluno({ headers: {} }, preview.id);
    assert.ok(aulaPreview.aula.conteudo_texto, 'preview deveria trazer o conteúdo');
    await assert.rejects(cursos.buscarAulaAluno({ headers: {} }, paga.id), /exclusiva para alunas/);

    // Matrícula com kit + cupom de curso (ALUNA10: 10% sobre o curso)
    const kitAntes = await queryUm('select estoque from loja_produtos where id = $1', [classicos.kit.produto_id]);
    const matriculaResp = await cursos.matricular({
      curso_id: classicos.id, nome: 'Aluna Teste', telefone: telefoneTeste,
      com_kit: true, cupom_codigo: 'ALUNA10',
    });
    const m = matriculaResp.matricula;
    assert.equal(m.status, 'aguardando_pagamento');
    assert.equal(m.preco_curso, 297);
    assert.equal(m.desconto_cupom, 29.7);
    assert.equal(m.preco_kit, 149.9);
    assert.equal(m.valor_total, 417.2); // retirada no salão: sem frete
    assert.ok(m.pix_copia_cola.includes('TESTE'));
    assert.ok(matriculaResp.pedido_kit?.numero.match(/^SHC-\d{4}-\d{4}$/), 'kit deveria gerar pedido na loja');
    const pedidoKit = await queryUm('select * from loja_pedidos where id = $1', [m.pedido_kit_id]);
    assert.equal(Number(pedidoKit.total), 149.9);
    assert.equal(pedidoKit.endereco.retirada_salao, true, 'kit sem endereço é retirada no salão');
    assert.equal(pedidoKit.status, 'aguardando_pagamento');
    const kitDepois = await queryUm('select estoque from loja_produtos where id = $1', [classicos.kit.produto_id]);
    assert.equal(Number(kitDepois.estoque), Number(kitAntes.estoque) - 1);

    // Cupom só de loja é recusado no curso
    const clienteRow = await queryUm('select * from clientes where telefone = $1', [telefoneDigitos]);
    assert.ok(clienteRow, 'perfil automático pelo WhatsApp deveria existir');
    await assert.rejects(
      cursos.cotarMatricula({ curso_id: classicos.id, cupom_codigo: 'BEMVINDA10' }),
      /só para a loja/);

    // Antes do pagamento: aula paga continua fechada para a aluna
    const sessaoCliente = await criarSessaoCliente(clienteRow.id);
    const reqCliente = reqComCookie(sessaoCliente.cookie);
    await assert.rejects(cursos.buscarAulaAluno(reqCliente, paga.id), /aguarda o pagamento/);

    // Pix simulado ativa matrícula + pedido do kit
    const pagaResp = await cursos.confirmarPagamentoMatricula(m.id);
    assert.equal(pagaResp.matricula.status, 'ativa');
    assert.equal(pagaResp.matricula.valor_pago, 417.2);
    const pedidoPago = await queryUm('select status, pagamento_status from loja_pedidos where id = $1', [m.pedido_kit_id]);
    assert.equal(pedidoPago.status, 'pago');
    assert.equal(pedidoPago.pagamento_status, 'simulado_pago');
    const cupom = await queryUm("select usos from loja_cupons where codigo = 'ALUNA10'");
    assert.ok(Number(cupom.usos) >= 1, 'uso do cupom conta no pagamento');

    // Acesso liberado + progresso salva posição e percentual
    const aulaLiberada = await cursos.buscarAulaAluno(reqCliente, paga.id);
    assert.ok(aulaLiberada.aula.conteudo_texto);
    const prog1 = await cursos.salvarProgressoAula(reqCliente, paga.id, { posicao_segundos: 120 });
    assert.equal(prog1.progresso.posicao_segundos, 120);
    assert.equal(prog1.progresso.concluida, false);
    const prog2 = await cursos.salvarProgressoAula(reqCliente, paga.id, { concluida: true });
    assert.equal(prog2.curso_progresso.aulas_concluidas, 1);
    assert.equal(prog2.curso_progresso.percentual, 4); // 1/24
    assert.equal(prog2.certificado, null);

    // Meus cursos: continuar de onde parou aponta a próxima aula
    const meus = await cursos.meusCursos(reqCliente);
    assert.equal(meus.cursos.length, 1);
    assert.ok(meus.cursos[0].progresso.proxima_aula_id);
    assert.notEqual(meus.cursos[0].progresso.proxima_aula_id, paga.id);

    // Concluir 100% emite certificado com código único
    let certificado = null;
    for (const aula of todasAulas) {
      const r = await cursos.salvarProgressoAula(reqCliente, aula.id, { concluida: true });
      if (r.certificado) certificado = r.certificado;
    }
    assert.ok(certificado, 'concluir 100% deveria emitir o certificado');
    assert.match(certificado.codigo, /^IA-\d{4}-[A-Z2-9]{6}$/);
    assert.equal(certificado.nome_aluna, 'Aluna Teste');
    const matriculaFinal = await queryUm('select status from matriculas where id = $1', [m.id]);
    assert.equal(matriculaFinal.status, 'concluida');
    const eventos = await query('select tipo from eventos where referencia in ($1, $2)', [m.id, certificado.id]);
    for (const tipo of ['matricula_criada', 'matricula_paga', 'aula_concluida', 'curso_concluido', 'certificado_emitido']) {
      assert.ok(eventos.rows.some((e) => e.tipo === tipo), `evento ${tipo} deveria existir`);
    }

    // Verificação pública valida; código errado não valida
    const verif = await cursos.verificarCertificadoPublico(certificado.codigo);
    assert.equal(verif.valido, true);
    assert.equal(verif.certificado.nome_aluna, 'Aluna Teste');
    const verifErrada = await cursos.verificarCertificadoPublico('IA-2026-ZZZZZZ');
    assert.equal(verifErrada.valido, false);

    // Admin: vê matrícula com progresso, alunas, relatórios e revoga certificado
    const admin = await queryUm("select id from admin_usuarios where email = 'teste@carolsol.local'");
    const sessaoAdmin = await criarSessaoAdmin(admin.id);
    const reqAdmin = reqComCookie(sessaoAdmin.cookie);
    const listaMatriculas = await cursos.adminListarMatriculas(reqAdmin, {});
    const minha = listaMatriculas.matriculas.find((x) => x.id === m.id);
    assert.ok(minha, 'Admin deveria ver a matrícula');
    assert.equal(minha.progresso.percentual, 100);
    assert.equal(minha.aluna.nome, 'Aluna Teste');
    const detalheAdmin = await cursos.adminDetalheMatricula(reqAdmin, m.id);
    assert.equal(detalheAdmin.progresso.aulas_concluidas, 24);
    assert.ok(detalheAdmin.certificado);
    const alunas = await cursos.adminListarAlunas(reqAdmin);
    assert.ok(alunas.alunas.some((a) => a.nome === 'Aluna Teste' && a.concluidas === 1));
    const relatorios = await cursos.adminRelatoriosCursos(reqAdmin);
    const relClassicos = relatorios.por_curso.find((r) => r.slug === 'mega-hair-metodos-classicos');
    assert.ok(relClassicos.pagas >= 1 && relClassicos.receita >= 417.2);
    const certs = await cursos.adminListarCertificados(reqAdmin);
    const certAdmin = certs.certificados.find((c) => c.codigo === certificado.codigo);
    assert.ok(certAdmin);
    await cursos.adminRevogarCertificado(reqAdmin, certAdmin.id, { motivo: 'Teste de revogação' });
    const verifRevogada = await cursos.verificarCertificadoPublico(certificado.codigo);
    assert.equal(verifRevogada.valido, false);
    assert.equal(verifRevogada.motivo, 'revogado');

    // Admin: CRUD de curso/módulo/aula + reordenar
    const novoCurso = await cursos.adminSalvarCurso(reqAdmin, {
      titulo: 'Curso Teste Admin', preco: 100, carga_horas: 2, nivel: 'Iniciante', status: 'rascunho',
    });
    const modulo = await cursos.adminSalvarModulo(reqAdmin, novoCurso.curso.id, { titulo: 'Módulo único' });
    const aulaNova = await cursos.adminSalvarAula(reqAdmin, modulo.modulo.id, {
      titulo: 'Aula de teste', tipo: 'video', video_url: 'https://youtu.be/abc123XYZ_-',
      conteudo_texto: 'Conteúdo de teste', duracao_min: 10, gratuita_preview: true,
    });
    assert.ok(aulaNova.aula.id);
    const grade = await cursos.adminGradeCurso(reqAdmin, novoCurso.curso.id);
    assert.equal(grade.modulos[0].aulas.length, 1);
    await cursos.adminExcluirCurso(reqAdmin, novoCurso.curso.id);
  } finally {
    await fecharPool();
  }
});
