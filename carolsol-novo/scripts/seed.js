// Seed do catálogo CarolSol convertido do catálogo real (variantes -> grade +
// ajustes + opcionais). Idempotente por `codigo`: rodar de novo atualiza preços
// sem duplicar. Também cria o admin inicial (ADMIN_EMAIL/ADMIN_INITIAL_PASSWORD).
import { fileURLToPath } from 'node:url';
import { transacao, fecharPool } from '../server/db.js';
import { hashSenha } from '../server/auth.js';
import { seedLoja } from './seed-loja.js';
import { seedCursos } from './seed-cursos.js';
import { seedReceita } from './seed-receita.js';

const GRAMAS = [100, 150, 200, 250, 300, 350];
const COMP_CURTO = '60/65/70 cm';
const COMP_LONGO = '75/80 cm';

function grade(linhaCurta, linhaLonga) {
  const celulas = [];
  linhaCurta.forEach((preco, i) => celulas.push({ comprimento: COMP_CURTO, gramas: GRAMAS[i], preco }));
  linhaLonga.forEach((preco, i) => celulas.push({ comprimento: COMP_LONGO, gramas: GRAMAS[i], preco }));
  return celulas;
}

function ajustesComprimento(curtoMedio, medioLongo, longos, duracoes = [120, 120, 150]) {
  return [
    { rotulo: 'Curto a médio', preco: curtoMedio, duracao_min: duracoes[0] },
    { rotulo: 'Médio a longo', preco: medioLongo, duracao_min: duracoes[1] },
    { rotulo: 'Longos a partir de', preco: longos, duracao_min: duracoes[2] },
  ];
}

const AJUSTES_TUBOS = [
  { rotulo: 'Tinta da cliente', preco: 130, duracao_min: 120 },
  { rotulo: 'Tinta do salão — 1 tubo', preco: 190, duracao_min: 150 },
  { rotulo: 'Tinta do salão — 2 tubos', preco: 250, duracao_min: 180 },
  { rotulo: 'Tinta do salão — 3 tubos', preco: 310, duracao_min: 210 },
  { rotulo: 'Tinta do salão — 4 tubos', preco: 370, duracao_min: 240 },
];

export const CATALOGO = {
  categorias: [
    { codigo: 'mega-hair', nome: 'Mega Hair', descricao: 'Combos completos com material incluso', ordem: 1 },
    { codigo: 'aplicacao', nome: 'Aplicação — mão de obra', descricao: 'Você traz o cabelo, a Carol aplica', ordem: 2 },
    { codigo: 'manutencao', nome: 'Manutenção', descricao: 'Retirada, reaplicação e preenchimento', ordem: 3 },
    { codigo: 'tratamentos', nome: 'Tratamentos e Alinhamento', descricao: 'Reconstrução, brilho e alinhamento dos fios', ordem: 4 },
    { codigo: 'coloracao-corte', nome: 'Coloração e Corte', descricao: 'Cor e corte personalizados', ordem: 5 },
    { codigo: 'avaliacao', nome: 'Avaliação', descricao: 'Avaliação rápida antes do alongamento', ordem: 6 },
  ],
  opcionais: [
    { codigo: 'retirada-mega', nome: 'Retirada do mega atual', descricao: 'Retiramos seu mega hair atual com cuidado antes da nova aplicação.', preco: 80, duracao_min: 40, ordem: 1 },
    {
      codigo: 'coloracao-opcional', nome: 'Coloração', descricao: 'Coloração completa no mesmo atendimento.', preco: 130, duracao_min: 60, ordem: 2,
      ajustes: AJUSTES_TUBOS.map((a) => ({ rotulo: a.rotulo, preco: a.preco, duracao_min: 60 })),
    },
    { codigo: 'lavagem-escova', nome: 'Lavagem e escova', descricao: 'Lavagem completa com escova e finalização.', preco: 50, duracao_min: 60, ordem: 3 },
    { codigo: 'tratamento-opcional', nome: 'Tratamento', descricao: 'Tratamento de reconstrução e brilho.', preco: 90, duracao_min: 40, ordem: 4 },
  ],
  servicos: [
    // ------------------------------------------------------------ combos
    {
      codigo: 'combo-fita', categoria: 'mega-hair', nome: 'Fita Adesiva com material',
      descricao: 'Mega hair de fita adesiva com cabelo incluso. Preço por comprimento e quantidade.',
      duracao_min: 180, sinal_tipo: 'nenhum', sinal_valor: 0, precisa_avaliacao: true,
      retorno_dias: 40, garantia_dias: 30, ordem: 1,
      grade: grade([440, 525, 660, 800, 930, 1085], [510, 630, 800, 975, 1140, 1330]),
      opcionais: ['retirada-mega', 'coloracao-opcional', 'lavagem-escova', 'tratamento-opcional'],
    },
    {
      codigo: 'combo-ponto', categoria: 'mega-hair', nome: 'Ponto Americano Invisível com material',
      descricao: 'Mega hair de ponto americano com cabelo incluso. Preço por comprimento e quantidade.',
      duracao_min: 240, sinal_tipo: 'fixo', sinal_valor: 50, precisa_avaliacao: true,
      retorno_dias: 50, garantia_dias: 30, ordem: 2,
      grade: grade([390, 410, 500, 600, 660, 770], [430, 510, 640, 775, 870, 1015]),
      opcionais: ['retirada-mega', 'coloracao-opcional', 'lavagem-escova', 'tratamento-opcional'],
    },
    {
      codigo: 'combo-entrelace', categoria: 'mega-hair', nome: 'Entrelace com material',
      descricao: 'Mega hair entrelace com cabelo incluso. Preço por comprimento e quantidade.',
      duracao_min: 360, sinal_tipo: 'fixo', sinal_valor: 50, precisa_avaliacao: true,
      retorno_dias: 60, garantia_dias: 30, ordem: 3,
      grade: grade([690, 755, 820, 885, 950, 1080], [900, 1000, 1100, 1200, 1300, 1400]),
      opcionais: ['retirada-mega', 'coloracao-opcional', 'lavagem-escova', 'tratamento-opcional'],
    },
    {
      codigo: 'combo-micro', categoria: 'mega-hair', nome: 'Microcápsula de Queratina com material',
      descricao: 'Mega hair de microcápsula de queratina com cabelo incluso. Preço por comprimento e quantidade.',
      duracao_min: 600, sinal_tipo: 'percentual', sinal_valor: 50, precisa_avaliacao: true,
      retorno_dias: 60, garantia_dias: 30, ordem: 4,
      grade: grade([690, 930, 1240, 1550, 1860, 2170], [760, 1035, 1380, 1725, 2070, 2415]),
      opcionais: ['retirada-mega', 'coloracao-opcional', 'lavagem-escova', 'tratamento-opcional'],
    },
    // ---------------------------------------------------- aplicação (mão de obra)
    {
      codigo: 'aplicacao-fita', categoria: 'aplicacao', nome: 'Aplicação Fita Adesiva',
      descricao: 'Aplicação de fita adesiva com o cabelo da cliente.',
      duracao_min: 180, sinal_tipo: 'nenhum', sinal_valor: 0, precisa_avaliacao: false,
      retorno_dias: 40, garantia_dias: 30, ordem: 1,
      ajustes: [
        { rotulo: '1 faixa', preco: 80, duracao_min: 180 },
        { rotulo: '2 faixas', preco: 140, duracao_min: 180 },
        { rotulo: 'Até 7 faixas', preco: 290, duracao_min: 180 },
        { rotulo: 'Até 10 faixas', preco: 360, duracao_min: 180 },
      ],
      opcionais: ['retirada-mega', 'coloracao-opcional', 'lavagem-escova', 'tratamento-opcional'],
    },
    {
      codigo: 'aplicacao-ponto', categoria: 'aplicacao', nome: 'Aplicação Ponto Americano',
      descricao: 'Aplicação de ponto americano invisível com o cabelo da cliente.',
      duracao_min: 240, sinal_tipo: 'nenhum', sinal_valor: 0, precisa_avaliacao: false,
      retorno_dias: 50, garantia_dias: 30, ordem: 2,
      ajustes: [
        { rotulo: '1 tela', preco: 60, duracao_min: 240 },
        { rotulo: '2 telas', preco: 120, duracao_min: 240 },
        { rotulo: 'Até 7 telas', preco: 260, duracao_min: 240 },
        { rotulo: 'Até 10 telas', preco: 320, duracao_min: 240 },
      ],
      opcionais: ['retirada-mega', 'coloracao-opcional', 'lavagem-escova', 'tratamento-opcional'],
    },
    {
      codigo: 'aplicacao-entrelace', categoria: 'aplicacao', nome: 'Aplicação Entrelace',
      descricao: 'Aplicação de entrelace com o cabelo da cliente.',
      duracao_min: 360, preco_base: 360, preco_tipo: 'fixo',
      sinal_tipo: 'nenhum', sinal_valor: 0, precisa_avaliacao: false,
      retorno_dias: 60, garantia_dias: 30, ordem: 3,
      opcionais: ['retirada-mega', 'coloracao-opcional', 'lavagem-escova', 'tratamento-opcional'],
    },
    {
      codigo: 'aplicacao-micro', categoria: 'aplicacao', nome: 'Aplicação Microcápsula',
      descricao: 'Aplicação de microcápsula de queratina com o cabelo da cliente, por quantidade.',
      duracao_min: 600, sinal_tipo: 'nenhum', sinal_valor: 0, precisa_avaliacao: false,
      retorno_dias: 60, garantia_dias: 30, ordem: 4,
      ajustes: [
        { rotulo: 'Até 100g', preco: 500, duracao_min: 600 },
        { rotulo: '150g', preco: 750, duracao_min: 600 },
        { rotulo: '200g', preco: 1000, duracao_min: 600 },
        { rotulo: '250g', preco: 1250, duracao_min: 600 },
        { rotulo: '300g', preco: 1500, duracao_min: 600 },
        { rotulo: '350g', preco: 1750, duracao_min: 600 },
      ],
      opcionais: ['retirada-mega', 'coloracao-opcional', 'lavagem-escova', 'tratamento-opcional'],
    },
    // ------------------------------------------------------------ manutenção
    {
      codigo: 'manutencao-fita', categoria: 'manutencao', nome: 'Manutenção Fita Adesiva',
      descricao: 'Remoção, reaplicação ou os dois, por faixas ou cabeça toda.',
      duracao_min: 180, sinal_tipo: 'nenhum', sinal_valor: 0, precisa_avaliacao: false,
      retorno_dias: 40, garantia_dias: 30, ordem: 1,
      ajustes: [
        { rotulo: 'Remover 1 faixa', preco: 40, duracao_min: 180 },
        { rotulo: 'Remover 2 faixas', preco: 50, duracao_min: 180 },
        { rotulo: 'Aplicar 1 faixa', preco: 90, duracao_min: 180 },
        { rotulo: 'Aplicar 2 faixas', preco: 160, duracao_min: 180 },
        { rotulo: 'Remover + aplicar 1 faixa', preco: 180, duracao_min: 360 },
        { rotulo: 'Remover + aplicar 2 faixas', preco: 230, duracao_min: 360 },
        { rotulo: 'Cabeça toda — remoção', preco: 90, duracao_min: 180 },
        { rotulo: 'Cabeça toda — aplicação', preco: 290, duracao_min: 180 },
        { rotulo: 'Cabeça toda — remoção + aplicação', preco: 360, duracao_min: 360 },
      ],
      opcionais: ['coloracao-opcional', 'lavagem-escova', 'tratamento-opcional'],
    },
    {
      codigo: 'manutencao-ponto', categoria: 'manutencao', nome: 'Manutenção Ponto Americano',
      descricao: 'Remoção, reaplicação ou os dois, por telas ou cabeça toda.',
      duracao_min: 240, sinal_tipo: 'nenhum', sinal_valor: 0, precisa_avaliacao: false,
      retorno_dias: 50, garantia_dias: 30, ordem: 2,
      ajustes: [
        { rotulo: 'Remover 1 tela', preco: 35, duracao_min: 240 },
        { rotulo: 'Remover 2 telas', preco: 50, duracao_min: 240 },
        { rotulo: 'Aplicar 1 tela', preco: 70, duracao_min: 240 },
        { rotulo: 'Aplicar 2 telas', preco: 130, duracao_min: 240 },
        { rotulo: 'Remover + aplicar 1 tela', preco: 150, duracao_min: 480 },
        { rotulo: 'Remover + aplicar 2 telas', preco: 200, duracao_min: 480 },
        { rotulo: 'Cabeça toda — remoção', preco: 70, duracao_min: 240 },
        { rotulo: 'Cabeça toda — aplicação', preco: 260, duracao_min: 240 },
        { rotulo: 'Cabeça toda — remoção + aplicação', preco: 330, duracao_min: 480 },
      ],
      opcionais: ['coloracao-opcional', 'lavagem-escova', 'tratamento-opcional'],
    },
    {
      codigo: 'manutencao-entrelace', categoria: 'manutencao', nome: 'Manutenção Entrelace',
      descricao: 'Manutenção completa do entrelace.',
      duracao_min: 720, preco_base: 430, preco_tipo: 'fixo',
      sinal_tipo: 'nenhum', sinal_valor: 0, precisa_avaliacao: false,
      retorno_dias: 60, garantia_dias: 30, ordem: 3,
      opcionais: ['coloracao-opcional', 'lavagem-escova', 'tratamento-opcional'],
    },
    {
      codigo: 'manutencao-micro', categoria: 'manutencao', nome: 'Manutenção Microcápsula',
      descricao: 'Preenchimento ou cabeça toda: remoção, aplicação ou os dois.',
      duracao_min: 600, sinal_tipo: 'nenhum', sinal_valor: 0, precisa_avaliacao: false,
      retorno_dias: 60, garantia_dias: 30, ordem: 4,
      ajustes: [
        { rotulo: 'Preenchimento — remoção', preco: 90, duracao_min: 600 },
        { rotulo: 'Preenchimento — aplicação', preco: 500, duracao_min: 600 },
        { rotulo: 'Preenchimento — remoção + aplicação', preco: 590, duracao_min: 720 },
        { rotulo: 'Cabeça toda — remoção 150g', preco: 150, duracao_min: 600 },
        { rotulo: 'Cabeça toda — remoção 200g', preco: 180, duracao_min: 600 },
        { rotulo: 'Cabeça toda — remoção 250g', preco: 250, duracao_min: 600 },
        { rotulo: 'Cabeça toda — remoção 300g', preco: 280, duracao_min: 600 },
        { rotulo: 'Cabeça toda — remoção 350g', preco: 320, duracao_min: 600 },
        { rotulo: 'Cabeça toda — aplicação 150g', preco: 750, duracao_min: 600 },
        { rotulo: 'Cabeça toda — aplicação 200g', preco: 1000, duracao_min: 600 },
        { rotulo: 'Cabeça toda — aplicação 250g', preco: 1250, duracao_min: 600 },
        { rotulo: 'Cabeça toda — aplicação 300g', preco: 1500, duracao_min: 600 },
        { rotulo: 'Cabeça toda — aplicação 350g', preco: 1750, duracao_min: 600 },
        { rotulo: 'Cabeça toda — remoção + aplicação 150g', preco: 900, duracao_min: 720 },
        { rotulo: 'Cabeça toda — remoção + aplicação 200g', preco: 1180, duracao_min: 720 },
        { rotulo: 'Cabeça toda — remoção + aplicação 250g', preco: 1500, duracao_min: 720 },
        { rotulo: 'Cabeça toda — remoção + aplicação 300g', preco: 1780, duracao_min: 720 },
        { rotulo: 'Cabeça toda — remoção + aplicação 350g', preco: 2070, duracao_min: 720 },
      ],
      opcionais: ['coloracao-opcional', 'lavagem-escova', 'tratamento-opcional'],
    },
    // ------------------------------------------------------------ tratamentos
    {
      codigo: 'acidificacao', categoria: 'tratamentos', nome: 'Acidificação',
      descricao: 'Equilibra o pH, fecha as cutículas e devolve brilho e maciez.',
      duracao_min: 120, sinal_tipo: 'percentual', sinal_valor: 30, precisa_avaliacao: false,
      retorno_dias: 45, garantia_dias: 30, ordem: 1,
      ajustes: ajustesComprimento(150, 180, 250, [120, 120, 150]),
      opcionais: ['lavagem-escova'],
    },
    {
      codigo: 'blindagem', categoria: 'tratamentos', nome: 'Blindagem',
      descricao: 'Proteção e reconstrução profunda para fios fragilizados.',
      duracao_min: 120, sinal_tipo: 'percentual', sinal_valor: 30, precisa_avaliacao: false,
      retorno_dias: 45, garantia_dias: 30, ordem: 2,
      ajustes: ajustesComprimento(160, 190, 260),
      opcionais: ['lavagem-escova'],
    },
    {
      codigo: 'botox-organic', categoria: 'tratamentos', nome: 'Botox Organic',
      descricao: 'Alinhamento e redução de frizz com ativos orgânicos.',
      duracao_min: 120, sinal_tipo: 'percentual', sinal_valor: 30, precisa_avaliacao: false,
      retorno_dias: 45, garantia_dias: 30, ordem: 3,
      ajustes: ajustesComprimento(150, 180, 250),
      opcionais: ['lavagem-escova'],
    },
    {
      codigo: 'selante-blond', categoria: 'tratamentos', nome: 'Selante Blond',
      descricao: 'Selagem e alinhamento pensados para cabelos loiros.',
      duracao_min: 180, sinal_tipo: 'percentual', sinal_valor: 30, precisa_avaliacao: true,
      retorno_dias: 45, garantia_dias: 30, ordem: 4,
      ajustes: ajustesComprimento(190, 230, 270, [180, 180, 210]),
      opcionais: ['lavagem-escova'],
    },
    {
      codigo: 'espelhamento-3d', categoria: 'tratamentos', nome: 'Espelhamento 3D',
      descricao: 'Brilho espelhado e alinhamento dos fios.',
      duracao_min: 120, sinal_tipo: 'percentual', sinal_valor: 30, precisa_avaliacao: false,
      retorno_dias: 45, garantia_dias: 30, ordem: 5,
      ajustes: ajustesComprimento(160, 200, 240),
      opcionais: ['lavagem-escova'],
    },
    // ------------------------------------------------------- coloração e corte
    {
      codigo: 'coloracao', categoria: 'coloracao-corte', nome: 'Coloração',
      descricao: 'Coloração completa: com a sua tinta ou a do salão, por quantidade de tubos.',
      duracao_min: 120, sinal_tipo: 'percentual', sinal_valor: 30, precisa_avaliacao: false,
      retorno_dias: 45, garantia_dias: 30, ordem: 1,
      ajustes: AJUSTES_TUBOS,
      opcionais: ['lavagem-escova', 'tratamento-opcional'],
    },
    {
      codigo: 'corte', categoria: 'coloracao-corte', nome: 'Corte de Cabelo',
      descricao: 'Corte personalizado que inclui lavagem e finalização.',
      duracao_min: 90, preco_base: 180, preco_tipo: 'fixo',
      sinal_tipo: 'percentual', sinal_valor: 30, precisa_avaliacao: false,
      retorno_dias: 45, garantia_dias: 30, ordem: 2,
      opcionais: ['tratamento-opcional'],
    },
    // ---------------------------------------------------------------- avaliação
    {
      codigo: 'avaliacao-alongamento', categoria: 'avaliacao', nome: 'Avaliação para alongamento',
      descricao: 'Avaliação rápida de 15 min para definir técnica, comprimento e quantidade. O valor é abatido do serviço.',
      duracao_min: 15, preco_base: 40, preco_tipo: 'fixo',
      sinal_tipo: 'fixo', sinal_valor: 40, precisa_avaliacao: false,
      retorno_dias: null, garantia_dias: 30, ordem: 1,
      opcionais: [],
    },
  ],
};

function precoBaseDe(servico) {
  if (servico.preco_base != null) return servico.preco_base;
  const precos = [
    ...(servico.grade ?? []).map((g) => g.preco),
    ...(servico.ajustes ?? []).map((a) => a.preco),
  ];
  return precos.length ? Math.min(...precos) : null;
}

export async function seed() {
  return transacao(async (client) => {
    const categoriaIds = new Map();
    for (const c of CATALOGO.categorias) {
      const r = await client.query(
        `insert into categorias (codigo, nome, descricao, ordem, foto_url) values ($1,$2,$3,$4,$5)
         on conflict (codigo) do update set nome = excluded.nome, descricao = excluded.descricao,
           ordem = excluded.ordem, ativo = true, atualizado_em = now(),
           foto_url = coalesce(nullif(categorias.foto_url, ''), excluded.foto_url)
         returning id`, [c.codigo, c.nome, c.descricao, c.ordem, `/assets/fotos/categoria-${c.codigo}.svg`]);
      categoriaIds.set(c.codigo, r.rows[0].id);
    }

    const opcionalIds = new Map();
    for (const o of CATALOGO.opcionais) {
      const r = await client.query(
        `insert into opcionais (codigo, nome, descricao, preco, duracao_min, ordem) values ($1,$2,$3,$4,$5,$6)
         on conflict (codigo) do update set nome = excluded.nome, descricao = excluded.descricao,
           preco = excluded.preco, duracao_min = excluded.duracao_min, ordem = excluded.ordem,
           ativo = true, atualizado_em = now()
         returning id`, [o.codigo, o.nome, o.descricao, o.preco, o.duracao_min, o.ordem]);
      const opcionalId = r.rows[0].id;
      opcionalIds.set(o.codigo, opcionalId);
      await client.query('delete from opcional_ajustes where opcional_id = $1', [opcionalId]);
      let ordem = 0;
      for (const a of o.ajustes ?? []) {
        await client.query(
          'insert into opcional_ajustes (opcional_id, rotulo, preco, duracao_min, ordem) values ($1,$2,$3,$4,$5)',
          [opcionalId, a.rotulo, a.preco, a.duracao_min, ordem++]);
      }
    }

    for (const s of CATALOGO.servicos) {
      const precoBase = precoBaseDe(s);
      const precoTipo = s.preco_tipo ?? (s.grade || s.ajustes ? 'a_partir_de' : 'fixo');
      const r = await client.query(
        `insert into servicos (codigo, categoria_id, nome, descricao, preco_base, preco_tipo, duracao_min,
           sinal_tipo, sinal_valor, precisa_avaliacao, retorno_dias, garantia_dias, ordem, foto_url)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         on conflict (codigo) do update set categoria_id = excluded.categoria_id, nome = excluded.nome,
           descricao = excluded.descricao, preco_base = excluded.preco_base, preco_tipo = excluded.preco_tipo,
           duracao_min = excluded.duracao_min, sinal_tipo = excluded.sinal_tipo, sinal_valor = excluded.sinal_valor,
           precisa_avaliacao = excluded.precisa_avaliacao, retorno_dias = excluded.retorno_dias,
           garantia_dias = excluded.garantia_dias, ordem = excluded.ordem, ativo = true, atualizado_em = now(),
           foto_url = coalesce(nullif(servicos.foto_url, ''), excluded.foto_url)
         returning id`,
        [s.codigo, categoriaIds.get(s.categoria), s.nome, s.descricao, precoBase, precoTipo, s.duracao_min,
         s.sinal_tipo, s.sinal_valor, s.precisa_avaliacao, s.retorno_dias, s.garantia_dias, s.ordem,
         `/assets/fotos/servico-${s.codigo}.svg`]);
      const servicoId = r.rows[0].id;

      await client.query('delete from grade_precos where servico_id = $1', [servicoId]);
      for (const g of s.grade ?? []) {
        await client.query(
          'insert into grade_precos (servico_id, comprimento, gramas, preco) values ($1,$2,$3,$4)',
          [servicoId, g.comprimento, g.gramas, g.preco]);
      }
      await client.query('delete from ajustes where servico_id = $1', [servicoId]);
      let ordem = 0;
      for (const a of s.ajustes ?? []) {
        await client.query(
          'insert into ajustes (servico_id, rotulo, preco, duracao_min, ordem) values ($1,$2,$3,$4,$5)',
          [servicoId, a.rotulo, a.preco, a.duracao_min, ordem++]);
      }
      await client.query('delete from servico_opcionais where servico_id = $1', [servicoId]);
      ordem = 0;
      for (const codigoOpcional of s.opcionais ?? []) {
        await client.query(
          'insert into servico_opcionais (servico_id, opcional_id, ordem) values ($1,$2,$3)',
          [servicoId, opcionalIds.get(codigoOpcional), ordem++]);
      }
    }

    // Admin inicial (só cria se ainda não existir; nunca sobrescreve a senha).
    const email = process.env.ADMIN_EMAIL;
    const senhaInicial = process.env.ADMIN_INITIAL_PASSWORD;
    let adminCriado = false;
    if (email && senhaInicial) {
      const existe = await client.query('select id from admin_usuarios where email = $1', [email.trim().toLowerCase()]);
      if (!existe.rows[0]) {
        await client.query(
          'insert into admin_usuarios (email, senha_hash, trocar_senha) values ($1,$2,true)',
          [email.trim().toLowerCase(), await hashSenha(senhaInicial)]);
        adminCriado = true;
      }
    }

    console.log(`[seed] catálogo aplicado: ${CATALOGO.categorias.length} categorias, ${CATALOGO.servicos.length} serviços, ${CATALOGO.opcionais.length} opcionais. Admin inicial: ${adminCriado ? 'criado' : 'já existia ou envs ausentes'}.`);
    await seedLoja(client);
    await seedCursos(client);
    await seedReceita(client);
    return { adminCriado };
  });
}

const executadoDireto = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (executadoDireto) {
  if (!process.env.DATABASE_URL) {
    console.error('[seed] DATABASE_URL não definida. Nada foi feito.');
    process.exit(1);
  }
  seed()
    .then(() => fecharPool())
    .catch(async (err) => {
      console.error('[seed] falhou:', err.message);
      await fecharPool();
      process.exit(1);
    });
}
