// Invisible Academy (Etapa 3): vitrine, matrícula com Pix simulado,
// painel da aluna (progresso, player, certificado) e Admin completo.
//
// Regras centrais:
// - Um login só (código WhatsApp) abre agendamentos, pedidos e cursos:
//   a matrícula cria/reaproveita o perfil em `clientes` pelo WhatsApp.
// - Preço sempre recalculado no servidor (server/cursos-precos.js).
// - Conteúdo de aula paga só com matrícula ativa/concluída; aula
//   `gratuita_preview` é aberta (inclusive sem login).
// - Kit de materiais gera pedido real na loja (loja_pedidos) vinculado
//   à matrícula, com reserva de estoque; o Pix simulado da matrícula
//   confirma matrícula e pedido do kit na mesma transação.
// - Certificado automático ao concluir 100% das aulas, com código único
//   de verificação pública; revogação pelo Admin invalida a verificação.
// - Pagamento real ainda não ativado: em PAYMENTS_MODE=simulado o Pix é
//   fictício (botão de teste); em modo sumup a matrícula responde que o
//   pagamento real aguarda ativação (mesma trava da loja).
import { randomInt } from 'node:crypto';
import { query, queryUm, transacao, registrarEvento } from './db.js';
import { exigirAdmin, exigirCliente, clienteDaRequisicao } from './auth.js';
import { modoPagamentos, pixSimuladoTexto } from './pagamentos.js';
import { arredondarDinheiro, normalizarTelefone, ErroApi } from './util.js';
import { slugDe, validarEndereco, formatarCep } from './loja-precos.js';
import {
  precoCursoVigente, precoKitVigente, calcularMatricula,
  progressoPercentual, certificadoElegivel, proximaAula,
  videoIncorporado, gerarCodigoCertificado, codigoCertificadoValidoFormato,
  ROTULOS_STATUS_MATRICULA,
} from './cursos-precos.js';

// ------------------------------------------------------------- serialização
function serializarCursoPublico(curso, { totalAulas = 0, kitProduto = null } = {}) {
  const vigente = precoCursoVigente(curso);
  const kitPreco = curso.kit_produto_id ? precoKitVigente({ curso, produto: kitProduto }) : null;
  return {
    id: curso.id,
    slug: curso.slug,
    titulo: curso.titulo,
    subtitulo: curso.subtitulo ?? null,
    descricao: curso.descricao ?? null,
    nivel: curso.nivel,
    preco: vigente.preco,
    preco_cheio: vigente.preco_cheio,
    promocional: vigente.promocional,
    carga_horas: Number(curso.carga_horas),
    foto_url: curso.foto_url ?? null,
    status: curso.status,
    total_aulas: totalAulas,
    kit: curso.kit_produto_id ? {
      produto_id: curso.kit_produto_id,
      nome: kitProduto?.nome ?? 'Kit de materiais',
      preco: kitPreco,
      slug: kitProduto?.slug ?? null,
    } : null,
    ambiente_teste: modoPagamentos() === 'simulado',
  };
}

function serializarMatricula(m, curso = null) {
  return {
    id: m.id,
    curso_id: m.curso_id,
    curso: curso ? {
      slug: curso.slug, titulo: curso.titulo, subtitulo: curso.subtitulo ?? null,
      nivel: curso.nivel, carga_horas: Number(curso.carga_horas), foto_url: curso.foto_url ?? null,
    } : null,
    status: m.status,
    status_rotulo: ROTULOS_STATUS_MATRICULA[m.status] ?? m.status,
    preco_curso: Number(m.preco_curso),
    preco_kit: Number(m.preco_kit),
    desconto_cupom: Number(m.desconto_cupom),
    valor_total: Number(m.valor_total),
    valor_pago: m.valor_pago == null ? null : Number(m.valor_pago),
    cupom_codigo: m.cupom_codigo ?? null,
    com_kit: m.com_kit === true,
    pedido_kit_id: m.pedido_kit_id ?? null,
    pix_copia_cola: m.status === 'aguardando_pagamento' ? m.pix_copia_cola : null,
    ambiente_teste: m.status !== 'concluida' || modoPagamentos() === 'simulado',
    iniciada_em: m.iniciada_em,
    paga_em: m.paga_em ?? null,
    concluida_em: m.concluida_em ?? null,
  };
}

async function clienteOpcional(req) {
  try { return await clienteDaRequisicao(req); } catch { return null; }
}

async function gradeDoCurso(cursoId, executar = query) {
  const modulos = (await executar(
    'select * from curso_modulos where curso_id = $1 order by ordem, criado_em', [cursoId])).rows;
  if (!modulos.length) return { modulos: [], aulas: [] };
  const aulas = (await executar(
    'select * from curso_aulas where modulo_id = any($1) order by ordem, criado_em',
    [modulos.map((m) => m.id)])).rows;
  const porModulo = new Map(modulos.map((m) => [m.id, []]));
  for (const a of aulas) porModulo.get(a.modulo_id)?.push(a);
  let ordemGlobal = 0;
  const aulasOrdenadas = [];
  const modulosComAulas = modulos.map((m) => {
    const lista = (porModulo.get(m.id) ?? []).map((a) => {
      const aula = { ...a, ordem_global: ordemGlobal++ };
      aulasOrdenadas.push(aula);
      return aula;
    });
    return { ...m, aulas: lista };
  });
  return { modulos: modulosComAulas, aulas: aulasOrdenadas };
}

async function progressoDaMatricula(matriculaId, cursoId) {
  const { aulas } = await gradeDoCurso(cursoId);
  const progressos = (await query(
    'select * from aula_progresso where matricula_id = $1', [matriculaId])).rows;
  const porAula = new Map(progressos.map((p) => [p.aula_id, p]));
  const concluidas = progressos.filter((p) => p.concluida_em).map((p) => p.aula_id);
  const total = aulas.length;
  const feitas = aulas.filter((a) => concluidas.includes(a.id)).length;
  const proxima = proximaAula(aulas, concluidas);
  return {
    total_aulas: total,
    aulas_concluidas: feitas,
    percentual: progressoPercentual({ totalAulas: total, aulasConcluidas: feitas }),
    proxima_aula_id: proxima?.id ?? null,
    proxima_aula_titulo: proxima?.titulo ?? null,
    porAula,
    aulas,
  };
}

async function matriculaDaCliente(clienteId, cursoId) {
  return queryUm(
    `select * from matriculas where cliente_id = $1 and curso_id = $2
       and status in ('aguardando_pagamento','ativa','concluida')
     order by iniciada_em desc limit 1`, [clienteId, cursoId]);
}

function acessoLiberado(matricula) {
  return Boolean(matricula && ['ativa', 'concluida'].includes(matricula.status));
}

// -------------------------------------------------------------- API pública
export async function listarCursosPublicos(req) {
  const cliente = await clienteOpcional(req);
  const cursos = (await query(
    `select c.*, (select count(*)::int from curso_aulas a
       join curso_modulos m on m.id = a.modulo_id where m.curso_id = c.id) as total_aulas
     from cursos c where c.status = 'ativo' order by c.ordem, c.titulo`)).rows;
  const kitIds = cursos.map((c) => c.kit_produto_id).filter(Boolean);
  const kits = kitIds.length
    ? (await query('select * from loja_produtos where id = any($1)', [kitIds])).rows
    : [];
  const kitPorId = new Map(kits.map((k) => [k.id, k]));
  let minhas = new Map();
  if (cliente) {
    const ms = (await query(
      `select * from matriculas where cliente_id = $1
         and status in ('aguardando_pagamento','ativa','concluida')`, [cliente.id])).rows;
    minhas = new Map(ms.map((m) => [m.curso_id, m]));
  }
  return {
    cursos: cursos.map((c) => ({
      ...serializarCursoPublico(c, { totalAulas: c.total_aulas, kitProduto: kitPorId.get(c.kit_produto_id) ?? null }),
      minha_matricula: minhas.has(c.id) ? {
        id: minhas.get(c.id).id, status: minhas.get(c.id).status,
        status_rotulo: ROTULOS_STATUS_MATRICULA[minhas.get(c.id).status],
      } : null,
    })),
    ambiente_teste: modoPagamentos() === 'simulado',
  };
}

export async function buscarCursoPublico(req, slug) {
  const cliente = await clienteOpcional(req);
  const curso = await queryUm(
    `select c.*, (select count(*)::int from curso_aulas a
       join curso_modulos m on m.id = a.modulo_id where m.curso_id = c.id) as total_aulas
     from cursos c where c.slug = $1 and c.status = 'ativo'`, [String(slug)]);
  if (!curso) throw new ErroApi('Curso não encontrado.', 404);
  const kitProduto = curso.kit_produto_id
    ? await queryUm('select * from loja_produtos where id = $1', [curso.kit_produto_id])
    : null;
  const { modulos } = await gradeDoCurso(curso.id);
  const matricula = cliente ? await matriculaDaCliente(cliente.id, curso.id) : null;
  const liberado = acessoLiberado(matricula);
  const progresso = matricula ? await progressoDaMatricula(matricula.id, curso.id) : null;
  const certificado = matricula
    ? await queryUm('select * from certificados where matricula_id = $1', [matricula.id])
    : null;
  return {
    curso: serializarCursoPublico(curso, { totalAulas: curso.total_aulas, kitProduto }),
    grade: modulos.map((m) => ({
      id: m.id, titulo: m.titulo, ordem: m.ordem,
      aulas: m.aulas.map((a) => ({
        id: a.id, titulo: a.titulo, descricao: a.descricao ?? null,
        tipo: a.tipo, duracao_min: a.duracao_min, ordem: a.ordem,
        gratuita_preview: a.gratuita_preview === true,
        acessivel: a.gratuita_preview === true || liberado,
        concluida: progresso ? Boolean(progresso.porAula.get(a.id)?.concluida_em) : false,
      })),
    })),
    minha_matricula: matricula ? {
      ...serializarMatricula(matricula, curso),
      progresso: progresso ? {
        total_aulas: progresso.total_aulas, aulas_concluidas: progresso.aulas_concluidas,
        percentual: progresso.percentual, proxima_aula_id: progresso.proxima_aula_id,
      } : null,
      certificado: certificado ? serializarCertificado(certificado) : null,
    } : null,
  };
}

function serializarCertificado(cert) {
  return {
    id: cert.id,
    codigo: cert.codigo,
    nome_aluna: cert.nome_aluna,
    curso_titulo: cert.curso_titulo,
    carga_horas: Number(cert.carga_horas),
    emitido_em: cert.emitido_em,
    revogado: Boolean(cert.revogado_em),
    revogado_em: cert.revogado_em ?? null,
    url: `/certificado/${cert.codigo}`,
  };
}

// Cotação da matrícula (preço recalculado; cupom validado sem queimar uso).
export async function cotarMatricula(corpo) {
  const curso = await queryUm(
    "select * from cursos where id = $1 and status = 'ativo'", [corpo.curso_id]);
  if (!curso) throw new ErroApi('Curso não encontrado.', 404);
  const comKit = corpo.com_kit === true;
  const produtoKit = comKit && curso.kit_produto_id
    ? await queryUm('select * from loja_produtos where id = $1', [curso.kit_produto_id])
    : null;
  if (comKit && !curso.kit_produto_id) throw new ErroApi('Este curso não tem kit de materiais.');
  if (comKit && produtoKit && produtoKit.status !== 'ativo') {
    throw new ErroApi('O kit de materiais está indisponível no momento. Fale com a Carol.');
  }
  let cupom = null;
  if (corpo.cupom_codigo) {
    cupom = await queryUm(
      'select * from loja_cupons where upper(codigo) = upper($1)', [String(corpo.cupom_codigo).trim()]);
    if (!cupom) throw new ErroApi('Cupom não encontrado. Confira o código.');
  }
  const calculo = calcularMatricula({ curso, produtoKit, comKit, cupom });
  return {
    ...calculo,
    cupom: cupom ? { codigo: cupom.codigo, tipo: cupom.tipo, valor: Number(cupom.valor), escopo: cupom.escopo } : null,
    com_kit: comKit,
    ambiente_teste: modoPagamentos() === 'simulado',
  };
}

async function obterOuCriarCliente(client, { nome, telefoneBruto, email }) {
  const telefone = normalizarTelefone(telefoneBruto);
  if (!telefone) throw new ErroApi('Informe um WhatsApp válido com DDD.');
  const nomeLimpo = String(nome ?? '').trim().slice(0, 120);
  if (nomeLimpo.length < 2) throw new ErroApi('Informe seu nome para a matrícula (vai no certificado).');
  const emailLimpo = email ? String(email).trim().slice(0, 160) : null;
  const r = await client.query(
    `insert into clientes (telefone, nome, email) values ($1,$2,$3)
     on conflict (telefone) do update set nome = excluded.nome,
       email = coalesce(excluded.email, clientes.email), atualizado_em = now()
     returning *`, [telefone, nomeLimpo, emailLimpo]);
  return r.rows[0];
}

// Pedido do kit na loja, dentro da transação da matrícula: mesmo motor de
// pedidos/estoque da Etapa 2 (reserva na criação, pago junto da matrícula).
async function criarPedidoKit(client, { cliente, curso, produto, precoKit, enderecoBruto }) {
  const comEndereco = enderecoBruto && (enderecoBruto.cep || enderecoBruto.rua);
  let endereco;
  let frete = 0;
  if (comEndereco) {
    endereco = validarEndereco({ destinatario: cliente.nome, ...enderecoBruto });
    const configFrete = (await client.query(
      "select valor from configuracoes where chave = 'loja_frete_fixo'")).rows[0];
    const gratisAcima = (await client.query(
      "select valor from configuracoes where chave = 'loja_frete_gratis_acima'")).rows[0];
    const limite = Number(gratisAcima?.valor ?? 299);
    frete = precoKit >= limite && limite > 0 ? 0 : Number(configFrete?.valor ?? 20);
  } else {
    endereco = { retirada_salao: true, destinatario: cliente.nome };
  }
  const seq = (await client.query("select nextval('loja_pedido_numero_seq')::int as n")).rows[0].n;
  const numero = `SHC-${new Date().getFullYear()}-${String(seq).padStart(4, '0')}`;
  const total = arredondarDinheiro(precoKit + frete);
  const itensSnapshot = [{
    produto_id: produto.id, variante_id: null, slug: produto.slug, nome: produto.nome,
    variante: null, preco_unitario: precoKit, quantidade: 1, subtotal: precoKit,
    origem: produto.origem, atacado_aplicado: false,
    prazo_entrega: { min_dias: produto.prazo_entrega_dias_min ?? 2, max_dias: produto.prazo_entrega_dias_max ?? 5 },
    kit_curso: curso.slug,
  }];
  const pedido = (await client.query(
    `insert into loja_pedidos (numero, cliente_id, status, subtotal, frete, desconto_cupom, desconto_pix, total,
       metodo_pagamento, pagamento_status, endereco, itens_snapshot, observacoes)
     values ($1,$2,'aguardando_pagamento',$3,$4,0,0,$5,'pix','pendente',$6,$7,$8)
     returning *`,
    [numero, cliente.id, precoKit, frete, total,
     JSON.stringify(comEndereco ? { ...endereco, cep_formatado: formatarCep(endereco.cep) } : endereco),
     JSON.stringify(itensSnapshot),
     `Kit de materiais do curso ${curso.titulo}`])).rows[0];
  await client.query(
    `insert into loja_pedido_itens (pedido_id, produto_id, variante_id, nome_snapshot, variante_nome,
       preco_unitario, quantidade, subtotal, origem, atacado_aplicado)
     values ($1,$2,null,$3,null,$4,1,$4,$5,false)`,
    [pedido.id, produto.id, produto.nome, precoKit, produto.origem]);
  if (produto.origem !== 'aliexpress') {
    const atual = (await client.query(
      'select estoque from loja_produtos where id = $1 for update', [produto.id])).rows[0];
    const antes = Number(atual.estoque);
    if (antes < 1) throw new ErroApi('O kit de materiais esgotou. Matricule-se sem o kit ou fale com a Carol.', 409);
    await client.query(
      'update loja_produtos set estoque = $1, atualizado_em = now() where id = $2', [antes - 1, produto.id]);
    await client.query(
      `insert into loja_estoque_movimentos (produto_id, variante_id, pedido_id, tipo, quantidade, estoque_antes, estoque_depois, motivo)
       values ($1,null,$2,'reserva',-1,$3,$4,$5)`,
      [produto.id, pedido.id, antes, antes - 1, `Reserva do kit do curso ${curso.slug} (pedido ${numero})`]);
  }
  await registrarEvento('pedido_criado', pedido.id, {
    numero, total, itens: 1, kit_curso: curso.slug,
  }, client);
  return pedido;
}

export async function matricular(corpo) {
  if (modoPagamentos() !== 'simulado') {
    throw new ErroApi('O pagamento real dos cursos ainda não foi ativado. Fale com a Carol no WhatsApp para se matricular.', 503);
  }
  return transacao(async (client) => {
    const curso = (await client.query(
      "select * from cursos where id = $1 and status = 'ativo' for update", [corpo.curso_id])).rows[0];
    if (!curso) throw new ErroApi('Curso não encontrado.', 404);
    const cliente = await obterOuCriarCliente(client, {
      nome: corpo.nome, telefoneBruto: corpo.telefone, email: corpo.email,
    });
    const existente = (await client.query(
      `select * from matriculas where cliente_id = $1 and curso_id = $2
         and status in ('aguardando_pagamento','ativa','concluida') for update`,
      [cliente.id, curso.id])).rows[0];
    if (existente) {
      if (existente.status === 'aguardando_pagamento') {
        return {
          matricula: serializarMatricula(existente, curso),
          ja_matriculada: true,
          instrucao_pagamento: 'Você já tem uma matrícula aguardando pagamento neste curso. Conclua o Pix de teste para liberar o acesso.',
        };
      }
      throw new ErroApi('Você já está matriculada neste curso. Acesse em Minha área → Meus cursos.', 409);
    }
    const comKit = corpo.com_kit === true;
    const produtoKit = comKit && curso.kit_produto_id
      ? (await client.query('select * from loja_produtos where id = $1', [curso.kit_produto_id])).rows[0]
      : null;
    if (comKit && !produtoKit) throw new ErroApi('Este curso não tem kit de materiais disponível.');
    if (comKit && produtoKit.status !== 'ativo') {
      throw new ErroApi('O kit de materiais está indisponível no momento. Fale com a Carol.');
    }
    let cupom = null;
    if (corpo.cupom_codigo) {
      cupom = (await client.query(
        'select * from loja_cupons where upper(codigo) = upper($1)', [String(corpo.cupom_codigo).trim()])).rows[0] ?? null;
      if (!cupom) throw new ErroApi('Cupom não encontrado. Confira o código.');
    }
    const calculo = calcularMatricula({ curso, produtoKit, comKit, cupom });

    let pedidoKit = null;
    if (comKit) {
      pedidoKit = await criarPedidoKit(client, {
        cliente, curso, produto: produtoKit, precoKit: calculo.preco_kit, enderecoBruto: corpo.endereco ?? null,
      });
    }
    // Total cobrado no Pix da matrícula: curso − cupom + kit + frete do kit.
    const freteKit = pedidoKit ? Number(pedidoKit.frete) : 0;
    const valorTotal = arredondarDinheiro(calculo.valor_total + freteKit);
    const matricula = (await client.query(
      `insert into matriculas (cliente_id, curso_id, status, preco_curso, preco_kit, desconto_cupom,
         valor_total, cupom_codigo, com_kit, pedido_kit_id)
       values ($1,$2,'aguardando_pagamento',$3,$4,$5,$6,$7,$8,$9) returning *`,
      [cliente.id, curso.id, calculo.preco_curso, calculo.preco_kit, calculo.desconto_cupom,
       valorTotal, cupom?.codigo ?? null, comKit, pedidoKit?.id ?? null])).rows[0];
    const pix = pixSimuladoTexto(valorTotal, matricula.id);
    const atualizada = (await client.query(
      'update matriculas set pix_copia_cola = $1, atualizado_em = now() where id = $2 returning *',
      [pix, matricula.id])).rows[0];
    if (pedidoKit) {
      await client.query(
        'update loja_pedidos set pix_copia_cola = $1 where id = $2', [pix, pedidoKit.id]);
    }
    await registrarEvento('matricula_criada', matricula.id, {
      curso: curso.slug, valor_total: valorTotal, com_kit: comKit,
      pedido_kit: pedidoKit?.numero ?? null, cupom: cupom?.codigo ?? null,
    }, client);
    return {
      matricula: serializarMatricula(atualizada, curso),
      componentes: [
        ...calculo.componentes.slice(0, -1),
        ...(freteKit > 0 ? [{ rotulo: 'Frete do kit', valor: freteKit }] : []),
        { rotulo: 'Total', valor: valorTotal },
      ],
      pedido_kit: pedidoKit ? { id: pedidoKit.id, numero: pedidoKit.numero } : null,
      ambiente_teste: true,
      instrucao_pagamento: 'Pagamento de teste: use o botão "Simular pagamento" para confirmar o Pix e liberar o curso. Nenhum dinheiro real é movimentado.',
    };
  });
}

export async function confirmarPagamentoMatricula(matriculaId) {
  if (modoPagamentos() !== 'simulado') {
    throw new ErroApi('Confirmação manual disponível apenas no modo de teste.', 403);
  }
  return transacao(async (client) => {
    const matricula = (await client.query(
      'select * from matriculas where id = $1 for update', [matriculaId])).rows[0];
    if (!matricula) throw new ErroApi('Matrícula não encontrada.', 404);
    const curso = (await client.query('select * from cursos where id = $1', [matricula.curso_id])).rows[0];
    if (['ativa', 'concluida'].includes(matricula.status)) {
      return { matricula: serializarMatricula(matricula, curso), ja_paga: true };
    }
    if (matricula.status !== 'aguardando_pagamento') {
      throw new ErroApi('Esta matrícula não está aguardando pagamento.', 409);
    }
    if (matricula.cupom_codigo) {
      const cupom = (await client.query(
        'select * from loja_cupons where upper(codigo) = upper($1) for update', [matricula.cupom_codigo])).rows[0];
      if (cupom) {
        if (cupom.usos_max != null && Number(cupom.usos) >= Number(cupom.usos_max)) {
          throw new ErroApi('O cupom desta matrícula atingiu o limite de usos. Fale com a Carol.', 409);
        }
        await client.query('update loja_cupons set usos = usos + 1, atualizado_em = now() where id = $1', [cupom.id]);
        await registrarEvento('cupom_usado', matricula.id, {
          codigo: cupom.codigo, desconto: Number(matricula.desconto_cupom), momento: 'pagamento_curso',
        }, client);
      }
    }
    const atualizada = (await client.query(
      `update matriculas set status = 'ativa', valor_pago = valor_total, paga_em = now(), atualizado_em = now()
       where id = $1 returning *`, [matricula.id])).rows[0];
    await registrarEvento('matricula_paga', matricula.id, {
      curso: curso.slug, valor_total: Number(matricula.valor_total), provedor: 'simulado',
    }, client);
    if (matricula.pedido_kit_id) {
      const pedido = (await client.query(
        `update loja_pedidos set status = 'pago', pagamento_status = 'simulado_pago', pago_em = now(), atualizado_em = now()
         where id = $1 and status = 'aguardando_pagamento' returning *`, [matricula.pedido_kit_id])).rows[0];
      if (pedido) {
        await registrarEvento('pedido_pago', pedido.id, {
          numero: pedido.numero, total: Number(pedido.total), provedor: 'simulado', via: 'matricula_curso',
        }, client);
      }
    }
    return { matricula: serializarMatricula(atualizada, curso), ja_paga: false };
  });
}

// ----------------------------------------------------------- painel da aluna
export async function meusCursos(req) {
  const cliente = await exigirCliente(req);
  const matriculas = (await query(
    `select m.*, c.slug as curso_slug, c.titulo as curso_titulo, c.subtitulo as curso_subtitulo,
       c.nivel as curso_nivel, c.carga_horas as curso_carga, c.foto_url as curso_foto
     from matriculas m join cursos c on c.id = m.curso_id
     where m.cliente_id = $1 and m.status in ('aguardando_pagamento','ativa','concluida')
     order by m.iniciada_em desc`, [cliente.id])).rows;
  const resultado = [];
  for (const m of matriculas) {
    const curso = {
      slug: m.curso_slug, titulo: m.curso_titulo, subtitulo: m.curso_subtitulo,
      nivel: m.curso_nivel, carga_horas: m.curso_carga, foto_url: m.curso_foto,
    };
    const progresso = await progressoDaMatricula(m.id, m.curso_id);
    const certificado = await queryUm('select * from certificados where matricula_id = $1', [m.id]);
    resultado.push({
      ...serializarMatricula(m, curso),
      progresso: {
        total_aulas: progresso.total_aulas,
        aulas_concluidas: progresso.aulas_concluidas,
        percentual: progresso.percentual,
        proxima_aula_id: progresso.proxima_aula_id,
        proxima_aula_titulo: progresso.proxima_aula_titulo,
      },
      certificado: certificado ? serializarCertificado(certificado) : null,
    });
  }
  return { cursos: resultado, ambiente_teste: modoPagamentos() === 'simulado' };
}

async function buscarAula(aulaId) {
  return queryUm(
    `select a.*, m.curso_id, m.titulo as modulo_titulo, c.slug as curso_slug, c.titulo as curso_titulo
     from curso_aulas a
     join curso_modulos m on m.id = a.modulo_id
     join cursos c on c.id = m.curso_id
     where a.id = $1`, [aulaId]);
}

// Aula: preview é pública; aula paga exige matrícula ativa/concluída.
// Devolve também a grade resumida (navegação anterior/próxima) e o progresso.
export async function buscarAulaAluno(req, aulaId) {
  const aula = await buscarAula(aulaId);
  if (!aula) throw new ErroApi('Aula não encontrada.', 404);
  const curso = await queryUm('select * from cursos where id = $1', [aula.curso_id]);
  if (curso.status !== 'ativo') throw new ErroApi('Curso não encontrado.', 404);
  const cliente = await clienteOpcional(req);
  const matricula = cliente ? await matriculaDaCliente(cliente.id, curso.id) : null;
  const liberado = acessoLiberado(matricula);
  const preview = aula.gratuita_preview === true;
  if (!preview && !liberado) {
    throw new ErroApi(
      matricula?.status === 'aguardando_pagamento'
        ? 'Sua matrícula aguarda o pagamento. Conclua o Pix para liberar as aulas.'
        : 'Esta aula é exclusiva para alunas matriculadas. Matricule-se para assistir.', 403);
  }
  const { aulas } = await gradeDoCurso(curso.id);
  const progresso = matricula ? await progressoDaMatricula(matricula.id, curso.id) : null;
  const meuProgresso = progresso?.porAula.get(aula.id) ?? null;
  const indice = aulas.findIndex((a) => a.id === aula.id);
  const navegacao = aulas.map((a) => ({
    id: a.id, titulo: a.titulo, tipo: a.tipo, duracao_min: a.duracao_min,
    gratuita_preview: a.gratuita_preview === true,
    acessivel: a.gratuita_preview === true || liberado,
    concluida: progresso ? Boolean(progresso.porAula.get(a.id)?.concluida_em) : false,
    atual: a.id === aula.id,
  }));
  return {
    curso: { id: curso.id, slug: curso.slug, titulo: curso.titulo, subtitulo: curso.subtitulo ?? null },
    modulo_titulo: aula.modulo_titulo,
    aula: {
      id: aula.id, titulo: aula.titulo, descricao: aula.descricao ?? null,
      tipo: aula.tipo, duracao_min: aula.duracao_min,
      gratuita_preview: preview,
      video: videoIncorporado(aula.video_url),
      video_placeholder: aula.tipo === 'video' && !videoIncorporado(aula.video_url),
      conteudo_texto: aula.conteudo_texto ?? null,
      concluida: Boolean(meuProgresso?.concluida_em),
      posicao_segundos: Number(meuProgresso?.posicao_segundos ?? 0),
    },
    navegacao,
    anterior_id: indice > 0 ? aulas[indice - 1].id : null,
    proxima_id: indice >= 0 && indice < aulas.length - 1 ? aulas[indice + 1].id : null,
    matricula: matricula ? {
      id: matricula.id, status: matricula.status,
      percentual: progresso.percentual,
      total_aulas: progresso.total_aulas, aulas_concluidas: progresso.aulas_concluidas,
    } : null,
    ambiente_teste: modoPagamentos() === 'simulado',
  };
}

async function emitirCertificadoSeCompleto(client, matricula, curso, cliente) {
  const { aulas } = await gradeDoCurso(curso.id, (t, p) => client.query(t, p));
  const concluidas = (await client.query(
    'select count(*)::int as t from aula_progresso where matricula_id = $1 and concluida_em is not null',
    [matricula.id])).rows[0].t;
  if (!certificadoElegivel({ totalAulas: aulas.length, aulasConcluidas: concluidas })) return null;
  const existente = (await client.query(
    'select * from certificados where matricula_id = $1', [matricula.id])).rows[0];
  if (existente) return existente;
  const ano = new Date().getFullYear();
  let certificado = null;
  for (let tentativa = 0; tentativa < 8 && !certificado; tentativa++) {
    const codigo = gerarCodigoCertificado(ano, () => randomInt(0, 1000000) / 1000000);
    const r = await client.query(
      `insert into certificados (matricula_id, codigo, nome_aluna, curso_titulo, carga_horas)
       values ($1,$2,$3,$4,$5) on conflict (codigo) do nothing returning *`,
      [matricula.id, codigo, cliente.nome, `${curso.titulo}${curso.subtitulo ? ` — ${curso.subtitulo}` : ''}`, curso.carga_horas]);
    certificado = r.rows[0] ?? null;
  }
  if (!certificado) throw new ErroApi('Não foi possível gerar o código do certificado. Tente de novo.', 500);
  await client.query(
    `update matriculas set status = 'concluida', concluida_em = now(), atualizado_em = now() where id = $1`,
    [matricula.id]);
  await registrarEvento('curso_concluido', matricula.id, { curso: curso.slug }, client);
  await registrarEvento('certificado_emitido', certificado.id, {
    codigo: certificado.codigo, curso: curso.slug, matricula_id: matricula.id,
  }, client);
  return certificado;
}

export async function salvarProgressoAula(req, aulaId, corpo) {
  const cliente = await exigirCliente(req);
  const aula = await buscarAula(aulaId);
  if (!aula) throw new ErroApi('Aula não encontrada.', 404);
  const matricula = await matriculaDaCliente(cliente.id, aula.curso_id);
  if (!acessoLiberado(matricula)) {
    throw new ErroApi('Matrícula ativa necessária para registrar progresso.', 403);
  }
  const posicao = corpo.posicao_segundos == null ? null : Number(corpo.posicao_segundos);
  if (posicao != null && (!Number.isInteger(posicao) || posicao < 0 || posicao > 86400)) {
    throw new ErroApi('Posição do vídeo inválida.');
  }
  const marcarConcluida = corpo.concluida === true;
  return transacao(async (client) => {
    const m = (await client.query(
      'select * from matriculas where id = $1 for update', [matricula.id])).rows[0];
    const anterior = (await client.query(
      'select * from aula_progresso where matricula_id = $1 and aula_id = $2', [m.id, aula.id])).rows[0];
    const jaConcluida = Boolean(anterior?.concluida_em);
    const progresso = (await client.query(
      `insert into aula_progresso (matricula_id, aula_id, concluida_em, posicao_segundos)
       values ($1,$2,$3,$4)
       on conflict (matricula_id, aula_id) do update set
         concluida_em = coalesce(aula_progresso.concluida_em, excluded.concluida_em),
         posicao_segundos = excluded.posicao_segundos,
         atualizado_em = now()
       returning *`,
      [m.id, aula.id, marcarConcluida ? new Date() : null,
       posicao ?? Number(anterior?.posicao_segundos ?? 0)])).rows[0];
    if (marcarConcluida && !jaConcluida) {
      await registrarEvento('aula_concluida', m.id, { aula_id: aula.id, aula: aula.titulo }, client);
    }
    const curso = (await client.query('select * from cursos where id = $1', [aula.curso_id])).rows[0];
    const certificado = marcarConcluida
      ? await emitirCertificadoSeCompleto(client, m, curso, cliente)
      : null;
    const { aulas } = await gradeDoCurso(curso.id, (t, p) => client.query(t, p));
    const concluidas = (await client.query(
      'select count(*)::int as t from aula_progresso where matricula_id = $1 and concluida_em is not null',
      [m.id])).rows[0].t;
    const matriculaAtual = (await client.query('select * from matriculas where id = $1', [m.id])).rows[0];
    return {
      progresso: {
        aula_id: aula.id,
        concluida: Boolean(progresso.concluida_em),
        posicao_segundos: Number(progresso.posicao_segundos),
      },
      curso_progresso: {
        total_aulas: aulas.length,
        aulas_concluidas: concluidas,
        percentual: progressoPercentual({ totalAulas: aulas.length, aulasConcluidas: concluidas }),
      },
      matricula_status: matriculaAtual.status,
      certificado: certificado ? serializarCertificado(certificado) : null,
    };
  });
}

export async function verificarCertificadoPublico(codigoBruto) {
  const codigo = String(codigoBruto ?? '').trim().toUpperCase();
  if (!codigoCertificadoValidoFormato(codigo)) {
    return { valido: false, motivo: 'formato_invalido', mensagem: 'Código de verificação inválido.' };
  }
  const cert = await queryUm(
    `select cert.*, c.slug as curso_slug, m.status as matricula_status
     from certificados cert
     join matriculas m on m.id = cert.matricula_id
     join cursos c on c.id = m.curso_id
     where cert.codigo = $1`, [codigo]);
  if (!cert) {
    return { valido: false, motivo: 'nao_encontrado', mensagem: 'Certificado não encontrado para este código.' };
  }
  if (cert.revogado_em) {
    return {
      valido: false, motivo: 'revogado',
      mensagem: 'Este certificado foi revogado pela Invisible Academy.',
      certificado: { codigo: cert.codigo, revogado_em: cert.revogado_em },
    };
  }
  return {
    valido: true,
    mensagem: 'Certificado válido — emitido pela Invisible Academy (Carol Sol).',
    certificado: {
      ...serializarCertificado(cert),
      curso_slug: cert.curso_slug,
    },
  };
}

export async function meuCertificado(req, matriculaId) {
  const cliente = await exigirCliente(req);
  const matricula = await queryUm(
    'select * from matriculas where id = $1 and cliente_id = $2', [matriculaId, cliente.id]);
  if (!matricula) throw new ErroApi('Matrícula não encontrada.', 404);
  const certificado = await queryUm('select * from certificados where matricula_id = $1', [matriculaId]);
  if (!certificado) throw new ErroApi('Certificado ainda não emitido. Conclua todas as aulas.', 404);
  return { certificado: serializarCertificado(certificado) };
}

// ------------------------------------------------------------------- admin
function validarCurso(corpo) {
  const titulo = String(corpo.titulo ?? '').trim().slice(0, 160);
  if (!titulo) throw new ErroApi('Informe o título do curso.');
  const preco = Number(corpo.preco);
  if (!Number.isFinite(preco) || preco < 0) throw new ErroApi('Informe um preço válido.');
  const promocional = corpo.preco_promocional == null || corpo.preco_promocional === ''
    ? null : Number(corpo.preco_promocional);
  if (promocional != null && (!Number.isFinite(promocional) || promocional < 0 || promocional >= preco)) {
    throw new ErroApi('O preço promocional precisa ser menor que o preço cheio.');
  }
  const carga = Number(corpo.carga_horas);
  if (!Number.isFinite(carga) || carga < 0 || carga > 1000) throw new ErroApi('Informe a carga horária em horas.');
  const status = ['ativo', 'rascunho', 'arquivado'].includes(corpo.status) ? corpo.status : 'rascunho';
  const kitPreco = corpo.kit_preco == null || corpo.kit_preco === '' ? null : Number(corpo.kit_preco);
  if (kitPreco != null && (!Number.isFinite(kitPreco) || kitPreco < 0)) throw new ErroApi('Preço do kit inválido.');
  return {
    titulo,
    slug: slugDe(corpo.slug || titulo, 'curso'),
    subtitulo: String(corpo.subtitulo ?? '').trim().slice(0, 160) || null,
    descricao: String(corpo.descricao ?? '').trim().slice(0, 6000) || null,
    nivel: String(corpo.nivel ?? 'Iniciante').trim().slice(0, 60) || 'Iniciante',
    preco, preco_promocional: promocional, carga_horas: carga,
    foto_url: corpo.foto_url ? String(corpo.foto_url).trim().slice(0, 500) : null,
    status,
    ordem: Number(corpo.ordem) || 0,
    kit_produto_id: corpo.kit_produto_id || null,
    kit_preco: kitPreco,
  };
}

export async function adminListarCursos(req) {
  await exigirAdmin(req);
  const cursos = (await query(
    `select c.*,
       (select count(*)::int from curso_aulas a join curso_modulos m on m.id = a.modulo_id where m.curso_id = c.id) as total_aulas,
       (select count(*)::int from matriculas mt where mt.curso_id = c.id and mt.status in ('ativa','concluida')) as matriculas_ativas,
       (select count(*)::int from matriculas mt where mt.curso_id = c.id and mt.status = 'aguardando_pagamento') as matriculas_pendentes,
       coalesce((select sum(mt.valor_total) from matriculas mt where mt.curso_id = c.id and mt.status in ('ativa','concluida')), 0)::float as receita
     from cursos c order by c.ordem, c.titulo`)).rows;
  const produtosKit = (await query(
    "select id, nome, slug, preco, preco_promocional, estoque, status from loja_produtos order by nome")).rows;
  return {
    cursos: cursos.map((c) => ({
      ...c,
      preco: Number(c.preco),
      preco_promocional: c.preco_promocional == null ? null : Number(c.preco_promocional),
      carga_horas: Number(c.carga_horas),
      kit_preco: c.kit_preco == null ? null : Number(c.kit_preco),
    })),
    produtos_kit: produtosKit,
  };
}

export async function adminSalvarCurso(req, corpo, id = null) {
  await exigirAdmin(req);
  const dados = validarCurso(corpo);
  if (dados.kit_produto_id) {
    const produto = await queryUm('select id from loja_produtos where id = $1', [dados.kit_produto_id]);
    if (!produto) throw new ErroApi('Produto do kit não encontrado na loja.', 404);
  }
  try {
    if (id) {
      const r = await query(
        `update cursos set slug=$1, titulo=$2, subtitulo=$3, descricao=$4, nivel=$5, preco=$6,
           preco_promocional=$7, carga_horas=$8, foto_url=$9, status=$10, ordem=$11,
           kit_produto_id=$12, kit_preco=$13, atualizado_em=now()
         where id=$14 returning *`,
        [dados.slug, dados.titulo, dados.subtitulo, dados.descricao, dados.nivel, dados.preco,
         dados.preco_promocional, dados.carga_horas, dados.foto_url, dados.status, dados.ordem,
         dados.kit_produto_id, dados.kit_preco, id]);
      if (!r.rows[0]) throw new ErroApi('Curso não encontrado.', 404);
      await registrarEvento('admin_curso_salvo', id, { slug: dados.slug });
      return { curso: r.rows[0] };
    }
    const r = await query(
      `insert into cursos (slug, titulo, subtitulo, descricao, nivel, preco, preco_promocional,
         carga_horas, foto_url, status, ordem, kit_produto_id, kit_preco)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning *`,
      [dados.slug, dados.titulo, dados.subtitulo, dados.descricao, dados.nivel, dados.preco,
       dados.preco_promocional, dados.carga_horas, dados.foto_url, dados.status, dados.ordem,
       dados.kit_produto_id, dados.kit_preco]);
    await registrarEvento('admin_curso_salvo', r.rows[0].id, { slug: dados.slug });
    return { curso: r.rows[0] };
  } catch (err) {
    if (err.code === '23505') throw new ErroApi('Já existe um curso com esse endereço (slug). Altere o título ou o slug.');
    throw err;
  }
}

export async function adminExcluirCurso(req, id) {
  await exigirAdmin(req);
  const matriculas = await queryUm(
    'select count(*)::int as t from matriculas where curso_id = $1', [id]);
  if (matriculas.t > 0) {
    await query("update cursos set status = 'arquivado', atualizado_em = now() where id = $1", [id]);
    return { ok: true, arquivado: true, aviso: 'Curso com matrículas foi arquivado (sai da vitrine, histórico preservado).' };
  }
  await query('delete from cursos where id = $1', [id]);
  return { ok: true };
}

export async function adminGradeCurso(req, cursoId) {
  await exigirAdmin(req);
  const curso = await queryUm('select * from cursos where id = $1', [cursoId]);
  if (!curso) throw new ErroApi('Curso não encontrado.', 404);
  const { modulos } = await gradeDoCurso(cursoId);
  return { curso, modulos };
}

export async function adminSalvarModulo(req, cursoId, corpo, moduloId = null) {
  await exigirAdmin(req);
  const titulo = String(corpo.titulo ?? '').trim().slice(0, 160);
  if (!titulo) throw new ErroApi('Informe o título do módulo.');
  const curso = await queryUm('select id from cursos where id = $1', [cursoId]);
  if (!curso) throw new ErroApi('Curso não encontrado.', 404);
  if (moduloId) {
    const r = await query(
      `update curso_modulos set titulo = $1, ordem = $2, atualizado_em = now()
       where id = $3 and curso_id = $4 returning *`,
      [titulo, Number(corpo.ordem) || 0, moduloId, cursoId]);
    if (!r.rows[0]) throw new ErroApi('Módulo não encontrado.', 404);
    return { modulo: r.rows[0] };
  }
  const ordem = corpo.ordem == null
    ? (await queryUm('select coalesce(max(ordem), -1) + 1 as prox from curso_modulos where curso_id = $1', [cursoId])).prox
    : Number(corpo.ordem);
  const r = await query(
    'insert into curso_modulos (curso_id, titulo, ordem) values ($1,$2,$3) returning *',
    [cursoId, titulo, ordem]);
  return { modulo: r.rows[0] };
}

export async function adminExcluirModulo(req, moduloId) {
  await exigirAdmin(req);
  const aulas = await queryUm('select count(*)::int as t from curso_aulas where modulo_id = $1', [moduloId]);
  if (aulas.t > 0) throw new ErroApi('Este módulo tem aulas. Exclua ou mova as aulas antes.');
  await query('delete from curso_modulos where id = $1', [moduloId]);
  return { ok: true };
}

function validarAula(corpo) {
  const titulo = String(corpo.titulo ?? '').trim().slice(0, 200);
  if (!titulo) throw new ErroApi('Informe o título da aula.');
  const tipo = corpo.tipo === 'video' ? 'video' : 'texto';
  const videoUrl = corpo.video_url ? String(corpo.video_url).trim().slice(0, 500) : null;
  if (videoUrl) {
    let url;
    try { url = new URL(videoUrl); } catch { throw new ErroApi('Endereço do vídeo inválido. Cole o link do YouTube, Vimeo ou do arquivo de vídeo.'); }
    if (!['http:', 'https:'].includes(url.protocol)) throw new ErroApi('Endereço do vídeo inválido.');
  }
  const duracao = Number(corpo.duracao_min) || 0;
  if (!Number.isInteger(duracao) || duracao < 0 || duracao > 1440) throw new ErroApi('Duração da aula inválida.');
  return {
    titulo,
    descricao: String(corpo.descricao ?? '').trim().slice(0, 1000) || null,
    tipo,
    video_url: videoUrl,
    conteudo_texto: String(corpo.conteudo_texto ?? '').slice(0, 30000) || null,
    duracao_min: duracao,
    ordem: Number(corpo.ordem) || 0,
    gratuita_preview: corpo.gratuita_preview === true,
  };
}

export async function adminSalvarAula(req, moduloId, corpo, aulaId = null) {
  await exigirAdmin(req);
  const dados = validarAula(corpo);
  const modulo = await queryUm('select id from curso_modulos where id = $1', [moduloId]);
  if (!modulo) throw new ErroApi('Módulo não encontrado.', 404);
  if (aulaId) {
    const r = await query(
      `update curso_aulas set modulo_id=$1, titulo=$2, descricao=$3, tipo=$4, video_url=$5,
         conteudo_texto=$6, duracao_min=$7, ordem=$8, gratuita_preview=$9, atualizado_em=now()
       where id=$10 returning *`,
      [moduloId, dados.titulo, dados.descricao, dados.tipo, dados.video_url,
       dados.conteudo_texto, dados.duracao_min, dados.ordem, dados.gratuita_preview, aulaId]);
    if (!r.rows[0]) throw new ErroApi('Aula não encontrada.', 404);
    return { aula: r.rows[0] };
  }
  const ordem = corpo.ordem == null
    ? (await queryUm('select coalesce(max(ordem), -1) + 1 as prox from curso_aulas where modulo_id = $1', [moduloId])).prox
    : dados.ordem;
  const r = await query(
    `insert into curso_aulas (modulo_id, titulo, descricao, tipo, video_url, conteudo_texto, duracao_min, ordem, gratuita_preview)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
    [moduloId, dados.titulo, dados.descricao, dados.tipo, dados.video_url,
     dados.conteudo_texto, dados.duracao_min, ordem, dados.gratuita_preview]);
  return { aula: r.rows[0] };
}

export async function adminExcluirAula(req, aulaId) {
  await exigirAdmin(req);
  await query('delete from curso_aulas where id = $1', [aulaId]);
  return { ok: true };
}

export async function adminReordenarGrade(req, cursoId, corpo) {
  await exigirAdmin(req);
  const curso = await queryUm('select id from cursos where id = $1', [cursoId]);
  if (!curso) throw new ErroApi('Curso não encontrado.', 404);
  return transacao(async (client) => {
    for (const [i, moduloId] of (corpo.modulos ?? []).entries()) {
      await client.query(
        'update curso_modulos set ordem = $1, atualizado_em = now() where id = $2 and curso_id = $3',
        [i, moduloId, cursoId]);
    }
    for (const item of corpo.aulas ?? []) {
      await client.query(
        'update curso_aulas set ordem = $1, atualizado_em = now() where id = $2',
        [Number(item.ordem) || 0, item.id]);
    }
    const { modulos } = await gradeDoCurso(cursoId, (t, p) => client.query(t, p));
    return { modulos };
  });
}

export async function adminListarMatriculas(req, { status = '', cursoId = '' } = {}) {
  await exigirAdmin(req);
  const params = [];
  let sql = `
    select m.*, c.titulo as curso_titulo, c.slug as curso_slug,
      cl.nome as aluna_nome, cl.telefone as aluna_telefone
    from matriculas m
    join cursos c on c.id = m.curso_id
    join clientes cl on cl.id = m.cliente_id`;
  const filtros = [];
  if (status) { params.push(String(status)); filtros.push(`m.status = $${params.length}`); }
  if (cursoId) { params.push(String(cursoId)); filtros.push(`m.curso_id = $${params.length}`); }
  if (filtros.length) sql += ` where ${filtros.join(' and ')}`;
  sql += ' order by m.iniciada_em desc limit 300';
  const matriculas = (await query(sql, params)).rows;
  const resultado = [];
  for (const m of matriculas) {
    const progresso = await progressoDaMatricula(m.id, m.curso_id);
    resultado.push({
      ...serializarMatricula(m, { slug: m.curso_slug, titulo: m.curso_titulo }),
      aluna: { id: m.cliente_id, nome: m.aluna_nome, telefone: m.aluna_telefone },
      progresso: {
        total_aulas: progresso.total_aulas, aulas_concluidas: progresso.aulas_concluidas,
        percentual: progresso.percentual,
      },
    });
  }
  const resumo = (await query(
    `select c.id, c.titulo, c.slug,
       count(m.id) filter (where m.status in ('ativa','concluida'))::int as pagas,
       count(m.id) filter (where m.status = 'aguardando_pagamento')::int as pendentes,
       count(m.id) filter (where m.status = 'concluida')::int as concluidas,
       coalesce(sum(m.valor_total) filter (where m.status in ('ativa','concluida')), 0)::float as receita
     from cursos c left join matriculas m on m.curso_id = c.id
     group by c.id, c.titulo, c.slug order by c.ordem, c.titulo`)).rows;
  return { matriculas: resultado, resumo };
}

export async function adminDetalheMatricula(req, id) {
  await exigirAdmin(req);
  const m = await queryUm(
    `select m.*, c.titulo as curso_titulo, c.slug as curso_slug, c.carga_horas,
       cl.nome as aluna_nome, cl.telefone as aluna_telefone, cl.email as aluna_email
     from matriculas m join cursos c on c.id = m.curso_id join clientes cl on cl.id = m.cliente_id
     where m.id = $1`, [id]);
  if (!m) throw new ErroApi('Matrícula não encontrada.', 404);
  const progresso = await progressoDaMatricula(m.id, m.curso_id);
  const certificado = await queryUm('select * from certificados where matricula_id = $1', [id]);
  const pedidoKit = m.pedido_kit_id
    ? await queryUm('select id, numero, status, total from loja_pedidos where id = $1', [m.pedido_kit_id])
    : null;
  return {
    matricula: {
      ...serializarMatricula(m, { slug: m.curso_slug, titulo: m.curso_titulo, carga_horas: m.carga_horas }),
      aluna: { id: m.cliente_id, nome: m.aluna_nome, telefone: m.aluna_telefone, email: m.aluna_email },
      pedido_kit: pedidoKit ? {
        id: pedidoKit.id, numero: pedidoKit.numero, status: pedidoKit.status, total: Number(pedidoKit.total),
      } : null,
    },
    progresso: {
      total_aulas: progresso.total_aulas, aulas_concluidas: progresso.aulas_concluidas,
      percentual: progresso.percentual,
      aulas: progresso.aulas.map((a) => ({
        id: a.id, titulo: a.titulo,
        concluida: Boolean(progresso.porAula.get(a.id)?.concluida_em),
        concluida_em: progresso.porAula.get(a.id)?.concluida_em ?? null,
        posicao_segundos: Number(progresso.porAula.get(a.id)?.posicao_segundos ?? 0),
      })),
    },
    certificado: certificado ? serializarCertificado(certificado) : null,
  };
}

export async function adminCancelarMatricula(req, id) {
  await exigirAdmin(req);
  return transacao(async (client) => {
    const m = (await client.query('select * from matriculas where id = $1 for update', [id])).rows[0];
    if (!m) throw new ErroApi('Matrícula não encontrada.', 404);
    if (m.status === 'cancelada') return { ok: true, ja_cancelada: true };
    if (m.status === 'concluida') throw new ErroApi('Matrícula concluída não pode ser cancelada (o certificado já foi emitido).', 409);
    await client.query(
      "update matriculas set status = 'cancelada', atualizado_em = now() where id = $1", [id]);
    await registrarEvento('matricula_cancelada', id, { origem: 'admin', de: m.status }, client);
    return { ok: true };
  });
}

export async function adminListarAlunas(req) {
  await exigirAdmin(req);
  const alunas = (await query(
    `select cl.id, cl.nome, cl.telefone, cl.email,
       count(m.id)::int as total_matriculas,
       count(m.id) filter (where m.status in ('ativa','concluida'))::int as ativas,
       count(m.id) filter (where m.status = 'concluida')::int as concluidas
     from clientes cl join matriculas m on m.cliente_id = cl.id
     group by cl.id, cl.nome, cl.telefone, cl.email
     order by cl.nome limit 300`)).rows;
  const resultado = [];
  for (const a of alunas) {
    const ms = (await query(
      `select m.id, m.curso_id, m.status, c.titulo, c.slug
       from matriculas m join cursos c on c.id = m.curso_id
       where m.cliente_id = $1 order by m.iniciada_em desc`, [a.id])).rows;
    const cursos = [];
    for (const m of ms) {
      const p = await progressoDaMatricula(m.id, m.curso_id);
      cursos.push({
        matricula_id: m.id, titulo: m.titulo, slug: m.slug, status: m.status,
        percentual: p.percentual, aulas_concluidas: p.aulas_concluidas, total_aulas: p.total_aulas,
      });
    }
    resultado.push({ ...a, cursos });
  }
  return { alunas: resultado };
}

export async function adminListarCertificados(req) {
  await exigirAdmin(req);
  const certs = (await query(
    `select cert.*, c.titulo as curso_titulo_atual, cl.telefone as aluna_telefone
     from certificados cert
     join matriculas m on m.id = cert.matricula_id
     join cursos c on c.id = m.curso_id
     join clientes cl on cl.id = m.cliente_id
     order by cert.emitido_em desc limit 300`)).rows;
  return {
    certificados: certs.map((c) => ({
      ...serializarCertificado(c),
      matricula_id: c.matricula_id,
      aluna_telefone: c.aluna_telefone,
      revogado_motivo: c.revogado_motivo ?? null,
    })),
  };
}

export async function adminRevogarCertificado(req, id, corpo) {
  await exigirAdmin(req);
  const cert = await queryUm('select * from certificados where id = $1', [id]);
  if (!cert) throw new ErroApi('Certificado não encontrado.', 404);
  if (cert.revogado_em) return { certificado: serializarCertificado(cert), ja_revogado: true };
  const motivo = String(corpo.motivo ?? '').trim().slice(0, 300) || 'Revogado pela Carol no painel';
  const atualizado = await queryUm(
    `update certificados set revogado_em = now(), revogado_motivo = $1 where id = $2 returning *`,
    [motivo, id]);
  await registrarEvento('certificado_revogado', id, { codigo: cert.codigo, motivo });
  return { certificado: serializarCertificado(atualizado) };
}

export async function adminRelatoriosCursos(req) {
  await exigirAdmin(req);
  const porCurso = (await query(
    `select c.id, c.titulo, c.slug,
       count(m.id)::int as total,
       count(m.id) filter (where m.status in ('ativa','concluida'))::int as pagas,
       count(m.id) filter (where m.status = 'aguardando_pagamento')::int as pendentes,
       count(m.id) filter (where m.status = 'concluida')::int as concluidas,
       coalesce(sum(m.valor_total) filter (where m.status in ('ativa','concluida')), 0)::float as receita,
       count(m.id) filter (where m.com_kit and m.status in ('ativa','concluida'))::int as com_kit
     from cursos c left join matriculas m on m.curso_id = c.id
     group by c.id, c.titulo, c.slug, c.ordem order by c.ordem, c.titulo`)).rows;
  const certificados = await queryUm(
    `select count(*)::int as emitidos,
       count(*) filter (where revogado_em is not null)::int as revogados
     from certificados`);
  return {
    por_curso: porCurso,
    certificados: certificados,
    ambiente_teste: modoPagamentos() === 'simulado',
    aviso: modoPagamentos() === 'simulado'
      ? 'Receita simulada (ambiente de teste): nenhum dinheiro real foi movimentado.'
      : null,
  };
}
