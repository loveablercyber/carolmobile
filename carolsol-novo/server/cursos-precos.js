// Motor puro da Invisible Academy (Etapa 3): preço da matrícula, progresso,
// certificado e vídeo incorporado. Sem banco — testável isoladamente.
// O servidor é a fonte da verdade: a aluna nunca define preço.
import { arredondarDinheiro, ErroApi } from './util.js';
import { aplicarCupom } from './loja-precos.js';

export const ROTULOS_STATUS_MATRICULA = {
  aguardando_pagamento: 'Aguardando pagamento',
  ativa: 'Ativa',
  concluida: 'Concluída',
  cancelada: 'Cancelada',
};

// Preço vigente do curso: promocional (quando menor) manda sobre o cheio.
export function precoCursoVigente(curso) {
  if (!curso) throw new ErroApi('Curso inválido.');
  const cheio = arredondarDinheiro(Number(curso.preco) || 0);
  const promo = curso.preco_promocional == null ? null : arredondarDinheiro(Number(curso.preco_promocional));
  if (promo != null && promo >= 0 && promo < cheio) {
    return { preco: promo, preco_cheio: cheio, promocional: true };
  }
  return { preco: cheio, preco_cheio: cheio, promocional: false };
}

// Preço do kit: kit_preco do curso manda; senão o preço vigente do produto.
export function precoKitVigente({ curso, produto } = {}) {
  if (curso?.kit_preco != null) return arredondarDinheiro(Number(curso.kit_preco));
  if (!produto) return 0;
  const promo = produto.preco_promocional == null ? null : Number(produto.preco_promocional);
  const cheio = Number(produto.preco) || 0;
  return arredondarDinheiro(promo != null && promo >= 0 && promo < cheio ? promo : cheio);
}

// Cupom de curso: reaproveita loja_cupons com escopo. Curso aceita
// escopo 'curso' ou 'ambos'; cupom só de loja é recusado com mensagem clara.
// O desconto incide sobre o preço do curso (o kit é produto da loja e
// mantém o preço dele; a Carol pode criar cupom 'ambos' para campanhas).
export function validarCupomCurso({ cupom, precoCurso, agora = new Date() } = {}) {
  if (!cupom) return { desconto: 0, cupom: null };
  const escopo = cupom.escopo ?? 'loja';
  if (!['curso', 'ambos'].includes(escopo)) {
    throw new ErroApi('Este cupom vale só para a loja. Confira o código ou fale com a Carol.');
  }
  return aplicarCupom({ subtotal: precoCurso, cupom, agora });
}

// Total da matrícula = (curso − cupom) + kit. Componentes somam ao total.
export function calcularMatricula({ curso, produtoKit = null, comKit = false, cupom = null, agora = new Date() } = {}) {
  const vigente = precoCursoVigente(curso);
  const kit = comKit ? precoKitVigente({ curso, produto: produtoKit }) : 0;
  if (comKit && kit <= 0 && !produtoKit && curso?.kit_preco == null) {
    throw new ErroApi('Este curso não tem kit de materiais disponível.');
  }
  const { desconto } = validarCupomCurso({ cupom, precoCurso: vigente.preco, agora });
  const total = arredondarDinheiro(vigente.preco - desconto + kit);
  return {
    preco_curso: vigente.preco,
    preco_cheio: vigente.preco_cheio,
    promocional: vigente.promocional,
    preco_kit: arredondarDinheiro(kit),
    desconto_cupom: desconto,
    valor_total: total,
    componentes: [
      { rotulo: 'Curso', valor: vigente.preco },
      ...(desconto > 0 ? [{ rotulo: 'Cupom', valor: -desconto }] : []),
      ...(comKit ? [{ rotulo: 'Kit de materiais', valor: arredondarDinheiro(kit) }] : []),
      { rotulo: 'Total', valor: total },
    ],
  };
}

// ------------------------------------------------------------------ progresso
export function progressoPercentual({ totalAulas, aulasConcluidas } = {}) {
  const total = Number(totalAulas) || 0;
  const feitas = Math.min(Number(aulasConcluidas) || 0, total);
  if (total <= 0) return 0;
  return Math.round((feitas / total) * 100);
}

export function certificadoElegivel({ totalAulas, aulasConcluidas } = {}) {
  const total = Number(totalAulas) || 0;
  return total > 0 && (Number(aulasConcluidas) || 0) >= total;
}

// Próxima aula não concluída (continuar de onde parou), na ordem da grade.
// aulas: [{id, ordem_global}] já ordenadas; concluidas: Set/array de ids.
export function proximaAula(aulas = [], concluidas = []) {
  const feitas = new Set([...concluidas].map(String));
  return aulas.find((a) => !feitas.has(String(a.id))) ?? null;
}

// ---------------------------------------------------------------------- vídeo
// Converte a URL que a Carol cola no painel em fonte incorporável segura.
// YouTube/Vimeo viram embed oficial; arquivo .mp4/.webm vira <video>.
// Qualquer outra URL http(s) é tratada como vídeo direto apenas se
// terminar em extensão de vídeo conhecida; senão, sem vídeo (texto).
export function videoIncorporado(videoUrl) {
  const bruto = String(videoUrl ?? '').trim();
  if (!bruto) return null;
  let url;
  try { url = new URL(bruto); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol)) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, '');

  if (host === 'youtube.com' || host === 'm.youtube.com') {
    const id = url.searchParams.get('v')
      || (url.pathname.startsWith('/shorts/') ? url.pathname.split('/')[2] : null)
      || (url.pathname.startsWith('/embed/') ? url.pathname.split('/')[2] : null);
    if (id && /^[\w-]{6,20}$/.test(id)) {
      return { tipo: 'iframe', src: `https://www.youtube-nocookie.com/embed/${id}`, provedor: 'youtube' };
    }
    return null;
  }
  if (host === 'youtu.be') {
    const id = url.pathname.split('/')[1];
    if (id && /^[\w-]{6,20}$/.test(id)) {
      return { tipo: 'iframe', src: `https://www.youtube-nocookie.com/embed/${id}`, provedor: 'youtube' };
    }
    return null;
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = url.pathname.split('/').filter(Boolean).pop();
    if (id && /^\d+$/.test(id)) {
      return { tipo: 'iframe', src: `https://player.vimeo.com/video/${id}`, provedor: 'vimeo' };
    }
    return null;
  }
  if (/\.(mp4|webm|ogg)(\?|$)/i.test(url.pathname + url.search)) {
    return { tipo: 'video', src: bruto, provedor: 'direto' };
  }
  return null;
}

// Código de verificação do certificado: IA-AAAA-XXXXXX (6 caracteres sem
// ambiguidade visual). A unicidade é garantida pela constraint do banco;
// a geração usa o gerador injetável (testes determinísticos).
const ALFABETO_CODIGO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function gerarCodigoCertificado(ano, aleatorio) {
  const rand = typeof aleatorio === 'function' ? aleatorio : Math.random;
  let sufixo = '';
  for (let i = 0; i < 6; i++) {
    sufixo += ALFABETO_CODIGO[Math.floor(rand() * ALFABETO_CODIGO.length) % ALFABETO_CODIGO.length];
  }
  return `IA-${ano}-${sufixo}`;
}

export function codigoCertificadoValidoFormato(codigo) {
  return /^IA-\d{4}-[A-Z2-9]{6}$/.test(String(codigo ?? '').trim().toUpperCase());
}
