// Utilidades puras: telefone, dinheiro e datas em America/Sao_Paulo (sem libs).
import { createHash, randomBytes } from 'node:crypto';

export const FUSO = 'America/Sao_Paulo';

// ------------------------------------------------------------------- telefone
// Normaliza para só dígitos com DDI 55. Retorna null se inválido.
export function normalizarTelefone(bruto) {
  if (bruto == null) return null;
  let d = String(bruto).replace(/\D/g, '');
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) {
    // já tem DDI
  } else if (d.length === 10 || d.length === 11) {
    d = '55' + d;
  } else {
    return null;
  }
  const ddd = d.slice(2, 4);
  const numero = d.slice(4);
  if (!/^[1-9][0-9]$/.test(ddd)) return null;
  if (numero.length === 9 && !numero.startsWith('9')) return null;
  if (numero.length === 8 && !/^[2-9]/.test(numero)) return null;
  return d;
}

export function formatarTelefone(tel) {
  const d = normalizarTelefone(tel);
  if (!d) return String(tel ?? '');
  const ddd = d.slice(2, 4);
  const n = d.slice(4);
  return n.length === 9
    ? `(${ddd}) ${n.slice(0, 5)}-${n.slice(5)}`
    : `(${ddd}) ${n.slice(0, 4)}-${n.slice(4)}`;
}

// ------------------------------------------------------------------- dinheiro
export function arredondarDinheiro(v) {
  return Math.round((Number(v) + Number.EPSILON) * 100) / 100;
}

const fmtBRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export function formatarDinheiro(v) {
  return fmtBRL.format(Number(v) || 0);
}

// ---------------------------------------------------------------------- datas
const fmtPartes = new Intl.DateTimeFormat('en-CA', {
  timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});

function partesLocais(instante) {
  const partes = {};
  for (const p of fmtPartes.formatToParts(instante)) partes[p.type] = p.value;
  return {
    ano: Number(partes.year), mes: Number(partes.month), dia: Number(partes.day),
    hora: Number(partes.hour) % 24, minuto: Number(partes.minute), segundo: Number(partes.second),
  };
}

// 'YYYY-MM-DD' local de um instante.
export function dataLocalDe(instante) {
  const p = partesLocais(new Date(instante));
  return `${p.ano}-${String(p.mes).padStart(2, '0')}-${String(p.dia).padStart(2, '0')}`;
}

// 'HH:MM' local de um instante.
export function horaLocalDe(instante) {
  const p = partesLocais(new Date(instante));
  return `${String(p.hora).padStart(2, '0')}:${String(p.minuto).padStart(2, '0')}`;
}

// Converte data local 'YYYY-MM-DD' + 'HH:MM' no instante UTC correspondente.
export function instanteDeDataHoraLocal(dataISO, horaHHMM) {
  const [ano, mes, dia] = dataISO.split('-').map(Number);
  const [hora, minuto] = horaHHMM.split(':').map(Number);
  // Chuta UTC e corrige pelo deslocamento do fuso naquele instante.
  let chute = Date.UTC(ano, mes - 1, dia, hora, minuto);
  for (let i = 0; i < 2; i++) {
    const p = partesLocais(new Date(chute));
    const comoSeUTC = Date.UTC(p.ano, p.mes - 1, p.dia, p.hora, p.minuto, p.segundo);
    chute += Date.UTC(ano, mes - 1, dia, hora, minuto) - comoSeUTC;
  }
  return new Date(chute);
}

// Dia da semana de uma data civil: 0=domingo ... 6=sábado (independe de fuso).
export function diaSemanaDe(dataISO) {
  const [ano, mes, dia] = dataISO.split('-').map(Number);
  return new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay();
}

export function somarDias(dataISO, dias) {
  const [ano, mes, dia] = dataISO.split('-').map(Number);
  const d = new Date(Date.UTC(ano, mes - 1, dia + dias));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function dataValida(dataISO) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dataISO ?? ''))) return false;
  const [ano, mes, dia] = dataISO.split('-').map(Number);
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  return d.getUTCFullYear() === ano && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

const DIAS_SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export function formatarDataExtenso(dataISO) {
  const [, mes, dia] = dataISO.split('-').map(Number);
  return `${DIAS_SEMANA[diaSemanaDe(dataISO)]}, ${dia} de ${MESES[mes - 1]}`;
}

export function formatarDataHora(instante) {
  return `${formatarDataExtenso(dataLocalDe(instante))} às ${horaLocalDe(instante)}`;
}

export function formatarDuracao(min) {
  const m = Number(min) || 0;
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h}h${String(r).padStart(2, '0')}` : `${h}h`;
}

// 'HH:MM' -> minutos desde meia-noite (null se inválido)
export function minutosDeHora(horaHHMM) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(horaHHMM ?? '').trim());
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

export function horaDeMinutos(min) {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}

// Expediente do dia a partir das configurações: {abre:'09:00', fecha:'19:00'} | null (fechado)
export function expedienteDoDia(dataISO, config) {
  const ds = diaSemanaDe(dataISO);
  const bruto = ds === 0 ? config.expediente_dom
    : ds === 6 ? config.expediente_sab
    : config.expediente_seg_sex;
  if (!bruto || bruto === 'fechado') return null;
  const m = /^(\d{1,2}:\d{2})-(\d{1,2}:\d{2})$/.exec(String(bruto).trim());
  if (!m) return null;
  return { abre: m[1], fecha: m[2] };
}

// --------------------------------------------------------------------- tokens
export function gerarToken(bytes = 32) {
  return randomBytes(bytes).toString('base64url');
}

export function hashToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

export function emailValido(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email ?? '').trim());
}

export class ErroApi extends Error {
  constructor(mensagem, status = 400) {
    super(mensagem);
    this.status = status;
  }
}
