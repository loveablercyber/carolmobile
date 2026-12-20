// Catálogo: leitura para site/WhatsApp e validação da seleção da cliente.
// Preço e duração são sempre recalculados aqui a partir do banco.
import { query, queryUm } from './db.js';
import { calcularPrecoTempo, calcularSinal } from './precos.js';
import { ErroApi } from './util.js';

function numero(v) { return v == null ? null : Number(v); }

function servicoPublico(s, grade, ajustes, opcionais) {
  return {
    id: s.id,
    codigo: s.codigo,
    categoria_id: s.categoria_id,
    nome: s.nome,
    descricao: s.descricao,
    foto_url: s.foto_url,
    preco_base: numero(s.preco_base),
    preco_tipo: s.preco_tipo,
    duracao_min: s.duracao_min,
    sinal_tipo: s.sinal_tipo,
    sinal_valor: numero(s.sinal_valor),
    precisa_avaliacao: s.precisa_avaliacao,
    retorno_dias: s.retorno_dias,
    garantia_dias: s.garantia_dias,
    ordem: s.ordem,
    grade: grade.map((g) => ({ comprimento: g.comprimento, gramas: g.gramas, preco: numero(g.preco) })),
    ajustes: ajustes.map((a) => ({ id: a.id, rotulo: a.rotulo, preco: numero(a.preco), duracao_min: a.duracao_min, ordem: a.ordem })),
    opcionais: opcionais.map((o) => ({
      id: o.id, codigo: o.codigo, nome: o.nome, descricao: o.descricao,
      preco: numero(o.preco), duracao_min: o.duracao_min,
      ajustes: o.ajustes.map((a) => ({ id: a.id, rotulo: a.rotulo, preco: numero(a.preco), duracao_min: a.duracao_min, ordem: a.ordem })),
    })),
  };
}

// Catálogo completo para um canal ('site' | 'whatsapp').
export async function buscarCatalogo(canal = 'site') {
  const coluna = canal === 'whatsapp' ? 'mostrar_whatsapp' : 'mostrar_site';
  const categorias = (await query(
    'select * from categorias where ativo = true order by ordem, nome')).rows;
  const servicos = (await query(
    `select * from servicos where ativo = true and ${coluna} = true order by ordem, nome`)).rows;
  if (!servicos.length) return { categorias: categorias.map((c) => ({ ...c, servicos: [] })) };

  const ids = servicos.map((s) => s.id);
  const grades = (await query('select * from grade_precos where servico_id = any($1)', [ids])).rows;
  const ajustes = (await query('select * from ajustes where servico_id = any($1) order by ordem', [ids])).rows;
  const ligacoes = (await query(
    `select so.servico_id, so.ordem as ligacao_ordem, o.*
     from servico_opcionais so join opcionais o on o.id = so.opcional_id
     where so.servico_id = any($1) and o.ativo = true order by so.ordem, o.ordem`, [ids])).rows;
  const opcionalIds = [...new Set(ligacoes.map((l) => l.id))];
  const opcionalAjustes = opcionalIds.length
    ? (await query('select * from opcional_ajustes where opcional_id = any($1) order by ordem', [opcionalIds])).rows
    : [];

  const porServico = new Map(servicos.map((s) => [s.id, { grade: [], ajustes: [], opcionais: [] }]));
  for (const g of grades) porServico.get(g.servico_id)?.grade.push(g);
  for (const a of ajustes) porServico.get(a.servico_id)?.ajustes.push(a);
  for (const l of ligacoes) {
    porServico.get(l.servico_id)?.opcionais.push({
      ...l, ajustes: opcionalAjustes.filter((a) => a.opcional_id === l.id),
    });
  }

  return {
    categorias: categorias.map((c) => ({
      id: c.id, codigo: c.codigo, nome: c.nome, descricao: c.descricao, foto_url: c.foto_url, ordem: c.ordem,
      servicos: servicos
        .filter((s) => s.categoria_id === c.id)
        .map((s) => {
          const extra = porServico.get(s.id);
          return servicoPublico(s, extra.grade, extra.ajustes, extra.opcionais);
        }),
    })).filter((c) => c.servicos.length > 0),
  };
}

export async function buscarServico(id) {
  return queryUm('select * from servicos where id = $1 and ativo = true', [id]);
}

// Valida a seleção (grade/ajuste/opcionais) contra o banco e calcula preço/tempo/sinal.
// selecaoCliente: {grade:{comprimento,gramas}|null, ajuste_id, opcionais:[id|{id,ajuste_id}]}
export async function validarSelecao(servicoId, selecaoCliente = {}) {
  const servico = await buscarServico(servicoId);
  if (!servico) throw new ErroApi('Serviço não encontrado.', 404);

  const grades = (await query('select * from grade_precos where servico_id = $1', [servico.id])).rows;
  const ajustes = (await query('select * from ajustes where servico_id = $1 order by ordem', [servico.id])).rows;

  let grade = null;
  let ajuste = null;
  if (grades.length) {
    const g = selecaoCliente.grade;
    if (!g || g.comprimento == null || g.gramas == null) {
      throw new ErroApi('Escolha o comprimento e a quantidade (gramas) do cabelo.');
    }
    grade = grades.find((x) => x.comprimento === String(g.comprimento) && Number(x.gramas) === Number(g.gramas));
    if (!grade) throw new ErroApi('Essa combinação de comprimento e gramas não está disponível.');
  } else if (ajustes.length) {
    if (!selecaoCliente.ajuste_id) throw new ErroApi('Escolha uma das opções deste serviço.');
    ajuste = ajustes.find((a) => a.id === selecaoCliente.ajuste_id);
    if (!ajuste) throw new ErroApi('Opção inválida para este serviço.');
  }

  const pedidos = Array.isArray(selecaoCliente.opcionais) ? selecaoCliente.opcionais : [];
  const itens = [];
  if (pedidos.length) {
    const ligacoes = (await query(
      `select o.* from servico_opcionais so join opcionais o on o.id = so.opcional_id
       where so.servico_id = $1 and o.ativo = true`, [servico.id])).rows;
    const vistos = new Set();
    for (const pedido of pedidos) {
      const opcionalId = typeof pedido === 'string' ? pedido : pedido?.id;
      const ajusteId = typeof pedido === 'string' ? null : pedido?.ajuste_id;
      if (!opcionalId || vistos.has(opcionalId)) continue;
      vistos.add(opcionalId);
      const opcional = ligacoes.find((o) => o.id === opcionalId);
      if (!opcional) throw new ErroApi('Um dos opcionais escolhidos não está disponível para este serviço.');
      let ajusteOpcional = null;
      const ajustesOpcional = (await query(
        'select * from opcional_ajustes where opcional_id = $1 order by ordem', [opcional.id])).rows;
      if (ajustesOpcional.length) {
        if (!ajusteId) throw new ErroApi(`Escolha uma opção para "${opcional.nome}".`);
        ajusteOpcional = ajustesOpcional.find((a) => a.id === ajusteId);
        if (!ajusteOpcional) throw new ErroApi(`Opção inválida para "${opcional.nome}".`);
      }
      itens.push({ opcional, ajuste: ajusteOpcional });
    }
  }

  const calculo = calcularPrecoTempo({ servico, grade, ajuste, opcionais: itens });
  const sinal = calcularSinal(servico, calculo.precoTotal);
  return { servico, grade, ajuste, itensOpcionais: itens, calculo, sinal };
}

// Snapshot gravado no agendamento (preço/tempo/política do momento da reserva).
export function montarSnapshot({ servico, calculo, sinal, config, extra = {} }) {
  return {
    servico: { id: servico.id, codigo: servico.codigo, nome: servico.nome },
    base: calculo.detalheBase,
    opcionais: calculo.itensOpcionais,
    preco_total: calculo.precoTotal,
    duracao_min: calculo.duracaoMin,
    sinal: { tipo: servico.sinal_tipo, valor: sinal.valor, exigido: sinal.exigido },
    garantia_dias: servico.garantia_dias,
    retorno_dias: servico.retorno_dias,
    politica_cancelamento: config?.politica_cancelamento ?? null,
    ...extra,
  };
}
