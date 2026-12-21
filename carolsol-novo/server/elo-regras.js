// Regras puras do Projeto Elo (Etapa 3): protocolos, máquinas de status
// com trava de ordem e validações dos formulários. Sem banco.
import { ErroApi, emailValido } from './util.js';

export const TIPOS_DOACAO = ['cabelo', 'peruca', 'produto', 'dinheiro'];
export const ROTULOS_TIPO_DOACAO = {
  cabelo: 'Cabelo',
  peruca: 'Peruca',
  produto: 'Produto / acessório',
  dinheiro: 'Doação em dinheiro',
};

export const ORDEM_STATUS_DOACAO = ['recebida', 'em_triagem', 'aprovada', 'em_preparo', 'entregue'];
export const ROTULOS_STATUS_DOACAO = {
  recebida: 'Recebida',
  em_triagem: 'Em triagem',
  aprovada: 'Aprovada',
  em_preparo: 'Em preparo',
  entregue: 'Entregue',
  recusada: 'Recusada',
};

export const ORDEM_STATUS_SOLICITACAO = ['recebida', 'em_analise', 'aprovada', 'atendida'];
export const ROTULOS_STATUS_SOLICITACAO = {
  recebida: 'Recebida',
  em_analise: 'Em análise',
  aprovada: 'Aprovada',
  atendida: 'Atendida',
  recusada: 'Recusada',
};

// Trava de ordem: avança uma etapa por vez; recusar é possível antes da
// entrega/atendimento; nada sai de entregue/atendida/recusada.
export function transicaoDoacaoValida(atual, novo) {
  if (atual === novo) return false;
  if (novo === 'recusada') return ['recebida', 'em_triagem', 'aprovada'].includes(atual);
  const i = ORDEM_STATUS_DOACAO.indexOf(atual);
  const j = ORDEM_STATUS_DOACAO.indexOf(novo);
  if (i < 0 || j < 0) return false;
  return j === i + 1;
}

export function proximoStatusDoacao(atual) {
  const i = ORDEM_STATUS_DOACAO.indexOf(atual);
  return i >= 0 && i < ORDEM_STATUS_DOACAO.length - 1 ? ORDEM_STATUS_DOACAO[i + 1] : null;
}

export function transicaoSolicitacaoValida(atual, novo) {
  if (atual === novo) return false;
  if (novo === 'recusada') return ['recebida', 'em_analise'].includes(atual);
  const i = ORDEM_STATUS_SOLICITACAO.indexOf(atual);
  const j = ORDEM_STATUS_SOLICITACAO.indexOf(novo);
  if (i < 0 || j < 0) return false;
  return j === i + 1;
}

export function proximoStatusSolicitacao(atual) {
  const i = ORDEM_STATUS_SOLICITACAO.indexOf(atual);
  return i >= 0 && i < ORDEM_STATUS_SOLICITACAO.length - 1 ? ORDEM_STATUS_SOLICITACAO[i + 1] : null;
}

export function protocoloDoacao(ano, numero) {
  return `ELO-${ano}-${String(numero).padStart(4, '0')}`;
}

export function protocoloSolicitacao(ano, numero) {
  return `ELO-SOL-${ano}-${String(numero).padStart(4, '0')}`;
}

export function validarDoacao(bruto = {}) {
  const tipo = String(bruto.tipo ?? '').trim();
  if (!TIPOS_DOACAO.includes(tipo)) {
    throw new ErroApi('Escolha o que você quer doar: cabelo, peruca, produto ou dinheiro.');
  }
  const nome = String(bruto.nome ?? '').trim().slice(0, 120);
  if (nome.length < 2) throw new ErroApi('Informe seu nome para registrarmos a doação.');
  const email = String(bruto.email ?? '').trim().slice(0, 160) || null;
  if (email && !emailValido(email)) throw new ErroApi('Confira o e-mail informado.');
  const descricao = String(bruto.descricao ?? '').trim().slice(0, 1000) || null;
  if (tipo === 'cabelo' && !descricao) {
    throw new ErroApi('Conte um pouco sobre o cabelo (comprimento aproximado, se tem química) para a triagem.');
  }
  const fotoUrl = bruto.foto_url ? String(bruto.foto_url).trim().slice(0, 500) : null;
  if (fotoUrl && !/^(https?:\/\/|\/)/.test(fotoUrl)) throw new ErroApi('Endereço da foto inválido.');
  return { tipo, nome, email, descricao, foto_url: fotoUrl };
}

export function validarSolicitacao(bruto = {}) {
  const nome = String(bruto.nome ?? '').trim().slice(0, 120);
  if (nome.length < 2) throw new ErroApi('Informe seu nome para registrarmos o pedido.');
  const necessidade = String(bruto.necessidade ?? '').trim().slice(0, 1500);
  if (necessidade.length < 10) {
    throw new ErroApi('Conte um pouco da sua necessidade (ex.: peruca durante o tratamento, comprimento desejado).');
  }
  const email = String(bruto.email ?? '').trim().slice(0, 160) || null;
  if (email && !emailValido(email)) throw new ErroApi('Confira o e-mail informado.');
  return { nome, necessidade, email };
}

export function validarTransparencia(bruto = {}) {
  const numeros = {};
  for (const [chave, rotulo] of [
    ['perucas_entregues', 'perucas entregues'],
    ['mulheres_atendidas', 'mulheres atendidas'],
    ['parceiros', 'parceiros'],
  ]) {
    const v = Number(bruto[chave]);
    if (!Number.isInteger(v) || v < 0 || v > 10000000) {
      throw new ErroApi(`Informe um número válido de ${rotulo}.`);
    }
    numeros[chave] = v;
  }
  return numeros;
}

export function mesAtualLocal(agora = new Date()) {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit',
  }).format(agora);
  return partes.slice(0, 7);
}
