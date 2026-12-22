// Seed da Loja Sol Hair Closet (Etapa 2). Idempotente por slug/código.
//
// Fontes (leitura apenas do projeto antigo):
// - Produto real visível na loja atual: Fibra Russa Loiro Platinado 2,
//   R$ 285,44 (Pix R$ 271,17 = −5%). Variantes 60/65/70cm × 100/150/200g com
//   preços PROPORCIONAIS calculados a partir de 60cm/100g = R$ 285,44
//   (gramas proporcionais; 65cm +5%, 70cm +10%) — CONFERIR COM A CAROL:
//   preços de variantes, estoques e fotos precisam da conferência dela
//   antes do corte de domínio.
// - Seed antigo (universo/database/006_store_ecommerce.sql): fibra-russa-lisa
//   R$ 219,90, crochet-cacheado R$ 39,90, rabo-cavalo-liso R$ 149,90,
//   lace-morena-iluminada R$ 549,90 — migrados como ATIVOS com estoque.
// - Cuidados (óleo + shampoo) para o combo com agendamento da Etapa 4,
//   com preço de atacado para profissionais.
// - 1 importado de exemplo (sob encomenda) + 1 importação aguardando revisão,
//   para a Carol ver o fluxo AliExpress funcionando.
// Fotos: placeholders da marca em /assets/loja/*.svg (declarados) — as fotos
// reais dos produtos entram com a conferência da Carol no painel.
import { fileURLToPath } from 'node:url';
import { transacao, fecharPool } from '../server/db.js';
import { calcularPrecoImportado } from '../server/loja-precos.js';

const FOTO = {
  fibra: '/assets/fotos/produto-fibra-lisa-natural.svg',
  loiro: '/assets/fotos/produto-fibra-loiro-platinado.svg',
  crochet: '/assets/fotos/produto-crochet-cacheado.svg',
  rabo: '/assets/fotos/produto-rabo-cavalo.svg',
  lace: '/assets/fotos/produto-lace-front.svg',
  oleo: '/assets/fotos/produto-oleo-reparador.svg',
  shampoo: '/assets/fotos/produto-shampoo.svg',
  importado: '/assets/fotos/produto-fibra-ondulada.svg',
  catFibra: '/assets/fotos/lojacat-fibra-russa.svg',
  catApliques: '/assets/fotos/lojacat-apliques.svg',
  catPerucas: '/assets/fotos/lojacat-perucas.svg',
  catCuidados: '/assets/fotos/lojacat-cuidados.svg',
};

function variantesPlatinado() {
  const base = 285.44; // 60cm / 100g (produto real visível hoje)
  const fatores = { '60cm': 1, '65cm': 1.05, '70cm': 1.1 };
  const variantes = [];
  for (const [comprimento, fator] of Object.entries(fatores)) {
    for (const gramas of [100, 150, 200]) {
      const preco = Math.round(base * (gramas / 100) * fator * 100) / 100;
      variantes.push({ nome: `${comprimento} · ${gramas}g`, preco, estoque: 10 });
    }
  }
  return variantes;
}

export const CATALOGO_LOJA = {
  categorias: [
    { slug: 'fibra-russa', nome: 'Fibra Russa', descricao: 'Fibras premium com brilho e maciez de cabelo natural', foto_url: FOTO.catFibra, ordem: 1 },
    { slug: 'apliques', nome: 'Apliques', descricao: 'Rabo de cavalo, crochet e apliques práticos', foto_url: FOTO.catApliques, ordem: 2 },
    { slug: 'perucas', nome: 'Perucas', descricao: 'Laces e perucas com acabamento invisível', foto_url: FOTO.catPerucas, ordem: 3 },
    { slug: 'cuidados', nome: 'Cuidados', descricao: 'Óleo, shampoo e manutenção para o seu mega hair durar mais', foto_url: FOTO.catCuidados, ordem: 4 },
  ],
  produtos: [
    {
      slug: 'fibra-russa-loiro-platinado-2', categoria: 'fibra-russa',
      nome: 'Fibra Russa Loiro Platinado 2',
      descricao: 'Fibra russa premium no tom loiro platinado 2, com brilho espelhado e toque macio. Ideal para mega hair com acabamento natural e luminoso. Escolha comprimento e quantidade nas opções.',
      preco: 285.44, fotos: [FOTO.loiro], origem: 'fisico', status: 'ativo', destaque: true,
      prazo: [2, 5], estoque: 0, variantes: variantesPlatinado(),
    },
    {
      slug: 'fibra-russa-lisa', categoria: 'fibra-russa',
      nome: 'Fibra Russa Lisa Natural',
      descricao: 'Fibra natural de altíssima qualidade com brilho e maciez premium.',
      preco: 219.90, fotos: [FOTO.fibra], origem: 'fisico', status: 'ativo', destaque: true,
      prazo: [2, 5], estoque: 0,
      variantes: [
        { nome: 'Preto · 60cm · 150g', preco: 219.90, estoque: 45 },
        { nome: 'Castanho · 60cm · 150g', preco: 219.90, estoque: 30 },
        { nome: 'Preto · 70cm · 200g', preco: 322.52, estoque: 20 },
      ],
    },
    {
      slug: 'crochet-cacheado', categoria: 'apliques',
      nome: 'Crochet Cacheado',
      descricao: 'Cachos volumosos e definidos para um visual moderno e autêntico.',
      preco: 39.90, fotos: [FOTO.crochet], origem: 'fisico', status: 'ativo', destaque: false,
      prazo: [2, 5], estoque: 80,
      variantes: [
        { nome: 'Preto · 40cm · 300g', preco: 39.90, estoque: 80 },
        { nome: 'Castanho · 40cm · 300g', preco: 39.90, estoque: 40 },
      ],
    },
    {
      slug: 'rabo-cavalo-liso', categoria: 'apliques',
      nome: 'Rabo de Cavalo Liso',
      descricao: 'Aplique prático de rabo de cavalo com fixação fácil e visual impecável.',
      preco: 149.90, fotos: [FOTO.rabo], origem: 'fisico', status: 'ativo', destaque: false,
      prazo: [2, 5], estoque: 30,
      variantes: [
        { nome: 'Preto · 80cm · 120g', preco: 149.90, estoque: 30 },
        { nome: 'Castanho · 80cm · 120g', preco: 149.90, estoque: 25 },
      ],
    },
    {
      slug: 'lace-morena-iluminada', categoria: 'perucas',
      nome: 'Lace Front Morena Iluminada',
      descricao: 'Lace front realista com acabamento invisível e tom morena iluminada.',
      preco: 549.90, fotos: [FOTO.lace], origem: 'fisico', status: 'ativo', destaque: true,
      prazo: [2, 5], estoque: 15,
      variantes: [
        { nome: '70cm · Fibra Premium · 180%', preco: 549.90, estoque: 15 },
      ],
    },
    {
      slug: 'oleo-reparador-capilar', categoria: 'cuidados',
      nome: 'Óleo Reparador Capilar 60ml',
      descricao: 'Óleo finalizador que sela as pontas, devolve brilho e protege o mega hair do ressecamento. O cuidado diário que a Carol recomenda depois da aplicação.',
      preco: 49.90, fotos: [FOTO.oleo], origem: 'fisico', status: 'ativo', destaque: false,
      prazo: [2, 5], estoque: 40, atacado_preco: 39.90, atacado_qtd_min: 6, variantes: [],
    },
    {
      slug: 'shampoo-sem-sal-mega-hair', categoria: 'cuidados',
      nome: 'Shampoo Sem Sal para Mega Hair 300ml',
      descricao: 'Shampoo sem sal de limpeza suave, feito para mega hair: limpa sem ressecar e ajuda a manter a aplicação bonita por mais tempo.',
      preco: 59.90, fotos: [FOTO.shampoo], origem: 'fisico', status: 'ativo', destaque: false,
      prazo: [2, 5], estoque: 40, atacado_preco: 47.90, atacado_qtd_min: 6, variantes: [],
    },
    {
      slug: 'fibra-russa-ondulada-importada', categoria: 'fibra-russa',
      nome: 'Fibra Russa Ondulada Importada',
      descricao: 'Fibra russa ondulada selecionada pela Carol Sol, sob encomenda internacional. O prazo de entrega é maior que o dos produtos em estoque — confira o prazo exibido antes de fechar o pedido.',
      // Preço calculado pela fórmula de importação (custo 89 + frete 18,
      // imposto 20%, taxa 5%, margem 40%) — ver importação de exemplo abaixo.
      preco: calcularPrecoImportado({ custo: 89, frete: 18, impostoPct: 20, taxaPct: 5, margemPct: 40 }).preco_final,
      fotos: [FOTO.importado], origem: 'aliexpress', status: 'ativo', destaque: false,
      prazo: [15, 25], estoque: 0,
      fornecedor_link: 'https://pt.aliexpress.com/item/1005000000000000.html',
      variantes: [
        { nome: 'Castanho · 65cm · 150g', preco: null, estoque: 0 },
        { nome: 'Preto · 65cm · 150g', preco: null, estoque: 0 },
      ],
    },
  ],
  cupons: [
    { codigo: 'BEMVINDA10', tipo: 'percentual', valor: 10, minimo: 100, usos_max: null },
  ],
};

export async function seedLoja(clientExistente = null) {
  const executar = async (client) => {
    const categoriaIds = new Map();
    for (const c of CATALOGO_LOJA.categorias) {
      const r = await client.query(
        `insert into loja_categorias (slug, nome, descricao, foto_url, ordem) values ($1,$2,$3,$4,$5)
         on conflict (slug) do update set nome = excluded.nome, descricao = excluded.descricao,
           foto_url = case when loja_categorias.foto_url is null or loja_categorias.foto_url = ''
             or loja_categorias.foto_url like '/assets/loja/%' then excluded.foto_url
             else loja_categorias.foto_url end,
           ordem = excluded.ordem, ativo = true, atualizado_em = now()
         returning id`, [c.slug, c.nome, c.descricao, c.foto_url, c.ordem]);
      categoriaIds.set(c.slug, r.rows[0].id);
    }

    for (const p of CATALOGO_LOJA.produtos) {
      const r = await client.query(
        `insert into loja_produtos (slug, categoria_id, nome, descricao, preco, fotos, origem, status, destaque,
           prazo_entrega_dias_min, prazo_entrega_dias_max, estoque, atacado_preco, atacado_qtd_min, fornecedor_link, ordem)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
         on conflict (slug) do update set categoria_id = excluded.categoria_id, nome = excluded.nome,
           descricao = excluded.descricao, preco = excluded.preco,
           fotos = case when loja_produtos.fotos = '[]'::jsonb
             or loja_produtos.fotos::text like '%/assets/loja/%' then excluded.fotos
             else loja_produtos.fotos end,
           origem = excluded.origem, status = excluded.status, destaque = excluded.destaque,
           prazo_entrega_dias_min = excluded.prazo_entrega_dias_min,
           prazo_entrega_dias_max = excluded.prazo_entrega_dias_max,
           atacado_preco = excluded.atacado_preco, atacado_qtd_min = excluded.atacado_qtd_min,
           fornecedor_link = excluded.fornecedor_link, atualizado_em = now()
         returning id, (xmax = 0) as inserido`,
        [p.slug, categoriaIds.get(p.categoria), p.nome, p.descricao, p.preco, JSON.stringify(p.fotos),
         p.origem, p.status, p.destaque, p.prazo[0], p.prazo[1], p.estoque,
         p.atacado_preco ?? null, p.atacado_qtd_min ?? null, p.fornecedor_link ?? null, 0]);
      const produtoId = r.rows[0].id;
      const inserido = r.rows[0].inserido === true;
      if (inserido && p.estoque > 0 && p.origem === 'fisico') {
        await client.query(
          `insert into loja_estoque_movimentos (produto_id, tipo, quantidade, estoque_antes, estoque_depois, motivo)
           values ($1,'entrada',$2,0,$2,'Estoque inicial do seed da loja')`, [produtoId, p.estoque]);
      }
      // Variantes: recria o conjunto do seed (estoque do seed só na criação,
      // para não apagar vendas já feitas ao rodar o seed de novo).
      const existentes = (await client.query(
        'select id, nome from loja_variantes where produto_id = $1', [produtoId])).rows;
      const porNome = new Map(existentes.map((v) => [v.nome, v.id]));
      let ordem = 0;
      for (const v of p.variantes ?? []) {
        if (porNome.has(v.nome)) {
          await client.query(
            'update loja_variantes set preco = $1, ordem = $2, ativo = true, atualizado_em = now() where id = $3',
            [v.preco, ordem++, porNome.get(v.nome)]);
        } else {
          const nova = (await client.query(
            `insert into loja_variantes (produto_id, nome, preco, estoque, ordem) values ($1,$2,$3,$4,$5) returning id`,
            [produtoId, v.nome, v.preco, v.estoque ?? 0, ordem++])).rows[0];
          if ((v.estoque ?? 0) > 0 && p.origem === 'fisico') {
            await client.query(
              `insert into loja_estoque_movimentos (produto_id, variante_id, tipo, quantidade, estoque_antes, estoque_depois, motivo)
               values ($1,$2,'entrada',$3,0,$3,'Estoque inicial do seed da loja')`,
              [produtoId, nova.id, v.estoque]);
          }
        }
      }
    }

    for (const cupom of CATALOGO_LOJA.cupons) {
      await client.query(
        `insert into loja_cupons (codigo, tipo, valor, minimo, usos_max) values ($1,$2,$3,$4,$5)
         on conflict (codigo) do update set tipo = excluded.tipo, valor = excluded.valor,
           minimo = excluded.minimo, ativo = true, atualizado_em = now()`,
        [cupom.codigo, cupom.tipo, cupom.valor, cupom.minimo, cupom.usos_max]);
    }

    // Importação de exemplo aguardando revisão (a Carol vê a fila funcionando).
    const calculo = calcularPrecoImportado({ custo: 89, frete: 18, impostoPct: 20, taxaPct: 5, margemPct: 40 });
    await client.query(
      `insert into loja_importacoes (link, titulo_original, titulo_pt, descricao_pt, fotos, custo, frete,
         imposto_pct, taxa_pagamento_pct, margem_pct, preco_final, componentes, prazo_dias_min, prazo_dias_max,
         categoria_id, metadados)
       select $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16
       where not exists (select 1 from loja_importacoes where link = $1)`,
      ['https://pt.aliexpress.com/item/1005000000000000.html',
       'Russian Fiber Wavy Hair 65cm 150g (exemplo)',
       'Fibra Russa Ondulada Importada',
       'Exemplo de importação para revisão: confira título, custo, frete e margem antes de publicar.',
       JSON.stringify([FOTO.importado]), 89, 18, 20, 5, 40, calculo.preco_final,
       JSON.stringify(calculo), 15, 25, categoriaIds.get('fibra-russa'),
       JSON.stringify({ extracao: 'manual', motivo: 'exemplo_do_seed' })]);

    console.log(`[seed-loja] ${CATALOGO_LOJA.categorias.length} categorias, ${CATALOGO_LOJA.produtos.length} produtos, ${CATALOGO_LOJA.cupons.length} cupom(ns) aplicados. Catálogo aguarda conferência da Carol (variantes/estoques/fotos).`);
  };
  if (clientExistente) return executar(clientExistente);
  return transacao(executar);
}

const executadoDireto = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (executadoDireto) {
  if (!process.env.DATABASE_URL) {
    console.error('[seed-loja] DATABASE_URL não definida. Nada foi feito.');
    process.exit(1);
  }
  seedLoja()
    .then(() => fecharPool())
    .catch(async (err) => {
      console.error('[seed-loja] falhou:', err.message);
      await fecharPool();
      process.exit(1);
    });
}
