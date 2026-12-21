// Painel da Carol (Admin): login, agenda, catálogo em 1 tela, clientes,
// fichas com foto antes/depois, concluir atendimento, lembretes, avaliações,
// configurações e conversas do WhatsApp em handoff.
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { query, queryUm, transacao, getConfig, registrarEvento } from './db.js';
import { verificarSenha, hashSenha, criarSessaoAdmin, exigirAdmin } from './auth.js';
import { criarAgendamento, remarcarAgendamento, cancelarAgendamento, aprovarAvaliacao } from './agenda.js';
import { agendarPosAtendimento, processarFilaLembretes } from './lembretes.js';
import { enviarMensagemWhatsApp } from './whatsapp.js';
import { baixarEstoqueMaterial } from './loja.js';
import {
  normalizarTelefone, emailValido, dataLocalDe, somarDias, dataValida,
  instanteDeDataHoraLocal, ErroApi,
} from './util.js';

const UPLOAD_DIR = process.env.UPLOAD_DIR || '/data/uploads';
const FOTO_MAX_BYTES = 5 * 1024 * 1024;

// --------------------------------------------------------------------- login
export async function adminEntrar({ email, senha }) {
  if (!emailValido(email)) throw new ErroApi('Informe um e-mail válido.');
  const admin = await queryUm('select * from admin_usuarios where email = $1', [String(email).trim().toLowerCase()]);
  if (!admin || !(await verificarSenha(senha ?? '', admin.senha_hash))) {
    throw new ErroApi('E-mail ou senha incorretos.', 401);
  }
  const { cookie } = await criarSessaoAdmin(admin.id);
  return { cookie, admin: { email: admin.email, trocar_senha: admin.trocar_senha } };
}

export async function adminTrocarSenha(req, { senha_atual, nova_senha }) {
  const admin = await exigirAdmin(req);
  const registro = await queryUm('select * from admin_usuarios where id = $1', [admin.id]);
  if (!(await verificarSenha(senha_atual ?? '', registro.senha_hash))) {
    throw new ErroApi('Senha atual incorreta.', 401);
  }
  if (String(nova_senha ?? '').length < 8) throw new ErroApi('A nova senha precisa de pelo menos 8 caracteres.');
  await query('update admin_usuarios set senha_hash = $1, trocar_senha = false where id = $2',
    [await hashSenha(nova_senha), admin.id]);
  await registrarEvento('admin_senha_trocada', admin.id, {});
  return { ok: true };
}

// -------------------------------------------------------------------- agenda
async function agendamentosEntre(deISO, ateISO) {
  return (await query(
    `select a.*, c.nome as cliente_nome, c.telefone as cliente_telefone,
            s.nome as servico_nome, s.codigo as servico_codigo
     from agendamentos a
     join clientes c on c.id = a.cliente_id
     join servicos s on s.id = a.servico_id
     where a.inicio >= $1 and a.inicio < $2
     order by a.inicio`, [deISO, ateISO])).rows;
}

export async function adminHoje(req, dataParam) {
  await exigirAdmin(req);
  const data = dataValida(dataParam) ? dataParam : dataLocalDe(new Date());
  const de = instanteDeDataHoraLocal(data, '00:00');
  const ate = instanteDeDataHoraLocal(somarDias(data, 1), '00:00');
  const agendamentos = await agendamentosEntre(de, ate);
  return { data, agendamentos };
}

export async function adminAgenda(req, deParam, ateParam) {
  await exigirAdmin(req);
  const hoje = dataLocalDe(new Date());
  const de = dataValida(deParam) ? deParam : hoje;
  const ate = dataValida(ateParam) ? ateParam : somarDias(de, 7);
  const agendamentos = await agendamentosEntre(
    instanteDeDataHoraLocal(de, '00:00'), instanteDeDataHoraLocal(somarDias(ate, 1), '00:00'));
  return { de, ate, agendamentos };
}

export async function adminCriarAgendamento(req, corpo) {
  await exigirAdmin(req);
  const resultado = await criarAgendamento({
    nome: corpo.nome, telefone: corpo.telefone, servicoId: corpo.servico_id,
    grade: corpo.grade ?? null, ajusteId: corpo.ajuste_id ?? null,
    opcionais: corpo.opcionais ?? [], inicio: corpo.inicio, canal: 'admin',
  });
  return { agendamento: resultado.agendamento, tipo: resultado.tipo };
}

export async function adminRemarcar(req, id, corpo) {
  await exigirAdmin(req);
  const r = await remarcarAgendamento({ agendamentoId: id, novoInicio: corpo.novo_inicio });
  return { agendamento: r.agendamento };
}

export async function adminCancelar(req, id) {
  await exigirAdmin(req);
  const r = await cancelarAgendamento({ agendamentoId: id, origem: 'admin' });
  return { agendamento: r.agendamento, destino_sinal: r.destinoSinal };
}

// Conclui o atendimento: gera ficha + pós-atendimento + lembrete de retorno.
export async function adminConcluir(req, id, corpo = {}) {
  await exigirAdmin(req);
  const config = await getConfig();
  return transacao(async (client) => {
    const r = await client.query('select * from agendamentos where id = $1 for update', [id]);
    const agendamento = r.rows[0];
    if (!agendamento) throw new ErroApi('Agendamento não encontrado.', 404);
    if (!['confirmado', 'aguardando_sinal'].includes(agendamento.status)) {
      throw new ErroApi('Este agendamento não está ativo para concluir.');
    }
    const cliente = (await client.query('select * from clientes where id = $1', [agendamento.cliente_id])).rows[0];
    const servico = (await client.query('select * from servicos where id = $1', [agendamento.servico_id])).rows[0];
    const dataAtendimento = dataLocalDe(agendamento.inicio);
    const garantiaDias = agendamento.snapshot?.garantia_dias ?? servico.garantia_dias ?? 30;
    const retornoDias = agendamento.snapshot?.retorno_dias ?? servico.retorno_dias;

    const fotoAntes = corpo.foto_antes ? await salvarFotoBase64(corpo.foto_antes) : null;
    const fotoDepois = corpo.foto_depois ? await salvarFotoBase64(corpo.foto_depois) : null;

    // Etapa 4: combo com material da loja baixa o estoque ao concluir.
    // Sem estoque suficiente, a conclusão é barrada com mensagem clara
    // (ajuste o estoque no painel e conclua de novo) — nunca baixa em silêncio.
    let material = null;
    if (servico.material_produto_id) {
      material = await baixarEstoqueMaterial(client, {
        produtoId: servico.material_produto_id,
        varianteId: servico.material_variante_id ?? null,
        quantidade: servico.material_qtd ?? 1,
        motivo: `Material do combo ${servico.nome} — atendimento de ${cliente.nome}`,
      });
      await registrarEvento('material_baixado', agendamento.id, {
        servico: servico.codigo, ...material,
      }, client);
    }

    const ficha = (await client.query(
      `insert into fichas (cliente_id, agendamento_id, servico_nome, detalhes, foto_antes_url, foto_depois_url,
                           consentimento_foto, orientacoes, garantia_ate, retorno_em)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`,
      [cliente.id, agendamento.id, agendamento.snapshot?.servico?.nome ?? servico.nome,
       JSON.stringify({ snapshot: agendamento.snapshot, observacoes: corpo.observacoes ?? null, material }),
       fotoAntes, fotoDepois, corpo.consentimento_foto === true,
       corpo.orientacoes ?? null,
       somarDias(dataAtendimento, garantiaDias),
       retornoDias ? somarDias(dataAtendimento, retornoDias) : null])).rows[0];

    const atualizado = (await client.query(
      `update agendamentos set status = 'concluido' where id = $1 returning *`, [agendamento.id])).rows[0];

    await agendarPosAtendimento({ agendamento: atualizado, ficha, cliente, config }, client);
    await registrarEvento('atendimento_concluido', agendamento.id, { ficha_id: ficha.id }, client);
    return { agendamento: atualizado, ficha, material };
  });
}

export async function adminAprovarAvaliacao(req, id, corpo = {}) {
  await exigirAdmin(req);
  const r = await aprovarAvaliacao(id, corpo.servico_id ?? null);
  const cliente = await queryUm('select * from clientes where id = $1', [r.avaliacao.cliente_id]);
  await enviarMensagemWhatsApp(cliente.telefone, {
    texto: `Oi, ${cliente.nome.split(' ')[0]}! 💛 A Carol avaliou seu cabelo e já liberou o agendamento do seu *${r.avaliacao.snapshot.avaliacao_para.servico_nome}*.\n\nEscolha o melhor horário por aqui:\n${r.link}\n\nO valor da avaliação (R$ 40) já está abatido.`,
    referencia: `avaliacao:${r.avaliacao.id}`,
  }).catch(() => {});
  return { ok: true, link: r.link };
}

// ---------------------------------------------------------------- categorias
export async function adminListarCategorias(req) {
  await exigirAdmin(req);
  return { categorias: (await query('select * from categorias order by ordem, nome')).rows };
}

function codigoDe(texto, reserva) {
  const base = String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return base || reserva;
}

export async function adminSalvarCategoria(req, corpo, id = null) {
  await exigirAdmin(req);
  const nome = String(corpo.nome ?? '').trim();
  if (!nome) throw new ErroApi('Informe o nome da categoria.');
  if (id) {
    const r = await query(
      `update categorias set nome = $1, descricao = $2, foto_url = $3, ordem = $4, ativo = $5, atualizado_em = now()
       where id = $6 returning *`,
      [nome, corpo.descricao ?? null, corpo.foto_url ?? null, Number(corpo.ordem) || 0, corpo.ativo !== false, id]);
    if (!r.rows[0]) throw new ErroApi('Categoria não encontrada.', 404);
    return { categoria: r.rows[0] };
  }
  const codigo = corpo.codigo ? codigoDe(corpo.codigo, 'categoria') : codigoDe(nome, 'categoria');
  const r = await query(
    `insert into categorias (codigo, nome, descricao, foto_url, ordem) values ($1,$2,$3,$4,$5)
     on conflict (codigo) do update set nome = excluded.nome returning *`,
    [codigo, nome, corpo.descricao ?? null, corpo.foto_url ?? null, Number(corpo.ordem) || 0]);
  return { categoria: r.rows[0] };
}

export async function adminExcluirCategoria(req, id) {
  await exigirAdmin(req);
  const emUso = await queryUm('select count(*)::int as total from servicos where categoria_id = $1', [id]);
  if (emUso.total > 0) throw new ErroApi('Esta categoria tem serviços. Mova ou exclua os serviços antes.');
  await query('delete from categorias where id = $1', [id]);
  return { ok: true };
}

// ------------------------------------------------------------------ serviços
export async function adminListarServicos(req) {
  await exigirAdmin(req);
  const servicos = (await query('select * from servicos order by ordem, nome')).rows;
  const ids = servicos.map((s) => s.id);
  const grades = ids.length ? (await query('select * from grade_precos where servico_id = any($1)', [ids])).rows : [];
  const ajustes = ids.length ? (await query('select * from ajustes where servico_id = any($1) order by ordem', [ids])).rows : [];
  const ligacoes = ids.length ? (await query('select * from servico_opcionais where servico_id = any($1) order by ordem', [ids])).rows : [];
  const recomendados = ids.length
    ? (await query('select * from servico_produtos_recomendados where servico_id = any($1) order by ordem', [ids])).rows : [];
  return {
    servicos: servicos.map((s) => ({
      ...s,
      grade: grades.filter((g) => g.servico_id === s.id),
      ajustes: ajustes.filter((a) => a.servico_id === s.id),
      opcionais_ids: ligacoes.filter((l) => l.servico_id === s.id).map((l) => l.opcional_id),
      produtos_recomendados_ids: recomendados.filter((r) => r.servico_id === s.id).map((r) => r.produto_id),
    })),
  };
}

function validarServico(corpo) {
  const nome = String(corpo.nome ?? '').trim();
  if (!nome) throw new ErroApi('Informe o nome do serviço.');
  if (!corpo.categoria_id) throw new ErroApi('Escolha a categoria do serviço.');
  const duracao = Number(corpo.duracao_min);
  if (!Number.isFinite(duracao) || duracao < 5 || duracao > 1440) throw new ErroApi('Duração inválida (5 a 1440 minutos).');
  const sinalTipo = ['nenhum', 'fixo', 'percentual'].includes(corpo.sinal_tipo) ? corpo.sinal_tipo : 'nenhum';
  const sinalValor = Math.max(0, Number(corpo.sinal_valor) || 0);
  if (sinalTipo === 'percentual' && sinalValor > 100) throw new ErroApi('Sinal percentual não pode passar de 100%.');
  if (corpo.preco_base != null && corpo.preco_base !== '' && !(Number(corpo.preco_base) >= 0)) {
    throw new ErroApi('Preço base inválido.');
  }
  const materialQtd = Number(corpo.material_qtd ?? 1);
  if (!Number.isInteger(materialQtd) || materialQtd < 1 || materialQtd > 99) {
    throw new ErroApi('Quantidade do material vinculado: de 1 a 99.');
  }
  return {
    nome, categoria_id: corpo.categoria_id,
    descricao: corpo.descricao ?? null, foto_url: corpo.foto_url ?? null,
    preco_base: corpo.preco_base == null || corpo.preco_base === '' ? null : Number(corpo.preco_base),
    preco_tipo: corpo.preco_tipo === 'a_partir_de' ? 'a_partir_de' : 'fixo',
    duracao_min: duracao, sinal_tipo: sinalTipo, sinal_valor: sinalValor,
    precisa_avaliacao: corpo.precisa_avaliacao === true,
    retorno_dias: corpo.retorno_dias ? Number(corpo.retorno_dias) : null,
    garantia_dias: corpo.garantia_dias == null ? 30 : Number(corpo.garantia_dias),
    mostrar_site: corpo.mostrar_site !== false, mostrar_whatsapp: corpo.mostrar_whatsapp !== false,
    ativo: corpo.ativo !== false, ordem: Number(corpo.ordem) || 0,
    material_produto_id: corpo.material_produto_id || null,
    material_variante_id: corpo.material_produto_id ? (corpo.material_variante_id || null) : null,
    material_qtd: materialQtd,
  };
}

// Salva serviço + grade + ajustes + ligações de opcionais numa transação (1 tela).
export async function adminSalvarServico(req, corpo, id = null) {
  await exigirAdmin(req);
  const dados = validarServico(corpo);
  return transacao(async (client) => {
    if (dados.material_produto_id) {
      const produto = (await client.query(
        'select id from loja_produtos where id = $1', [dados.material_produto_id])).rows[0];
      if (!produto) throw new ErroApi('Produto de material vinculado não encontrado.', 404);
      if (dados.material_variante_id) {
        const variante = (await client.query(
          'select id from loja_variantes where id = $1 and produto_id = $2',
          [dados.material_variante_id, dados.material_produto_id])).rows[0];
        if (!variante) throw new ErroApi('Variante do material não pertence ao produto escolhido.', 404);
      }
    }
    let servico;
    if (id) {
      const r = await client.query(
        `update servicos set categoria_id=$1, nome=$2, descricao=$3, foto_url=$4, preco_base=$5, preco_tipo=$6,
           duracao_min=$7, sinal_tipo=$8, sinal_valor=$9, precisa_avaliacao=$10, retorno_dias=$11, garantia_dias=$12,
           mostrar_site=$13, mostrar_whatsapp=$14, ativo=$15, ordem=$16,
           material_produto_id=$17, material_variante_id=$18, material_qtd=$19, atualizado_em=now()
         where id=$20 returning *`,
        [dados.categoria_id, dados.nome, dados.descricao, dados.foto_url, dados.preco_base, dados.preco_tipo,
         dados.duracao_min, dados.sinal_tipo, dados.sinal_valor, dados.precisa_avaliacao, dados.retorno_dias,
         dados.garantia_dias, dados.mostrar_site, dados.mostrar_whatsapp, dados.ativo, dados.ordem,
         dados.material_produto_id, dados.material_variante_id, dados.material_qtd, id]);
      servico = r.rows[0];
      if (!servico) throw new ErroApi('Serviço não encontrado.', 404);
    } else {
      const codigo = corpo.codigo ? codigoDe(corpo.codigo, 'servico') : codigoDe(dados.nome, 'servico');
      let r;
      try {
        r = await client.query(
          `insert into servicos (codigo, categoria_id, nome, descricao, foto_url, preco_base, preco_tipo, duracao_min,
             sinal_tipo, sinal_valor, precisa_avaliacao, retorno_dias, garantia_dias, mostrar_site, mostrar_whatsapp, ativo, ordem,
             material_produto_id, material_variante_id, material_qtd)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) returning *`,
          [codigo, dados.categoria_id, dados.nome, dados.descricao, dados.foto_url, dados.preco_base, dados.preco_tipo,
           dados.duracao_min, dados.sinal_tipo, dados.sinal_valor, dados.precisa_avaliacao, dados.retorno_dias,
           dados.garantia_dias, dados.mostrar_site, dados.mostrar_whatsapp, dados.ativo, dados.ordem,
           dados.material_produto_id, dados.material_variante_id, dados.material_qtd]);
      } catch (err) {
        if (err.code === '23505') throw new ErroApi('Já existe um serviço com esse nome/código. Altere o nome ou edite o existente.');
        throw err;
      }
      servico = r.rows[0];
    }

    if (Array.isArray(corpo.grade)) {
      await client.query('delete from grade_precos where servico_id = $1', [servico.id]);
      const celulasVistas = new Set();
      for (const celula of corpo.grade) {
        const preco = Number(celula.preco);
        if (!celula.comprimento || !celula.gramas || !(preco >= 0)) continue;
        const chave = `${celula.comprimento}|${Number(celula.gramas)}`;
        if (celulasVistas.has(chave)) continue;
        celulasVistas.add(chave);
        await client.query(
          'insert into grade_precos (servico_id, comprimento, gramas, preco) values ($1,$2,$3,$4)',
          [servico.id, String(celula.comprimento), Number(celula.gramas), preco]);
      }
    }
    if (Array.isArray(corpo.ajustes)) {
      await client.query('delete from ajustes where servico_id = $1', [servico.id]);
      let ordem = 0;
      for (const ajuste of corpo.ajustes) {
        if (!String(ajuste.rotulo ?? '').trim()) continue;
        await client.query(
          'insert into ajustes (servico_id, rotulo, preco, duracao_min, ordem) values ($1,$2,$3,$4,$5)',
          [servico.id, String(ajuste.rotulo).trim(), Number(ajuste.preco) || 0,
           ajuste.duracao_min ? Number(ajuste.duracao_min) : null, ordem++]);
      }
    }
    const opcionaisIds = Array.isArray(corpo.opcionais_ids) ? corpo.opcionais_ids
      : (Array.isArray(corpo.opcionais) ? corpo.opcionais : null);
    if (opcionaisIds) {
      await client.query('delete from servico_opcionais where servico_id = $1', [servico.id]);
      let ordem = 0;
      for (const opcionalId of opcionaisIds) {
        await client.query(
          'insert into servico_opcionais (servico_id, opcional_id, ordem) values ($1,$2,$3) on conflict do nothing',
          [servico.id, opcionalId, ordem++]);
      }
    }
    if (Array.isArray(corpo.produtos_recomendados_ids)) {
      await client.query('delete from servico_produtos_recomendados where servico_id = $1', [servico.id]);
      let ordem = 0;
      for (const produtoId of corpo.produtos_recomendados_ids.slice(0, 4)) {
        const produto = (await client.query('select id from loja_produtos where id = $1', [produtoId])).rows[0];
        if (!produto) throw new ErroApi('Um dos produtos recomendados não foi encontrado.', 404);
        await client.query(
          'insert into servico_produtos_recomendados (servico_id, produto_id, ordem) values ($1,$2,$3) on conflict do nothing',
          [servico.id, produtoId, ordem++]);
      }
    }
    await registrarEvento('admin_servico_salvo', servico.id, { codigo: servico.codigo }, client);
    return { servico };
  });
}

export async function adminDuplicarServico(req, id) {
  await exigirAdmin(req);
  return transacao(async (client) => {
    const original = (await client.query('select * from servicos where id = $1', [id])).rows[0];
    if (!original) throw new ErroApi('Serviço não encontrado.', 404);
    const codigo = `${original.codigo}-copia-${Date.now().toString(36)}`;
    const copia = (await client.query(
      `insert into servicos (codigo, categoria_id, nome, descricao, foto_url, preco_base, preco_tipo, duracao_min,
         sinal_tipo, sinal_valor, precisa_avaliacao, retorno_dias, garantia_dias, mostrar_site, mostrar_whatsapp, ativo, ordem,
         material_produto_id, material_variante_id, material_qtd)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,false,$16,$17,$18,$19) returning *`,
      [codigo, original.categoria_id, `${original.nome} (cópia)`, original.descricao, original.foto_url,
       original.preco_base, original.preco_tipo, original.duracao_min, original.sinal_tipo, original.sinal_valor,
       original.precisa_avaliacao, original.retorno_dias, original.garantia_dias, original.mostrar_site,
       original.mostrar_whatsapp, original.ordem,
       original.material_produto_id ?? null, original.material_variante_id ?? null, original.material_qtd ?? 1])).rows[0];
    await client.query(
      `insert into grade_precos (servico_id, comprimento, gramas, preco)
       select $1, comprimento, gramas, preco from grade_precos where servico_id = $2`, [copia.id, id]);
    await client.query(
      `insert into ajustes (servico_id, rotulo, preco, duracao_min, ordem)
       select $1, rotulo, preco, duracao_min, ordem from ajustes where servico_id = $2`, [copia.id, id]);
    await client.query(
      `insert into servico_opcionais (servico_id, opcional_id, ordem)
       select $1, opcional_id, ordem from servico_opcionais where servico_id = $2`, [copia.id, id]);
    await client.query(
      `insert into servico_produtos_recomendados (servico_id, produto_id, ordem, ativo)
       select $1, produto_id, ordem, ativo from servico_produtos_recomendados where servico_id = $2`, [copia.id, id]);
    return { servico: copia };
  });
}

export async function adminInterruptoresServico(req, id, corpo) {
  await exigirAdmin(req);
  const campos = [];
  const valores = [];
  for (const campo of ['mostrar_site', 'mostrar_whatsapp', 'ativo', 'precisa_avaliacao']) {
    if (typeof corpo[campo] === 'boolean') {
      valores.push(corpo[campo]);
      campos.push(`${campo} = $${valores.length}`);
    }
  }
  if (!campos.length) throw new ErroApi('Nada para alterar.');
  valores.push(id);
  const r = await query(
    `update servicos set ${campos.join(', ')}, atualizado_em = now() where id = $${valores.length} returning *`, valores);
  if (!r.rows[0]) throw new ErroApi('Serviço não encontrado.', 404);
  return { servico: r.rows[0] };
}

export async function adminExcluirServico(req, id) {
  await exigirAdmin(req);
  const emUso = await queryUm('select count(*)::int as total from agendamentos where servico_id = $1', [id]);
  if (emUso.total > 0) {
    await query('update servicos set ativo = false where id = $1', [id]);
    return { ok: true, desativado: true, aviso: 'Serviço com histórico foi desativado (não excluído).' };
  }
  await query('delete from servicos where id = $1', [id]);
  return { ok: true };
}

// ----------------------------------------------------------------- opcionais
export async function adminListarOpcionais(req) {
  await exigirAdmin(req);
  const opcionais = (await query('select * from opcionais order by ordem, nome')).rows;
  const ids = opcionais.map((o) => o.id);
  const ajustes = ids.length
    ? (await query('select * from opcional_ajustes where opcional_id = any($1) order by ordem', [ids])).rows : [];
  return { opcionais: opcionais.map((o) => ({ ...o, ajustes: ajustes.filter((a) => a.opcional_id === o.id) })) };
}

export async function adminSalvarOpcional(req, corpo, id = null) {
  await exigirAdmin(req);
  const nome = String(corpo.nome ?? '').trim();
  if (!nome) throw new ErroApi('Informe o nome do opcional.');
  return transacao(async (client) => {
    let opcional;
    if (id) {
      const r = await client.query(
        `update opcionais set nome=$1, descricao=$2, preco=$3, duracao_min=$4, ativo=$5, ordem=$6, atualizado_em=now()
         where id=$7 returning *`,
        [nome, corpo.descricao ?? null, Number(corpo.preco) || 0, Number(corpo.duracao_min) || 0,
         corpo.ativo !== false, Number(corpo.ordem) || 0, id]);
      opcional = r.rows[0];
      if (!opcional) throw new ErroApi('Opcional não encontrado.', 404);
    } else {
      const codigo = corpo.codigo ? codigoDe(corpo.codigo, 'opcional') : codigoDe(nome, 'opcional');
      let r;
      try {
        r = await client.query(
          `insert into opcionais (codigo, nome, descricao, preco, duracao_min, ordem) values ($1,$2,$3,$4,$5,$6) returning *`,
          [codigo, nome, corpo.descricao ?? null, Number(corpo.preco) || 0, Number(corpo.duracao_min) || 0, Number(corpo.ordem) || 0]);
      } catch (err) {
        if (err.code === '23505') throw new ErroApi('Já existe um opcional com esse nome/código. Altere o nome ou edite o existente.');
        throw err;
      }
      opcional = r.rows[0];
    }
    if (Array.isArray(corpo.ajustes)) {
      await client.query('delete from opcional_ajustes where opcional_id = $1', [opcional.id]);
      let ordem = 0;
      for (const ajuste of corpo.ajustes) {
        if (!String(ajuste.rotulo ?? '').trim()) continue;
        await client.query(
          'insert into opcional_ajustes (opcional_id, rotulo, preco, duracao_min, ordem) values ($1,$2,$3,$4,$5)',
          [opcional.id, String(ajuste.rotulo).trim(), Number(ajuste.preco) || 0, Number(ajuste.duracao_min) || 0, ordem++]);
      }
    }
    return { opcional };
  });
}

export async function adminExcluirOpcional(req, id) {
  await exigirAdmin(req);
  await query('delete from opcionais where id = $1', [id]);
  return { ok: true };
}

// ------------------------------------------------------------------ clientes
export async function adminListarClientes(req, busca = '') {
  await exigirAdmin(req);
  const termo = `%${String(busca).replace(/[%_]/g, '')}%`;
  const clientes = (await query(
    `select c.*,
       (select count(*)::int from agendamentos a where a.cliente_id = c.id) as total_agendamentos,
       (select max(inicio) from agendamentos a where a.cliente_id = c.id and a.status = 'concluido') as ultimo_atendimento
     from clientes c
     where c.nome ilike $1 or c.telefone like $1
     order by c.nome limit 200`, [termo])).rows;
  return { clientes };
}

export async function adminDetalheCliente(req, id) {
  await exigirAdmin(req);
  const cliente = await queryUm('select * from clientes where id = $1', [id]);
  if (!cliente) throw new ErroApi('Cliente não encontrada.', 404);
  const agendamentos = (await query(
    'select * from agendamentos where cliente_id = $1 order by inicio desc limit 100', [id])).rows;
  const fichas = (await query(
    'select * from fichas where cliente_id = $1 order by criado_em desc limit 100', [id])).rows;
  return { cliente, agendamentos, fichas };
}

// --------------------------------------------------------------------- fotos
// Valida imagem por magic bytes (jpeg/png/webp) e salva em UPLOAD_DIR.
export async function salvarFotoBase64(base64) {
  const bruto = String(base64 ?? '').replace(/^data:image\/[a-z]+;base64,/i, '');
  const buffer = Buffer.from(bruto, 'base64');
  if (!buffer.length) throw new ErroApi('Foto inválida.');
  if (buffer.length > FOTO_MAX_BYTES) throw new ErroApi('Foto maior que 5 MB. Envie uma foto menor.');
  let extensao = null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) extensao = 'jpg';
  else if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) extensao = 'png';
  else if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') extensao = 'webp';
  if (!extensao) throw new ErroApi('Formato de foto não aceito. Use JPG, PNG ou WEBP.');
  await mkdir(UPLOAD_DIR, { recursive: true });
  const nome = `${randomUUID()}.${extensao}`;
  await writeFile(join(UPLOAD_DIR, nome), buffer);
  return `/uploads/${nome}`;
}

export async function adminCriarFicha(req, corpo) {
  await exigirAdmin(req);
  const clienteId = corpo.cliente_id;
  if (!clienteId) throw new ErroApi('Informe a cliente da ficha.');
  const cliente = await queryUm('select * from clientes where id = $1', [clienteId]);
  if (!cliente) throw new ErroApi('Cliente não encontrada.', 404);
  const fotoAntes = corpo.foto_antes ? await salvarFotoBase64(corpo.foto_antes) : null;
  const fotoDepois = corpo.foto_depois ? await salvarFotoBase64(corpo.foto_depois) : null;
  const ficha = await queryUm(
    `insert into fichas (cliente_id, agendamento_id, servico_nome, detalhes, foto_antes_url, foto_depois_url,
                         consentimento_foto, orientacoes, garantia_ate, retorno_em)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`,
    [clienteId, corpo.agendamento_id ?? null, String(corpo.servico_nome ?? 'Atendimento').slice(0, 160),
     JSON.stringify(corpo.detalhes ?? {}), fotoAntes, fotoDepois, corpo.consentimento_foto === true,
     corpo.orientacoes ?? null, corpo.garantia_ate ?? null, corpo.retorno_em ?? null]);
  return { ficha };
}

// ----------------------------------------------------------------- lembretes
export async function adminListarLembretes(req) {
  await exigirAdmin(req);
  const lembretes = (await query(
    `select l.*, c.nome as cliente_nome, c.telefone as cliente_telefone
     from lembretes l join clientes c on c.id = l.cliente_id
     order by l.agendado_para desc limit 200`)).rows;
  return { lembretes };
}

export async function adminEnviarLembrete(req, id) {
  await exigirAdmin(req);
  const lembrete = await queryUm(
    `select l.*, c.telefone from lembretes l join clientes c on c.id = l.cliente_id where l.id = $1`, [id]);
  if (!lembrete) throw new ErroApi('Lembrete não encontrado.', 404);
  const resultado = await enviarMensagemWhatsApp(lembrete.telefone, {
    texto: lembrete.mensagem, referencia: `lembrete:${lembrete.id}`,
  });
  await query('update lembretes set status = $1, enviado_em = now(), tentativas = tentativas + 1 where id = $2',
    [resultado.simulado ? 'simulado' : 'enviado', id]);
  return { ok: true, simulado: resultado.simulado };
}

export async function adminProcessarLembretes(req) {
  await exigirAdmin(req);
  return processarFilaLembretes();
}

// ----------------------------------------------------------------- avaliações
export async function adminListarAvaliacoes(req) {
  await exigirAdmin(req);
  const avaliacoes = (await query(
    `select av.*, c.nome as cliente_nome, a.snapshot -> 'servico' ->> 'nome' as servico_nome, a.inicio
     from avaliacoes av
     join clientes c on c.id = av.cliente_id
     join agendamentos a on a.id = av.agendamento_id
     order by av.criado_em desc limit 200`)).rows;
  return { avaliacoes };
}

// --------------------------------------------------------------- configurações
const CHAVES_CONFIG = [
  'nome_salao', 'expediente_seg_sex', 'expediente_sab', 'expediente_dom', 'slot_min',
  'antecedencia_min', 'horizonte_dias', 'avaliacao_preco', 'avaliacao_duracao_min',
  'retorno_antecedencia_dias', 'google_avaliacao_url', 'politica_cancelamento',
];

export async function adminConfiguracoes(req) {
  await exigirAdmin(req);
  return { configuracoes: await getConfig(true) };
}

export async function adminSalvarConfiguracoes(req, corpo) {
  await exigirAdmin(req);
  for (const chave of CHAVES_CONFIG) {
    if (corpo[chave] == null) continue;
    await query(
      `insert into configuracoes (chave, valor) values ($1,$2)
       on conflict (chave) do update set valor = excluded.valor, atualizado_em = now()`,
      [chave, String(corpo[chave])]);
  }
  await registrarEvento('admin_configuracoes', null, { chaves: Object.keys(corpo) });
  return { configuracoes: await getConfig(true) };
}

// ------------------------------------------------------------------ conversas
export async function adminConversas(req) {
  await exigirAdmin(req);
  const conversas = (await query(
    `select cv.*, c.nome as cliente_nome
     from conversas_whatsapp cv left join clientes c on c.telefone = cv.telefone
     order by cv.bot_pausado desc, cv.atualizado_em desc limit 100`)).rows;
  return { conversas };
}

export async function adminReativarBot(req, telefoneBruto) {
  await exigirAdmin(req);
  const telefone = normalizarTelefone(telefoneBruto) ?? String(telefoneBruto);
  await query(
    `update conversas_whatsapp set bot_pausado = false, estado = 'inicio', dados = '{}', atualizado_em = now()
     where telefone = $1`, [telefone]);
  return { ok: true };
}

export async function adminEventos(req) {
  await exigirAdmin(req);
  const eventos = (await query('select * from eventos order by criado_em desc limit 100')).rows;
  return { eventos };
}
