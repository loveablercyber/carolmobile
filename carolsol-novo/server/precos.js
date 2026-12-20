// Motor puro de preço/tempo/sinal e de slots da agenda.
// O servidor é a fonte da verdade: nada aqui confia em preço vindo do cliente.
import {
  arredondarDinheiro, dataLocalDe, diaSemanaDe, expedienteDoDia, horaDeMinutos,
  instanteDeDataHoraLocal, minutosDeHora, ErroApi,
} from './util.js';

// Calcula preço e duração a partir da seleção validada contra o catálogo.
// selecao: {
//   servico: {preco_base, duracao_min, ...},
//   grade:   {comprimento, gramas, preco} | null,
//   ajuste:  {rotulo, preco, duracao_min} | null,
//   opcionais: [{opcional:{nome,preco,duracao_min}, ajuste:{rotulo,preco,duracao_min}|null}]
// }
export function calcularPrecoTempo(selecao) {
  const { servico, grade = null, ajuste = null, opcionais = [] } = selecao;
  let precoBase;
  let duracao = Number(servico.duracao_min);
  let detalheBase;

  if (grade) {
    precoBase = Number(grade.preco);
    detalheBase = { tipo: 'grade', comprimento: grade.comprimento, gramas: Number(grade.gramas), preco: precoBase };
  } else if (ajuste) {
    precoBase = Number(ajuste.preco);
    if (ajuste.duracao_min != null) duracao = Number(ajuste.duracao_min);
    detalheBase = { tipo: 'ajuste', rotulo: ajuste.rotulo, preco: precoBase };
  } else if (servico.preco_base != null) {
    precoBase = Number(servico.preco_base);
    detalheBase = { tipo: 'base', preco: precoBase };
  } else {
    throw new ErroApi('Este serviço precisa de uma opção de preço selecionada.');
  }

  const itensOpcionais = [];
  let precoOpcionais = 0;
  for (const item of opcionais) {
    const preco = Number(item.ajuste ? item.ajuste.preco : item.opcional.preco);
    const dur = Number(item.ajuste ? item.ajuste.duracao_min : item.opcional.duracao_min) || 0;
    precoOpcionais += preco;
    duracao += dur;
    itensOpcionais.push({
      opcional_id: item.opcional.id ?? null,
      nome: item.opcional.nome,
      rotulo_ajuste: item.ajuste ? item.ajuste.rotulo : null,
      preco: arredondarDinheiro(preco),
      duracao_min: dur,
    });
  }

  return {
    precoTotal: arredondarDinheiro(precoBase + precoOpcionais),
    duracaoMin: duracao,
    detalheBase,
    itensOpcionais,
  };
}

// Sinal a partir da regra do serviço. Retorna {valor, exigido}.
export function calcularSinal(servico, precoTotal) {
  const tipo = servico.sinal_tipo ?? 'nenhum';
  const valor = Number(servico.sinal_valor) || 0;
  if (tipo === 'fixo' && valor > 0) return { valor: arredondarDinheiro(Math.min(valor, precoTotal)), exigido: true };
  if (tipo === 'percentual' && valor > 0) {
    return { valor: arredondarDinheiro((precoTotal * valor) / 100), exigido: true };
  }
  return { valor: 0, exigido: false };
}

// Sobreposição de intervalos [inicio, fim).
export function sobrepoe(aInicio, aFim, bInicio, bFim) {
  return aInicio < bFim && bInicio < aFim;
}

// Slots livres de um dia em que a duração total cabe.
// ocupados: [{inicio: Date, fim: Date}] de agendamentos ativos.
// Retorna [{hora:'HH:MM', inicio: Date, fim: Date}].
export function slotsLivres({ data, duracaoMin, ocupados = [], config, agora = new Date() }) {
  const expediente = expedienteDoDia(data, config);
  if (!expediente) return [];
  const slotMin = Number(config.slot_min) || 30;
  const antecedenciaMin = Number(config.antecedencia_min) || 0;
  const abreMin = minutosDeHora(expediente.abre);
  const fechaMin = minutosDeHora(expediente.fecha);
  if (abreMin == null || fechaMin == null) return [];

  const limiteAntecedencia = new Date(agora.getTime() + antecedenciaMin * 60000);
  const livres = [];
  for (let m = abreMin; m + duracaoMin <= fechaMin; m += slotMin) {
    const hora = horaDeMinutos(m);
    const inicio = instanteDeDataHoraLocal(data, hora);
    const fim = new Date(inicio.getTime() + duracaoMin * 60000);
    if (inicio < limiteAntecedencia) continue;
    const conflito = ocupados.some((o) => sobrepoe(inicio, fim, new Date(o.inicio), new Date(o.fim)));
    if (!conflito) livres.push({ hora, inicio, fim });
  }
  return livres;
}

// Valida se um início específico cabe (expediente + antecedência + sem conflito).
export function validarInicio({ inicio, duracaoMin, ocupados = [], config, agora = new Date() }) {
  const livres = slotsLivres({ data: dataLocalDe(inicio), duracaoMin, ocupados, config, agora });
  return livres.some((s) => s.inicio.getTime() === inicio.getTime());
}

export { diaSemanaDe };
