// Seed da Receita do salão (Etapa 4). Idempotente por código/mapeamento.
//
// CONFERIR COM A CAROL antes do corte de domínio: mensalidades, preços
// fechados dos pacotes e os serviços inclusos são valores de partida
// calculados sobre o catálogo atual (manutenção fita cabeça toda R$ 360,
// acidificação a partir de R$ 150, aplicação fita até 7 faixas R$ 290).
// - Plano Fita/Ponto R$ 159/mês: 1 manutenção cabeça toda (remover+aplicar)
//   + 1 acidificação por mês + 10% nos extras (opcionais).
// - Pacote Aplicação + Manutenções R$ 649: 1 aplicação fita + 2 manutenções
//   fita (avulso a partir de R$ 1.010) — validade 180 dias.
// - Pacote Tratamentos R$ 399: 3 acidificações (avulso a partir de R$ 450).
// Recomendados padrão: serviços de mega hair → óleo + shampoo (cuidados).
// Material dos combos: fibra russa lisa (variante Preto 60cm 150g) —
// a Carol ajusta produto/variante/quantidade no cadastro de cada serviço.
import { fileURLToPath } from 'node:url';
import { transacao, fecharPool } from '../server/db.js';

export const CATALOGO_RECEITA = {
  planos: [
    {
      codigo: 'plano-fita', nome: 'Plano Fita — manutenção em dia',
      descricao: 'Para quem usa fita adesiva: 1 manutenção completa e 1 acidificação por mês, com 10% de desconto nos extras (coloração, lavagem, tratamento).',
      mensalidade: 159, desconto_extras_pct: 10, ordem: 1,
      inclusos: [
        { servico: 'manutencao-fita', quantidade_mes: 1 },
        { servico: 'acidificacao', quantidade_mes: 1 },
      ],
    },
    {
      codigo: 'plano-ponto', nome: 'Plano Ponto Americano — manutenção em dia',
      descricao: 'Para quem usa ponto americano: 1 manutenção completa e 1 acidificação por mês, com 10% de desconto nos extras.',
      mensalidade: 159, desconto_extras_pct: 10, ordem: 2,
      inclusos: [
        { servico: 'manutencao-ponto', quantidade_mes: 1 },
        { servico: 'acidificacao', quantidade_mes: 1 },
      ],
    },
    {
      codigo: 'plano-tratamento', nome: 'Plano Tratamento — brilho todo mês',
      descricao: '1 acidificação por mês para manter o cabelo alinhado e brilhante, com 10% de desconto nos extras.',
      mensalidade: 99, desconto_extras_pct: 10, ordem: 3,
      inclusos: [
        { servico: 'acidificacao', quantidade_mes: 1 },
      ],
    },
  ],
  pacotes: [
    {
      codigo: 'pacote-aplicacao-manutencoes', nome: 'Aplicação + 2 manutenções (Fita)',
      descricao: 'Aplique sua fita adesiva e já garanta as 2 próximas manutenções com preço fechado. Ideal para não perder o retorno.',
      preco_fechado: 649, validade_dias: 180, ordem: 1,
      itens: [
        { servico: 'aplicacao-fita', quantidade: 1 },
        { servico: 'manutencao-fita', quantidade: 2 },
      ],
    },
    {
      codigo: 'pacote-tratamentos', nome: '3 acidificações',
      descricao: 'Três acidificações para usar ao longo de 4 meses: brilho e alinhamento contínuos com preço fechado.',
      preco_fechado: 399, validade_dias: 120, ordem: 2,
      itens: [
        { servico: 'acidificacao', quantidade: 3 },
      ],
    },
    {
      codigo: 'pacote-coloracao', nome: '2 colorações',
      descricao: 'Duas colorações completas com preço fechado para manter a cor sempre viva.',
      preco_fechado: 329, validade_dias: 180, ordem: 3,
      itens: [
        { servico: 'coloracao', quantidade: 2 },
      ],
    },
  ],
  // Produtos recomendados por código de serviço (padrão mega hair → cuidados)
  recomendados: {
    'combo-fita': ['oleo-reparador-capilar', 'shampoo-sem-sal-mega-hair'],
    'combo-ponto': ['oleo-reparador-capilar', 'shampoo-sem-sal-mega-hair'],
    'combo-entrelace': ['oleo-reparador-capilar', 'shampoo-sem-sal-mega-hair'],
    'combo-micro': ['oleo-reparador-capilar', 'shampoo-sem-sal-mega-hair'],
    'aplicacao-fita': ['oleo-reparador-capilar', 'shampoo-sem-sal-mega-hair'],
    'aplicacao-ponto': ['oleo-reparador-capilar', 'shampoo-sem-sal-mega-hair'],
    'aplicacao-entrelace': ['oleo-reparador-capilar', 'shampoo-sem-sal-mega-hair'],
    'aplicacao-micro': ['oleo-reparador-capilar', 'shampoo-sem-sal-mega-hair'],
    'manutencao-fita': ['oleo-reparador-capilar', 'shampoo-sem-sal-mega-hair'],
    'manutencao-ponto': ['oleo-reparador-capilar', 'shampoo-sem-sal-mega-hair'],
    'manutencao-entrelace': ['oleo-reparador-capilar', 'shampoo-sem-sal-mega-hair'],
    'manutencao-micro': ['oleo-reparador-capilar', 'shampoo-sem-sal-mega-hair'],
    acidificacao: ['oleo-reparador-capilar'],
    blindagem: ['oleo-reparador-capilar'],
    'botox-organic': ['oleo-reparador-capilar'],
    coloracao: ['shampoo-sem-sal-mega-hair', 'oleo-reparador-capilar'],
  },
  // Material vinculado aos combos (baixa de estoque ao concluir)
  materiais: {
    'combo-fita': { produto: 'fibra-russa-lisa', variante: 'Preto · 60cm · 150g', quantidade: 1 },
    'combo-ponto': { produto: 'fibra-russa-lisa', variante: 'Preto · 60cm · 150g', quantidade: 1 },
    'combo-entrelace': { produto: 'fibra-russa-lisa', variante: 'Preto · 60cm · 150g', quantidade: 1 },
    'combo-micro': { produto: 'fibra-russa-lisa', variante: 'Preto · 70cm · 200g', quantidade: 1 },
  },
};

export async function seedReceita(clientExistente = null) {
  const executar = async (client) => {
    const servicoId = async (codigo) => {
      const r = await client.query('select id from servicos where codigo = $1', [codigo]);
      return r.rows[0]?.id ?? null;
    };

    for (const p of CATALOGO_RECEITA.planos) {
      const r = await client.query(
        `insert into planos_manutencao (codigo, nome, descricao, mensalidade, desconto_extras_pct, ordem)
         values ($1,$2,$3,$4,$5,$6)
         on conflict (codigo) do update set nome = excluded.nome, descricao = excluded.descricao,
           mensalidade = excluded.mensalidade, desconto_extras_pct = excluded.desconto_extras_pct,
           ordem = excluded.ordem, ativo = true, atualizado_em = now()
         returning id`,
        [p.codigo, p.nome, p.descricao, p.mensalidade, p.desconto_extras_pct, p.ordem]);
      const planoId = r.rows[0].id;
      await client.query('delete from plano_servicos_inclusos where plano_id = $1', [planoId]);
      let ordem = 0;
      for (const incluso of p.inclusos) {
        const sid = await servicoId(incluso.servico);
        if (!sid) continue;
        await client.query(
          'insert into plano_servicos_inclusos (plano_id, servico_id, quantidade_mes, ordem) values ($1,$2,$3,$4)',
          [planoId, sid, incluso.quantidade_mes, ordem++]);
      }
    }

    for (const p of CATALOGO_RECEITA.pacotes) {
      const r = await client.query(
        `insert into pacotes (codigo, nome, descricao, preco_fechado, validade_dias, ordem)
         values ($1,$2,$3,$4,$5,$6)
         on conflict (codigo) do update set nome = excluded.nome, descricao = excluded.descricao,
           preco_fechado = excluded.preco_fechado, validade_dias = excluded.validade_dias,
           ordem = excluded.ordem, ativo = true, atualizado_em = now()
         returning id`,
        [p.codigo, p.nome, p.descricao, p.preco_fechado, p.validade_dias, p.ordem]);
      const pacoteId = r.rows[0].id;
      await client.query('delete from pacote_itens where pacote_id = $1', [pacoteId]);
      let ordem = 0;
      for (const item of p.itens) {
        const sid = await servicoId(item.servico);
        if (!sid) continue;
        await client.query(
          'insert into pacote_itens (pacote_id, servico_id, quantidade, ordem) values ($1,$2,$3,$4)',
          [pacoteId, sid, item.quantidade, ordem++]);
      }
    }

    // Recomendados: só grava onde ainda não há mapeamento (não sobrescreve
    // ajustes feitos pela Carol no painel ao rodar o seed de novo).
    let recomendadosGravados = 0;
    for (const [codigoServico, slugs] of Object.entries(CATALOGO_RECEITA.recomendados)) {
      const sid = await servicoId(codigoServico);
      if (!sid) continue;
      const existente = (await client.query(
        'select count(*)::int as t from servico_produtos_recomendados where servico_id = $1', [sid])).rows[0].t;
      if (existente > 0) continue;
      let ordem = 0;
      for (const slug of slugs) {
        const produto = (await client.query(
          'select id from loja_produtos where slug = $1', [slug])).rows[0];
        if (!produto) continue;
        await client.query(
          'insert into servico_produtos_recomendados (servico_id, produto_id, ordem) values ($1,$2,$3)',
          [sid, produto.id, ordem++]);
        recomendadosGravados += 1;
      }
    }

    // Material dos combos: só vincula onde ainda não há vínculo.
    let materiaisGravados = 0;
    for (const [codigoServico, material] of Object.entries(CATALOGO_RECEITA.materiais)) {
      const sid = await servicoId(codigoServico);
      if (!sid) continue;
      const atual = (await client.query(
        'select material_produto_id from servicos where id = $1', [sid])).rows[0];
      if (atual?.material_produto_id) continue;
      const produto = (await client.query(
        'select id from loja_produtos where slug = $1', [material.produto])).rows[0];
      if (!produto) continue;
      const variante = (await client.query(
        'select id from loja_variantes where produto_id = $1 and nome = $2',
        [produto.id, material.variante])).rows[0];
      await client.query(
        'update servicos set material_produto_id = $1, material_variante_id = $2, material_qtd = $3 where id = $4',
        [produto.id, variante?.id ?? null, material.quantidade, sid]);
      materiaisGravados += 1;
    }

    console.log(`[seed-receita] ${CATALOGO_RECEITA.planos.length} planos, ${CATALOGO_RECEITA.pacotes.length} pacotes aplicados; ${recomendadosGravados} recomendação(ões) e ${materiaisGravados} material(is) vinculados. Valores aguardam conferência da Carol.`);
  };
  if (clientExistente) return executar(clientExistente);
  return transacao(executar);
}

const executadoDireto = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (executadoDireto) {
  if (!process.env.DATABASE_URL) {
    console.error('[seed-receita] DATABASE_URL não definida. Nada foi feito.');
    process.exit(1);
  }
  seedReceita()
    .then(() => fecharPool())
    .catch(async (err) => {
      console.error('[seed-receita] falhou:', err.message);
      await fecharPool();
      process.exit(1);
    });
}
