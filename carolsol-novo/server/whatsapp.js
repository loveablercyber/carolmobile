// WhatsApp via Evolution API: envio de mensagens e motor do bot de agendamento.
// WHATSAPP_MODE=producao envia de verdade; teste/desligado registra tudo em
// `eventos` como simulado (nada é enviado). Mesmo catálogo e mesma agenda do site.
import { query, queryUm, getConfig, registrarEvento } from './db.js';
import { buscarCatalogo, validarSelecao } from './catalogo.js';
import { criarAgendamento, horariosDisponiveis, remarcarAgendamento, cancelarAgendamento } from './agenda.js';
import { criarPixSinal, confirmarPagamentoSimulado, modoPagamentos } from './pagamentos.js';
import {
  normalizarTelefone, formatarDinheiro, formatarDuracao, formatarDataExtenso,
  formatarDataHora, dataLocalDe, somarDias, ErroApi,
} from './util.js';

// Modo efetivo: a configuração do Painel da Carol (configuracoes.whatsapp_modo,
// ver server/whatsapp-config.js) manda; sem ela, vale WHATSAPP_MODE. Produção
// sem a trava completa (aval de Antonio + número oficial) NUNCA é efetiva.
let modoCache = null;

export function definirModoWhatsAppCache(modo) {
  modoCache = ['teste', 'producao', 'desligado'].includes(modo) ? modo : null;
}

export function modoWhatsApp() {
  if (modoCache) return modoCache;
  const m = process.env.WHATSAPP_MODE;
  return m === 'producao' || m === 'teste' ? m : 'desligado';
}

export async function carregarModoWhatsApp() {
  try {
    const config = await getConfig();
    let modo = ['teste', 'producao', 'desligado'].includes(config.whatsapp_modo)
      ? config.whatsapp_modo
      : null;
    if (modo === 'producao') {
      const aprovado = String(config.whatsapp_producao_aprovado ?? '') === 'true';
      const numero = normalizarTelefone(config.whatsapp_numero_oficial ?? '');
      if (!aprovado || !numero) modo = 'teste'; // trava: sem aval+número, nunca envia
    }
    if (modo) definirModoWhatsAppCache(modo);
  } catch {
    // Sem banco acessível, mantém o modo da env (teste/desligado não enviam).
  }
  return modoWhatsApp();
}

// ---------------------------------------------------------------------- envio
async function evolutionPost(caminho, corpo) {
  const base = String(process.env.EVOLUTION_API_URL ?? '').replace(/\/$/, '');
  const instancia = process.env.EVOLUTION_INSTANCE;
  const chave = process.env.EVOLUTION_API_KEY;
  if (!base || !instancia || !chave) throw new Error('Evolution não configurada (EVOLUTION_API_URL/EVOLUTION_INSTANCE/EVOLUTION_API_KEY).');
  const resposta = await fetch(`${base}${caminho}/${instancia}`, {
    method: 'POST',
    headers: { apikey: chave, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  });
  if (!resposta.ok) throw new Error(`Evolution respondeu ${resposta.status}.`);
  return resposta.json().catch(() => ({}));
}

// Envia texto e, quando houver, lista ou botões (com fallback para texto numerado).
export async function enviarMensagemWhatsApp(telefone, { texto, lista = null, botoes = null, referencia = null } = {}) {
  const numero = normalizarTelefone(telefone) ?? String(telefone).replace(/\D/g, '');
  await carregarModoWhatsApp();
  if (modoWhatsApp() !== 'producao') {
    await registrarEvento('whatsapp_simulado', referencia ?? numero, {
      para: numero, texto, lista, botoes, modo: modoWhatsApp(),
    }).catch(() => {});
    return { simulado: true };
  }
  try {
    if (lista?.opcoes?.length) {
      await evolutionPost('/message/sendList', {
        number: numero,
        title: lista.titulo ?? 'Carol Sol',
        description: texto,
        buttonText: lista.botao ?? 'Ver opções',
        footerText: 'Carol Sol · Mega Hair & Beleza',
        sections: [{
          title: lista.titulo ?? 'Opções',
          rows: lista.opcoes.slice(0, 10).map((o) => ({
            title: o.titulo.slice(0, 24), description: (o.descricao ?? '').slice(0, 72), rowId: o.id,
          })),
        }],
      });
    } else if (botoes?.length) {
      await evolutionPost('/message/sendButtons', {
        number: numero,
        title: 'Carol Sol',
        description: texto,
        footer: 'Carol Sol · Mega Hair & Beleza',
        buttons: botoes.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id, title: b.titulo.slice(0, 20) } })),
      });
    } else {
      await evolutionPost('/message/sendText', { number: numero, text: texto });
    }
    return { simulado: false };
  } catch (err) {
    // Fallback: texto numerado sempre funciona.
    try {
      await evolutionPost('/message/sendText', { number: numero, text: texto });
      return { simulado: false, fallback: true };
    } catch {
      await registrarEvento('whatsapp_falhou', referencia ?? numero, { para: numero, erro: String(err.message).slice(0, 200) }).catch(() => {});
      throw err;
    }
  }
}

// Menu com lista (produção) e texto numerado (fallback/teste).
async function enviarMenu(telefone, { titulo, texto, opcoes }) {
  const linhas = opcoes.map((o, i) => `${i + 1}. ${o.titulo}${o.descricao ? ` — ${o.descricao}` : ''}`);
  const textoCompleto = `${texto}\n\n${linhas.join('\n')}\n\nResponda com o número da opção.`;
  return enviarMensagemWhatsApp(telefone, {
    texto: textoCompleto,
    lista: { titulo, botao: 'Ver opções', opcoes },
  });
}

// ------------------------------------------------------------- entrada (webhook)
// Extrai {telefone, texto, selecaoId, deMim, grupo} do payload da Evolution.
export function extrairEntrada(payload) {
  const dados = payload?.data ?? payload;
  const chave = dados?.key ?? {};
  const jid = chave.remoteJid ?? '';
  const telefone = jid.split('@')[0].replace(/\D/g, '');
  const mensagem = dados?.message ?? {};
  let texto = mensagem.conversation
    ?? mensagem.extendedTextMessage?.text
    ?? mensagem.imageMessage?.caption
    ?? '';
  let selecaoId = null;
  if (mensagem.listResponseMessage) {
    selecaoId = mensagem.listResponseMessage.singleSelectReply?.selectedRowId ?? null;
    texto = texto || mensagem.listResponseMessage.title || '';
  }
  if (mensagem.buttonsResponseMessage) {
    selecaoId = mensagem.buttonsResponseMessage.selectedButtonId ?? null;
    texto = texto || mensagem.buttonsResponseMessage.selectedDisplayText || '';
  }
  if (mensagem.templateButtonReplyMessage) {
    selecaoId = mensagem.templateButtonReplyMessage.selectedId ?? null;
  }
  return {
    telefone: normalizarTelefone(telefone) ?? telefone,
    texto: String(texto ?? '').trim(),
    selecaoId,
    deMim: chave.fromMe === true,
    grupo: jid.endsWith('@g.us'),
    evento: payload?.event ?? null,
  };
}

export async function processarWebhookWhatsApp(payload) {
  const entrada = extrairEntrada(payload);
  const evento = String(entrada.evento ?? '').toLowerCase();
  // Eventos de conexão do configurador (QR code): registrados para o painel.
  if (evento.includes('connection.update')) {
    const dados = payload?.data ?? {};
    const estado = dados.state ?? dados.status ?? dados.connectionStatus ?? null;
    if (estado === 'open') {
      await registrarEvento('whatsapp_conectado', payload?.instance ?? null, {
        origem: 'webhook', numero: entrada.telefone || null,
      }).catch(() => {});
    } else if (estado === 'close') {
      await registrarEvento('whatsapp_desconectado', payload?.instance ?? null, {
        origem: 'webhook',
      }).catch(() => {});
    }
    return { ok: true, conexao: estado };
  }
  if (evento.includes('qrcode.updated')) {
    await registrarEvento('whatsapp_qr_gerado', payload?.instance ?? null, { origem: 'webhook' }).catch(() => {});
    return { ok: true, qr: true };
  }
  if (entrada.deMim || entrada.grupo || !entrada.telefone) return { ignorado: true };
  if (entrada.evento && !evento.includes('messages.upsert')) return { ignorado: true };
  if (!entrada.texto && !entrada.selecaoId) return { ignorado: true };
  await processarMensagem(entrada.telefone, entrada);
  return { ok: true };
}

// ------------------------------------------------------------------- conversa
async function carregarConversa(telefone) {
  const existente = await queryUm('select * from conversas_whatsapp where telefone = $1', [telefone]);
  if (existente) return existente;
  return queryUm(
    `insert into conversas_whatsapp (telefone) values ($1) returning *`, [telefone]);
}

async function salvarConversa(telefone, estado, dados, botPausado = false) {
  await query(
    `update conversas_whatsapp set estado = $1, dados = $2, bot_pausado = $3, atualizado_em = now()
     where telefone = $4`,
    [estado, JSON.stringify(dados), botPausado, telefone]);
}

function resolverEscolha(entrada, opcoes) {
  if (!opcoes?.length) return null;
  if (entrada.selecaoId) {
    const porId = opcoes.find((o) => o.id === entrada.selecaoId);
    if (porId) return porId;
  }
  const numero = Number(entrada.texto.replace(/\D/g, ''));
  if (/^\d+$/.test(entrada.texto.trim()) && numero >= 1 && numero <= opcoes.length) {
    return opcoes[numero - 1];
  }
  const alvo = entrada.texto.toLowerCase();
  return opcoes.find((o) => o.titulo.toLowerCase() === alvo)
    ?? opcoes.find((o) => alvo && o.titulo.toLowerCase().includes(alvo))
    ?? null;
}

const OPCOES_GLOBAIS = [
  { id: 'humano', titulo: 'Falar com a Carol' },
  { id: 'menu', titulo: 'Voltar ao menu' },
];

async function menuPrincipal(telefone, conversa) {
  const cliente = await queryUm('select * from clientes where telefone = $1', [telefone]);
  const nome = cliente ? `, ${cliente.nome.split(' ')[0]}` : '';
  const opcoes = [
    { id: 'agendar', titulo: 'Agendar um horário', descricao: 'serviços, preços e horários' },
    { id: 'meus_horarios', titulo: 'Meus horários', descricao: 'ver, remarcar ou cancelar' },
    { id: 'precos', titulo: 'Ver serviços e preços' },
    { id: 'humano', titulo: 'Falar com a Carol' },
  ];
  await salvarConversa(telefone, 'menu_principal', { opcoes });
  await enviarMenu(telefone, {
    titulo: 'Menu',
    texto: `Oi${nome}! 💛 Sou o atendimento da *Carol Sol*. Como posso ajudar?`,
    opcoes,
  });
}

async function listarCategorias(telefone) {
  const catalogo = await buscarCatalogo('whatsapp');
  const opcoes = catalogo.categorias.map((c) => ({
    id: `cat:${c.id}`, titulo: c.nome, descricao: `${c.servicos.length} serviço(s)`,
  }));
  opcoes.push(...OPCOES_GLOBAIS);
  await salvarConversa(telefone, 'escolhendo_categoria', { opcoes });
  await enviarMenu(telefone, { titulo: 'Categorias', texto: 'Escolha uma categoria:', opcoes });
}

async function listarServicos(telefone, categoriaId) {
  const catalogo = await buscarCatalogo('whatsapp');
  const categoria = catalogo.categorias.find((c) => c.id === categoriaId);
  if (!categoria) return listarCategorias(telefone);
  const opcoes = categoria.servicos.map((s) => ({
    id: `srv:${s.id}`,
    titulo: s.nome,
    descricao: `${s.preco_tipo === 'a_partir_de' ? 'a partir de ' : ''}${formatarDinheiro(s.preco_base)} · ${formatarDuracao(s.duracao_min)}${s.precisa_avaliacao ? ' · com avaliação antes' : ''}`,
  }));
  opcoes.push(...OPCOES_GLOBAIS);
  await salvarConversa(telefone, 'escolhendo_servico', { opcoes, categoria_id: categoriaId });
  await enviarMenu(telefone, { titulo: categoria.nome, texto: `*${categoria.nome}* — escolha o serviço:`, opcoes });
}

async function buscarServicoCatalogo(servicoId) {
  const catalogo = await buscarCatalogo('whatsapp');
  for (const c of catalogo.categorias) {
    const s = c.servicos.find((x) => x.id === servicoId);
    if (s) return s;
  }
  return null;
}

async function etapaGradeComprimento(telefone, servico) {
  const comprimentos = [...new Set(servico.grade.map((g) => g.comprimento))];
  const opcoes = comprimentos.map((c) => ({ id: `comp:${c}`, titulo: c }));
  opcoes.push(...OPCOES_GLOBAIS);
  await salvarConversa(telefone, 'escolhendo_comprimento', { opcoes, servico_id: servico.id, opcionais: [] });
  await enviarMenu(telefone, {
    titulo: 'Comprimento',
    texto: `*${servico.nome}*\nQual comprimento você quer?`,
    opcoes,
  });
}

async function etapaGradeGramas(telefone, servico, comprimento) {
  const celulas = servico.grade.filter((g) => g.comprimento === comprimento);
  const opcoes = celulas.map((g) => ({
    id: `gramas:${g.gramas}`, titulo: `${g.gramas}g`, descricao: formatarDinheiro(g.preco),
  }));
  opcoes.push(...OPCOES_GLOBAIS);
  await salvarConversa(telefone, 'escolhendo_gramas', {
    opcoes, servico_id: servico.id, grade: { comprimento }, opcionais: [],
  });
  await enviarMenu(telefone, {
    titulo: 'Quantidade',
    texto: `Comprimento ${comprimento}. Quantas gramas de cabelo?`,
    opcoes,
  });
}

async function etapaAjuste(telefone, servico) {
  const opcoes = servico.ajustes.map((a) => ({
    id: `ajuste:${a.id}`, titulo: a.rotulo,
    descricao: `${formatarDinheiro(a.preco)} · ${formatarDuracao(a.duracao_min ?? servico.duracao_min)}`,
  }));
  opcoes.push(...OPCOES_GLOBAIS);
  await salvarConversa(telefone, 'escolhendo_ajuste', { opcoes, servico_id: servico.id, opcionais: [] });
  await enviarMenu(telefone, {
    titulo: 'Opções',
    texto: `*${servico.nome}* — escolha a opção:`,
    opcoes,
  });
}

async function etapaOpcional(telefone, dados) {
  const servico = await buscarServicoCatalogo(dados.servico_id);
  const idx = dados.opcional_idx ?? 0;
  if (!servico || idx >= servico.opcionais.length) return etapaDatas(telefone, dados);
  const opcional = servico.opcionais[idx];
  const opcoes = [
    { id: 'opcional_sim', titulo: `Sim, adicionar`, descricao: `+${formatarDinheiro(opcional.preco)} · +${formatarDuracao(opcional.duracao_min)}` },
    { id: 'opcional_nao', titulo: 'Não, obrigada' },
    ...OPCOES_GLOBAIS,
  ];
  await salvarConversa(telefone, 'escolhendo_opcional', { ...dados, opcoes, opcional_idx: idx });
  await enviarMenu(telefone, {
    titulo: 'Opcional',
    texto: `Quer adicionar *${opcional.nome}*?${opcional.descricao ? `\n${opcional.descricao}` : ''}`,
    opcoes,
  });
}

async function etapaOpcionalAjuste(telefone, dados) {
  const servico = await buscarServicoCatalogo(dados.servico_id);
  const opcional = servico.opcionais[dados.opcional_idx ?? 0];
  const opcoes = opcional.ajustes.map((a) => ({
    id: `opajuste:${a.id}`, titulo: a.rotulo,
    descricao: `${formatarDinheiro(a.preco)} · +${formatarDuracao(a.duracao_min)}`,
  }));
  opcoes.push(...OPCOES_GLOBAIS);
  await salvarConversa(telefone, 'escolhendo_opcional_ajuste', { ...dados, opcoes });
  await enviarMenu(telefone, {
    titulo: opcional.nome,
    texto: `*${opcional.nome}* — escolha a opção:`,
    opcoes,
  });
}

async function duracaoDaSelecao(dados) {
  const selecao = await validarSelecao(dados.servico_id, {
    grade: dados.grade ?? null,
    ajuste_id: dados.ajuste_id ?? null,
    opcionais: dados.opcionais ?? [],
  });
  return selecao;
}

async function etapaDatas(telefone, dados) {
  const selecao = await duracaoDaSelecao(dados);
  const duracao = selecao.servico.precisa_avaliacao
    ? (Number((await getConfig()).avaliacao_duracao_min) || 15)
    : selecao.calculo.duracaoMin;
  const hoje = dataLocalDe(new Date());
  const opcoes = [];
  for (let i = 0; i < 14 && opcoes.length < 6; i++) {
    const data = somarDias(hoje, i);
    const { horarios } = await horariosDisponiveis({ duracaoMin: duracao, data });
    if (horarios.length) {
      opcoes.push({ id: `data:${data}`, titulo: formatarDataExtenso(data), descricao: `${horarios.length} horário(s) livre(s)` });
    }
  }
  if (!opcoes.length) {
    await enviarMensagemWhatsApp(telefone, { texto: 'Não encontrei horários livres nos próximos dias para esse serviço. Vou chamar a Carol para te ajudar, tá?' });
    return handoff(telefone, dados, 'sem_horarios');
  }
  opcoes.push(...OPCOES_GLOBAIS);
  await salvarConversa(telefone, 'escolhendo_data', { ...dados, opcoes, duracao_min: duracao });
  await enviarMenu(telefone, {
    titulo: 'Dias livres',
    texto: `*${selecao.servico.nome}* — ${formatarDinheiro(selecao.calculo.precoTotal)} · ${formatarDuracao(selecao.calculo.duracaoMin)}${selecao.servico.precisa_avaliacao ? '\n\nEsse serviço começa com uma avaliação de 15 min (R$ 40, abatidos do serviço). Primeiro agendamos a avaliação.' : ''}\n\nEscolha o dia:`,
    opcoes,
  });
}

async function etapaHorarios(telefone, dados, data) {
  const { horarios } = await horariosDisponiveis({ duracaoMin: dados.duracao_min, data });
  if (!horarios.length) {
    await enviarMensagemWhatsApp(telefone, { texto: 'Esse dia acabou de lotar. Vamos escolher outro?' });
    return etapaDatas(telefone, dados);
  }
  const opcoes = horarios.slice(0, 10).map((h) => ({ id: `hora:${h.inicio}`, titulo: h.hora }));
  opcoes.push(...OPCOES_GLOBAIS);
  await salvarConversa(telefone, 'escolhendo_horario', { ...dados, opcoes, data });
  await enviarMenu(telefone, {
    titulo: 'Horários',
    texto: `${formatarDataExtenso(data)} — escolha o horário:`,
    opcoes,
  });
}

async function etapaNome(telefone, dados) {
  const cliente = await queryUm('select * from clientes where telefone = $1', [telefone]);
  if (cliente) {
    return etapaConfirmacao(telefone, { ...dados, nome: cliente.nome });
  }
  await salvarConversa(telefone, 'aguardando_nome', dados);
  await enviarMensagemWhatsApp(telefone, { texto: 'Para finalizar, me diz seu nome completo?' });
}

async function etapaConfirmacao(telefone, dados) {
  const selecao = await duracaoDaSelecao(dados);
  const inicio = new Date(dados.inicio);
  const linhas = [
    `*${selecao.servico.nome}*`,
    selecao.calculo.detalheBase.tipo === 'grade'
      ? `Comprimento ${selecao.calculo.detalheBase.comprimento} · ${selecao.calculo.detalheBase.gramas}g`
      : selecao.calculo.detalheBase.rotulo ?? null,
    ...selecao.calculo.itensOpcionais.map((o) => `+ ${o.nome}${o.rotulo_ajuste ? ` (${o.rotulo_ajuste})` : ''} — ${formatarDinheiro(o.preco)}`),
    `📅 ${formatarDataHora(inicio)}`,
    `⏱️ ${formatarDuracao(selecao.calculo.duracaoMin)}`,
    `💰 Total: ${formatarDinheiro(selecao.calculo.precoTotal)}`,
    selecao.sinal.exigido ? `Sinal Pix: ${formatarDinheiro(selecao.sinal.valor)}` : null,
    selecao.servico.precisa_avaliacao ? '⚠️ Primeiro agendamos a avaliação (15 min, R$ 40 abatidos do serviço).' : null,
  ].filter(Boolean);
  const opcoes = [
    { id: 'confirmar', titulo: 'Confirmar agendamento' },
    { id: 'menu', titulo: 'Recomeçar' },
    { id: 'humano', titulo: 'Falar com a Carol' },
  ];
  await salvarConversa(telefone, 'confirmando', { ...dados, opcoes });
  await enviarMenu(telefone, { titulo: 'Confirmar', texto: `Confira seu agendamento:\n\n${linhas.join('\n')}`, opcoes });
}

async function concluirAgendamento(telefone, dados) {
  const resultado = await criarAgendamento({
    nome: dados.nome, telefone, servicoId: dados.servico_id,
    grade: dados.grade ?? null, ajusteId: dados.ajuste_id ?? null,
    opcionais: dados.opcionais ?? [], inicio: dados.inicio, canal: 'whatsapp',
  });
  const { agendamento } = resultado;
  if (agendamento.status === 'aguardando_sinal') {
    const pix = await criarPixSinal(agendamento.id);
    const botoes = pix.ambiente_teste
      ? [{ id: 'confirmar_pagamento_teste', titulo: 'Confirmar pagamento (teste)' }, { id: 'humano', titulo: 'Falar com a Carol' }]
      : [{ id: 'humano', titulo: 'Falar com a Carol' }];
    await salvarConversa(telefone, 'aguardando_sinal', {
      agendamento_id: agendamento.id, pagamento_id: pix.pagamento_id,
      opcoes: botoes.map((b) => ({ id: b.id, titulo: b.titulo })),
    });
    await enviarMensagemWhatsApp(telefone, {
      texto: `Quase lá! Para garantir seu horário, pague o sinal de *${formatarDinheiro(pix.valor)}* via Pix:\n\n${pix.pix_copia_cola ?? ''}\n\n${pix.ambiente_teste ? 'Ambiente de teste: toque em "Confirmar pagamento (teste)" para simular.' : 'A confirmação é automática assim que o Pix cair.'}`,
      botoes,
    });
    return;
  }
  await salvarConversa(telefone, 'inicio', {});
  // A mensagem de confirmação sai pela fila de lembretes (imediata).
}

async function handoff(telefone, dados, motivo) {
  const resumo = { motivo, estado: dados?.servico_id ? 'agendando' : 'conversa', dados: dados ?? {} };
  await registrarEvento('handoff_humano', telefone, resumo);
  await salvarConversa(telefone, 'humano', dados ?? {}, true);
  await enviarMensagemWhatsApp(telefone, {
    texto: 'Pronto! Avisei a Carol e ela continua com você por aqui 💛\n\nSe quiser voltar ao atendimento automático depois, é só escrever *menu*.',
  });
}

async function meusHorarios(telefone) {
  const cliente = await queryUm('select * from clientes where telefone = $1', [telefone]);
  if (!cliente) {
    await enviarMensagemWhatsApp(telefone, { texto: 'Ainda não encontrei agendamentos para este número. Quer agendar um horário?' });
    return menuPrincipal(telefone);
  }
  const futuros = (await query(
    `select * from agendamentos where cliente_id = $1
       and status in ('confirmado','aguardando_sinal') and inicio > now()
     order by inicio limit 5`, [cliente.id])).rows;
  if (!futuros.length) {
    await enviarMensagemWhatsApp(telefone, { texto: 'Você não tem horários futuros marcados. Quer agendar?' });
    return menuPrincipal(telefone);
  }
  const opcoes = futuros.map((a) => ({
    id: `ag:${a.id}`,
    titulo: `${a.snapshot?.servico?.nome ?? 'Atendimento'}`,
    descricao: formatarDataHora(a.inicio),
  }));
  opcoes.push(...OPCOES_GLOBAIS);
  await salvarConversa(telefone, 'meus_horarios', { opcoes });
  await enviarMenu(telefone, { titulo: 'Meus horários', texto: 'Seus próximos horários:', opcoes });
}

async function acoesDoAgendamento(telefone, agendamentoId) {
  const opcoes = [
    { id: 'acao_remarcar', titulo: 'Remarcar' },
    { id: 'acao_cancelar', titulo: 'Cancelar' },
    ...OPCOES_GLOBAIS,
  ];
  await salvarConversa(telefone, 'acao_agendamento', { opcoes, agendamento_id: agendamentoId });
  await enviarMenu(telefone, { titulo: 'O que fazer?', texto: 'O que você quer fazer com esse horário?', opcoes });
}

async function registrarNota(telefone, nota) {
  const cliente = await queryUm('select * from clientes where telefone = $1', [telefone]);
  if (!cliente) return false;
  const alvo = await queryUm(
    `select a.* from agendamentos a
     left join avaliacoes av on av.agendamento_id = a.id
     where a.cliente_id = $1 and a.status = 'concluido' and av.id is null
     order by a.inicio desc limit 1`, [cliente.id]);
  if (!alvo) return false;
  await query('insert into avaliacoes (agendamento_id, cliente_id, nota) values ($1,$2,$3)',
    [alvo.id, cliente.id, nota]);
  const config = await getConfig();
  if (nota >= 4) {
    const link = config.google_avaliacao_url;
    await enviarMensagemWhatsApp(telefone, {
      texto: `Que alegria saber disso! 💛${link ? `\n\nSe puder, deixa sua avaliação no Google — ajuda demais o salão:\n${link}` : ''}\n\nQuando quiser voltar, é só escrever *agendar*.`,
    });
  } else {
    await registrarEvento('avaliacao_baixa', alvo.id, { nota, telefone });
    await enviarMensagemWhatsApp(telefone, {
      texto: 'Obrigada por contar pra gente. A Carol vai te chamar aqui mesmo para entender e resolver com você, tá? 💛',
    });
    await salvarConversa(telefone, 'humano', { motivo: 'avaliacao_baixa', agendamento_id: alvo.id }, true);
  }
  return true;
}

// ------------------------------------------------------------------ principal
export async function processarMensagem(telefoneBruto, entrada) {
  const telefone = normalizarTelefone(telefoneBruto) ?? telefoneBruto;
  const conversa = await carregarConversa(telefone);
  const dados = conversa.dados ?? {};
  const texto = (entrada.texto ?? '').trim().toLowerCase();
  const selecaoId = entrada.selecaoId ?? null;

  try {
    // Nota do pós-atendimento (botões nota_N ou número solto com avaliação pendente)
    const notaBotao = /^nota_([1-5])$/.exec(selecaoId ?? '');
    if (notaBotao) {
      if (await registrarNota(telefone, Number(notaBotao[1]))) return;
    }

    if (conversa.bot_pausado) {
      if (texto === 'menu' || texto === 'agendar') {
        await salvarConversa(telefone, 'inicio', {}, false);
        return menuPrincipal(telefone);
      }
      return; // Carol está conduzindo a conversa
    }

    // Comandos globais
    if (selecaoId === 'humano' || texto === 'falar com a carol' || texto === 'humano' || texto === 'atendente') {
      return handoff(telefone, dados, 'pedido_cliente');
    }
    if (selecaoId === 'menu' || texto === 'menu' || texto === 'oi' || texto === 'olá' || texto === 'ola') {
      return menuPrincipal(telefone);
    }
    if (texto === 'agendar' || selecaoId === 'agendar') return listarCategorias(telefone);
    if (texto === 'remarcar' || selecaoId === 'remarcar') return meusHorarios(telefone);
    if (texto === 'cancelar' || selecaoId === 'cancelar') return meusHorarios(telefone);
    if (selecaoId === 'confirmar_pagamento_teste' && dados.pagamento_id) {
      await confirmarPagamentoSimulado(dados.pagamento_id);
      await salvarConversa(telefone, 'inicio', {});
      return;
    }

    const escolha = resolverEscolha(entrada, dados.opcoes);
    if (escolha?.id === 'humano') return handoff(telefone, dados, 'pedido_cliente');
    if (escolha?.id === 'menu') return menuPrincipal(telefone);

    switch (conversa.estado) {
      case 'menu_principal': {
        if (!escolha) return menuPrincipal(telefone);
        if (escolha.id === 'agendar') return listarCategorias(telefone);
        if (escolha.id === 'precos') return listarCategorias(telefone);
        if (escolha.id === 'meus_horarios') return meusHorarios(telefone);
        return menuPrincipal(telefone);
      }
      case 'escolhendo_categoria': {
        if (!escolha?.id.startsWith('cat:')) return listarCategorias(telefone);
        return listarServicos(telefone, escolha.id.slice(4));
      }
      case 'escolhendo_servico': {
        if (!escolha?.id.startsWith('srv:')) return listarServicos(telefone, dados.categoria_id);
        const servico = await buscarServicoCatalogo(escolha.id.slice(4));
        if (!servico) return listarCategorias(telefone);
        if (servico.grade.length) return etapaGradeComprimento(telefone, servico);
        if (servico.ajustes.length) return etapaAjuste(telefone, servico);
        return etapaOpcional(telefone, { servico_id: servico.id, opcionais: [], opcional_idx: 0 });
      }
      case 'escolhendo_comprimento': {
        if (!escolha?.id.startsWith('comp:')) return etapaGradeComprimento(telefone, await buscarServicoCatalogo(dados.servico_id));
        const servico = await buscarServicoCatalogo(dados.servico_id);
        return etapaGradeGramas(telefone, servico, escolha.id.slice(5));
      }
      case 'escolhendo_gramas': {
        if (!escolha?.id.startsWith('gramas:')) {
          const servico = await buscarServicoCatalogo(dados.servico_id);
          return etapaGradeGramas(telefone, servico, dados.grade.comprimento);
        }
        return etapaOpcional(telefone, {
          ...dados, grade: { comprimento: dados.grade.comprimento, gramas: Number(escolha.id.slice(7)) }, opcional_idx: 0,
        });
      }
      case 'escolhendo_ajuste': {
        if (!escolha?.id.startsWith('ajuste:')) return etapaAjuste(telefone, await buscarServicoCatalogo(dados.servico_id));
        return etapaOpcional(telefone, { ...dados, ajuste_id: escolha.id.slice(7), opcional_idx: 0 });
      }
      case 'escolhendo_opcional': {
        const servico = await buscarServicoCatalogo(dados.servico_id);
        const opcional = servico.opcionais[dados.opcional_idx ?? 0];
        if (escolha?.id === 'opcional_sim') {
          if (opcional.ajustes.length) return etapaOpcionalAjuste(telefone, dados);
          const opcionais = [...(dados.opcionais ?? []), opcional.id];
          return etapaOpcional(telefone, { ...dados, opcionais, opcional_idx: (dados.opcional_idx ?? 0) + 1 });
        }
        if (escolha?.id === 'opcional_nao') {
          return etapaOpcional(telefone, { ...dados, opcional_idx: (dados.opcional_idx ?? 0) + 1 });
        }
        return etapaOpcional(telefone, dados);
      }
      case 'escolhendo_opcional_ajuste': {
        if (!escolha?.id.startsWith('opajuste:')) return etapaOpcionalAjuste(telefone, dados);
        const servico = await buscarServicoCatalogo(dados.servico_id);
        const opcional = servico.opcionais[dados.opcional_idx ?? 0];
        const opcionais = [...(dados.opcionais ?? []), { id: opcional.id, ajuste_id: escolha.id.slice(9) }];
        return etapaOpcional(telefone, { ...dados, opcionais, opcional_idx: (dados.opcional_idx ?? 0) + 1 });
      }
      case 'escolhendo_data': {
        if (!escolha?.id.startsWith('data:')) return etapaDatas(telefone, dados);
        return etapaHorarios(telefone, dados, escolha.id.slice(5));
      }
      case 'escolhendo_horario': {
        if (!escolha?.id.startsWith('hora:')) return etapaHorarios(telefone, dados, dados.data);
        return etapaNome(telefone, { ...dados, inicio: escolha.id.slice(5) });
      }
      case 'aguardando_nome': {
        const nome = entrada.texto.trim();
        if (nome.length < 2) {
          await enviarMensagemWhatsApp(telefone, { texto: 'Me diz seu nome completo, por favor?' });
          return;
        }
        return etapaConfirmacao(telefone, { ...dados, nome });
      }
      case 'confirmando': {
        if (escolha?.id === 'confirmar') return concluirAgendamento(telefone, dados);
        return etapaConfirmacao(telefone, dados);
      }
      case 'aguardando_sinal': {
        await enviarMensagemWhatsApp(telefone, {
          texto: modoPagamentos() === 'simulado'
            ? 'Estou aguardando a confirmação do pagamento de teste. Toque no botão "Confirmar pagamento (teste)" ou escreva *menu* para recomeçar.'
            : 'Estou aguardando o Pix cair para confirmar seu horário. Assim que pagar, te aviso aqui 💛',
        });
        return;
      }
      case 'meus_horarios': {
        if (!escolha?.id.startsWith('ag:')) return meusHorarios(telefone);
        return acoesDoAgendamento(telefone, escolha.id.slice(3));
      }
      case 'acao_agendamento': {
        if (escolha?.id === 'acao_cancelar') {
          const r = await cancelarAgendamento({ agendamentoId: dados.agendamento_id, origem: 'whatsapp' });
          await salvarConversa(telefone, 'inicio', {});
          await enviarMensagemWhatsApp(telefone, {
            texto: `Horário cancelado. ${r.destinoSinal === 'credito_proximo_agendamento' ? 'Seu sinal virou crédito para o próximo agendamento 💛' : 'Quando quiser, é só escrever *agendar*.'}`,
          });
          return;
        }
        if (escolha?.id === 'acao_remarcar') {
          const agendamento = await queryUm('select * from agendamentos where id = $1', [dados.agendamento_id]);
          const hoje = dataLocalDe(new Date());
          const opcoes = [];
          for (let i = 0; i < 14 && opcoes.length < 6; i++) {
            const data = somarDias(hoje, i);
            const { horarios } = await horariosDisponiveis({ duracaoMin: agendamento.duracao_min, data, ignorarAgendamentoId: agendamento.id });
            if (horarios.length) opcoes.push({ id: `data:${data}`, titulo: formatarDataExtenso(data), descricao: `${horarios.length} horário(s) livre(s)` });
          }
          opcoes.push(...OPCOES_GLOBAIS);
          await salvarConversa(telefone, 'remarcando_data', { ...dados, opcoes, duracao_min: agendamento.duracao_min });
          await enviarMenu(telefone, { titulo: 'Novo dia', texto: 'Escolha o novo dia:', opcoes });
          return;
        }
        return acoesDoAgendamento(telefone, dados.agendamento_id);
      }
      case 'remarcando_data': {
        if (!escolha?.id.startsWith('data:')) return meusHorarios(telefone);
        const data = escolha.id.slice(5);
        const { horarios } = await horariosDisponiveis({ duracaoMin: dados.duracao_min, data, ignorarAgendamentoId: dados.agendamento_id });
        const opcoes = horarios.slice(0, 10).map((h) => ({ id: `hora:${h.inicio}`, titulo: h.hora }));
        opcoes.push(...OPCOES_GLOBAIS);
        await salvarConversa(telefone, 'remarcando_horario', { ...dados, opcoes, data });
        await enviarMenu(telefone, { titulo: 'Novo horário', texto: `${formatarDataExtenso(data)} — escolha o horário:`, opcoes });
        return;
      }
      case 'remarcando_horario': {
        if (!escolha?.id.startsWith('hora:')) return meusHorarios(telefone);
        await remarcarAgendamento({ agendamentoId: dados.agendamento_id, novoInicio: escolha.id.slice(5) });
        await salvarConversa(telefone, 'inicio', {});
        return; // confirmação sai pela fila de lembretes
      }
      default:
        return menuPrincipal(telefone);
    }
  } catch (err) {
    if (err instanceof ErroApi) {
      await enviarMensagemWhatsApp(telefone, { texto: err.message }).catch(() => {});
      return;
    }
    console.error('[whatsapp] erro ao processar mensagem:', err.message);
    await enviarMensagemWhatsApp(telefone, {
      texto: 'Tive um probleminha aqui. Pode tentar de novo? Se preferir, escreva *falar com a Carol*.',
    }).catch(() => {});
  }
}
