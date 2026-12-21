// Configurador do WhatsApp (Painel da Carol): conexão da instância Evolution
// por QR code, webhook, desconexão e modo teste/produção com trava.
//
// Produção só liga com DOIS requisitos juntos (trava):
//   1) aval de Antonio (configuracoes.whatsapp_producao_aprovado = 'true',
//      ligado no painel com confirmação digitada "APROVO");
//   2) número oficial confirmado (configuracoes.whatsapp_numero_oficial).
// Sem os dois, o modo efetivo fica em teste e NENHUMA mensagem real é enviada
// (server/whatsapp.js só envia quando o modo efetivo é 'producao').
//
// Sem Evolution real (EVOLUTION_API_URL ausente ou WHATSAPP_CONFIG_SIMULADO=1),
// um provedor SIMULADO gera um QR de demonstração e simula
// close -> connecting -> open em poucos segundos, para a tela ser testável de
// ponta a ponta. A simulação é sempre declarada na resposta (simulado: true).
import { query, getConfig, registrarEvento } from './db.js';
import { exigirAdmin } from './auth.js';
import { definirModoWhatsAppCache } from './whatsapp.js';
import { normalizarTelefone, formatarTelefone, ErroApi } from './util.js';

export const EVENTOS_WEBHOOK = ['MESSAGES_UPSERT', 'CONNECTION_UPDATE', 'QRCODE_UPDATED'];
export const CONFIRMACAO_AVAL = 'APROVO';

// --------------------------------------------------------------- funções puras
// Trava de produção a partir das configurações (chave/valor do banco).
export function producaoLiberada(config = {}) {
  const aprovado = String(config.whatsapp_producao_aprovado ?? '') === 'true';
  const numero = normalizarTelefone(config.whatsapp_numero_oficial ?? '');
  return { aprovado, numero_oficial: numero, liberada: aprovado && Boolean(numero) };
}

// Normaliza o QR devolvido pela Evolution ({base64, code, pairingCode}).
export function normalizarQrEvolution(payload = {}) {
  const bruto = payload.base64 ?? payload.qrcode?.base64 ?? null;
  let imagem = null;
  if (bruto) {
    imagem = String(bruto).startsWith('data:') ? String(bruto) : `data:image/png;base64,${bruto}`;
  }
  return {
    imagem,
    codigo: payload.code ?? payload.qrcode?.code ?? null,
    codigo_pareamento: payload.pairingCode ?? payload.qrcode?.pairingCode ?? null,
  };
}

// QR de demonstração (SVG) para o provedor simulado: padrão visual de QR com
// os três marcadores de canto, gerado do texto de teste e ROTULADO como teste.
export function gerarQrTesteSvg(codigoTeste) {
  const texto = String(codigoTeste ?? 'CAROLSOL-TESTE');
  const N = 25;
  const modulo = 10;
  const margem = 20;
  const largura = N * modulo + margem * 2;
  const altura = largura + 34;
  // Pseudo-aleatório determinístico a partir do texto (mesmo texto, mesmo QR).
  let semente = 2166136261;
  for (let i = 0; i < texto.length; i++) {
    semente ^= texto.charCodeAt(i);
    semente = Math.imul(semente, 16777619);
  }
  const proximo = () => {
    semente = Math.imul(semente ^ (semente >>> 15), 2246822507);
    semente ^= semente >>> 13;
    return (semente >>> 0) / 4294967296;
  };
  const noMarcador = (x, y) =>
    (x < 8 && y < 8) || (x >= N - 8 && y < 8) || (x < 8 && y >= N - 8);
  let celulas = '';
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      if (noMarcador(x, y)) continue;
      if (proximo() > 0.52) {
        celulas += `<rect x="${margem + x * modulo}" y="${margem + y * modulo}" width="${modulo}" height="${modulo}"/>`;
      }
    }
  }
  const marcador = (mx, my) =>
    `<rect x="${mx}" y="${my}" width="${7 * modulo}" height="${7 * modulo}" fill="#221713"/>` +
    `<rect x="${mx + modulo}" y="${my + modulo}" width="${5 * modulo}" height="${5 * modulo}" fill="#ffffff"/>` +
    `<rect x="${mx + 2 * modulo}" y="${my + 2 * modulo}" width="${3 * modulo}" height="${3 * modulo}" fill="#221713"/>`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${largura} ${altura}">` +
    `<rect width="${largura}" height="${altura}" fill="#ffffff"/>` +
    `<g fill="#221713">${celulas}</g>` +
    marcador(margem, margem) +
    marcador(margem + (N - 7) * modulo, margem) +
    marcador(margem, margem + (N - 7) * modulo) +
    `<text x="${largura / 2}" y="${largura + 24}" text-anchor="middle" font-family="Arial,sans-serif" font-size="15" font-weight="700" fill="#9c5a3c">QR DE TESTE — não escaneia</text>` +
    `</svg>`;
  return {
    svg,
    imagem: `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`,
    codigo: texto,
  };
}

const ROTULOS_ESTADO = {
  open: 'Conectado',
  connecting: 'Aguardando leitura do QR code',
  close: 'Desconectado',
  nao_configurado: 'Não configurado',
};

// ------------------------------------------------------------------- serviço
export function criarServicoWhatsAppConfig(deps = {}) {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? ((...args) => fetch(...args));
  const agora = deps.agora ?? (() => Date.now());
  const simuladoAtrasoMs = deps.simuladoAtrasoMs ?? 4000;
  const lerConfig = deps.getConfig ?? (() => getConfig(true));
  const gravarConfig = deps.setConfig ?? (async (chave, valor) => {
    await query(
      `insert into configuracoes (chave, valor) values ($1,$2)
       on conflict (chave) do update set valor = excluded.valor, atualizado_em = now()`,
      [chave, String(valor)]);
    await getConfig(true);
  });
  const registrar = deps.registrarEvento ?? ((tipo, referencia, dados) => registrarEvento(tipo, referencia, dados));
  const listarEventos = deps.listarEventos ?? (async () => {
    const r = await query(
      `select tipo, referencia, dados, criado_em from eventos
       where tipo like 'whatsapp\\_%' order by criado_em desc limit 12`);
    return r.rows;
  });
  const sincronizarModo = deps.definirModoCache ?? ((modo) => definirModoWhatsAppCache(modo));

  // Estado do provedor simulado (memória do processo; reinicia com o servidor).
  const sim = {
    estado: 'close',
    conectarEm: 0,
    qrCodigo: null,
    conectadoRegistrado: false,
    webhookConfigurado: false,
  };
  let ultimoEstadoReal = null;

  const envs = () => ({
    url: String(env.EVOLUTION_API_URL ?? '').replace(/\/$/, ''),
    chave: String(env.EVOLUTION_API_KEY ?? ''),
    instancia: String(env.EVOLUTION_INSTANCE ?? ''),
  });
  const faltandoEnvs = () => {
    const e = envs();
    const faltando = [];
    if (!e.url) faltando.push('EVOLUTION_API_URL');
    if (!e.chave) faltando.push('EVOLUTION_API_KEY');
    if (!e.instancia) faltando.push('EVOLUTION_INSTANCE');
    return faltando;
  };
  const evolutionConfigurada = () => faltandoEnvs().length === 0;
  const simuladoAtivo = () => String(env.WHATSAPP_CONFIG_SIMULADO ?? '') === '1' || !envs().url;
  const urlWebhook = () =>
    `${String(env.APP_URL || 'https://novo.carolsol.com.br').replace(/\/$/, '')}/webhook/whatsapp`;

  async function configAtual() {
    try {
      return await lerConfig();
    } catch {
      return {};
    }
  }

  // Modo efetivo: configuração do painel manda; sem ela, vale a env.
  // Produção sem a trava completa NUNCA é efetiva (cai para teste).
  function modoEfetivo(config) {
    const doBanco = config.whatsapp_modo;
    const daEnv = env.WHATSAPP_MODE === 'producao' || env.WHATSAPP_MODE === 'teste'
      ? env.WHATSAPP_MODE
      : 'desligado';
    let modo = ['teste', 'producao', 'desligado'].includes(doBanco) ? doBanco : daEnv;
    if (modo === 'producao' && !producaoLiberada(config).liberada) modo = 'teste';
    return modo;
  }

  async function eventosRecentes() {
    try {
      return await listarEventos();
    } catch {
      return [];
    }
  }

  async function evoFetch(metodo, caminho, corpo = null) {
    const e = envs();
    const resposta = await fetchImpl(`${e.url}${caminho}`, {
      method: metodo,
      headers: { apikey: e.chave, 'Content-Type': 'application/json' },
      body: corpo == null ? undefined : JSON.stringify(corpo),
    });
    const dados = await resposta.json().catch(() => ({}));
    if (!resposta.ok) {
      const detalhe = dados?.message ?? dados?.error ?? `HTTP ${resposta.status}`;
      throw new ErroApi(`A Evolution respondeu com erro (${detalhe}). Confira a instância e tente de novo.`, 502);
    }
    return dados;
  }

  function numeroDoJid(jid) {
    if (!jid) return null;
    return normalizarTelefone(String(jid).split('@')[0].replace(/\D/g, '')) ??
      (String(jid).split('@')[0].replace(/\D/g, '') || null);
  }

  async function estadoReal() {
    const e = envs();
    let estado = 'close';
    let numero = null;
    const instancias = await evoFetch('GET', '/instance/fetchInstances').catch(() => []);
    const lista = Array.isArray(instancias) ? instancias : instancias?.instances ?? [];
    const minha = lista.find((i) =>
      (i.name ?? i.instanceName ?? i.instance?.instanceName) === e.instancia);
    if (minha) {
      const bruto = minha.connectionStatus ?? minha.status ?? minha.instance?.state ?? minha.state;
      if (['open', 'connecting', 'close'].includes(bruto)) estado = bruto;
      numero = numeroDoJid(minha.ownerJid ?? minha.owner ?? minha.instance?.ownerJid);
    }
    const conexao = await evoFetch('GET', `/instance/connectionState/${e.instancia}`).catch(() => null);
    const estadoConexao = conexao?.instance?.state ?? conexao?.state;
    if (['open', 'connecting', 'close'].includes(estadoConexao)) estado = estadoConexao;
    if (estado !== 'open') numero = null;
    return { estado, numero, instanciaExiste: Boolean(minha) };
  }

  async function webhookReal() {
    const e = envs();
    const dados = await evoFetch('GET', `/webhook/find/${e.instancia}`).catch(() => null);
    if (!dados) return { configurado: false, url: null, eventos: [] };
    const url = dados.url ?? dados.webhook?.url ?? null;
    const eventos = dados.events ?? dados.webhook?.events ?? [];
    const ativo = (dados.enabled ?? dados.webhook?.enabled ?? true) !== false;
    return {
      configurado: ativo && url === urlWebhook(),
      url,
      eventos: Array.isArray(eventos) ? eventos : [],
    };
  }

  function estadoSimuladoAtual() {
    if (sim.estado === 'connecting' && agora() - sim.conectarEm >= simuladoAtrasoMs) {
      sim.estado = 'open';
    }
    return sim.estado;
  }

  async function status() {
    const config = await configAtual();
    const trava = producaoLiberada(config);
    const modo = modoEfetivo(config);
    const simulado = simuladoAtivo();
    const configurado = evolutionConfigurada();
    const base = {
      configurado,
      simulado,
      instancia: envs().instancia || null,
      modo,
      modo_rotulo: modo === 'producao' ? 'Produção' : modo === 'teste' ? 'Teste' : 'Desligado',
      producao_aprovado: trava.aprovado,
      numero_oficial: trava.numero_oficial,
      numero_oficial_formatado: trava.numero_oficial ? formatarTelefone(trava.numero_oficial) : null,
      pode_producao: trava.liberada,
      envs: {
        EVOLUTION_API_URL: Boolean(envs().url),
        EVOLUTION_API_KEY: Boolean(envs().chave),
        EVOLUTION_INSTANCE: Boolean(envs().instancia),
      },
      faltando: faltandoEnvs(),
      webhook_esperado: urlWebhook(),
      eventos: await eventosRecentes(),
    };

    if (simulado) {
      const estado = estadoSimuladoAtual();
      if (estado === 'open' && !sim.conectadoRegistrado) {
        sim.conectadoRegistrado = true;
        await registrar('whatsapp_conectado', envs().instancia || 'simulado', {
          simulado: true, numero: trava.numero_oficial ?? numeroDoJid(env.WHATSAPP_OFICIAL) ?? '5514998373935',
        }).catch(() => {});
        base.eventos = await eventosRecentes();
      }
      const numero = estado === 'open'
        ? (trava.numero_oficial ?? numeroDoJid(env.WHATSAPP_OFICIAL) ?? '5514998373935')
        : null;
      return {
        ...base,
        estado,
        estado_rotulo: ROTULOS_ESTADO[estado],
        numero_conectado: numero,
        numero_conectado_formatado: numero ? formatarTelefone(numero) : null,
        webhook: {
          configurado: sim.webhookConfigurado,
          url: sim.webhookConfigurado ? urlWebhook() : null,
          eventos: sim.webhookConfigurado ? EVENTOS_WEBHOOK : [],
          simulado: true,
        },
        qr: estado === 'connecting' && sim.qrCodigo ? gerarQrTesteSvg(sim.qrCodigo) : null,
        instrucao: configurado
          ? 'Modo simulado ligado (WHATSAPP_CONFIG_SIMULADO=1): o QR é de demonstração e nenhuma mensagem real é enviada.'
          : `Evolution real ainda não configurada neste servidor (falta: ${base.faltando.join(', ')}). ` +
            'Enquanto isso, o QR abaixo é de demonstração (simulado) e nenhuma mensagem real é enviada. ' +
            'Para conectar de verdade, configure as variáveis da Evolution no servidor.',
      };
    }

    if (!configurado) {
      return {
        ...base,
        estado: 'nao_configurado',
        estado_rotulo: ROTULOS_ESTADO.nao_configurado,
        numero_conectado: null,
        numero_conectado_formatado: null,
        webhook: { configurado: false, url: null, eventos: [] },
        qr: null,
        instrucao: `Falta configurar no servidor: ${base.faltando.join(', ')}. ` +
          'Depois de configurar, volte aqui e toque em "Conectar com QR code".',
      };
    }

    const real = await estadoReal().catch((err) => ({ estado: 'close', numero: null, erro: err.message }));
    const webhook = await webhookReal();
    if (ultimoEstadoReal && ultimoEstadoReal !== real.estado) {
      if (real.estado === 'open') {
        await registrar('whatsapp_conectado', envs().instancia, { numero: real.numero }).catch(() => {});
      } else if (ultimoEstadoReal === 'open') {
        await registrar('whatsapp_desconectado', envs().instancia, { estado: real.estado }).catch(() => {});
      }
      base.eventos = await eventosRecentes();
    }
    ultimoEstadoReal = real.estado;
    return {
      ...base,
      estado: real.estado,
      estado_rotulo: ROTULOS_ESTADO[real.estado],
      numero_conectado: real.numero,
      numero_conectado_formatado: real.numero ? formatarTelefone(real.numero) : null,
      webhook,
      qr: null,
      instrucao: real.erro ?? null,
    };
  }

  async function conectar() {
    const config = await configAtual();
    if (simuladoAtivo()) {
      sim.estado = 'connecting';
      sim.conectarEm = agora();
      sim.conectadoRegistrado = false;
      sim.qrCodigo = `CAROLSOL-TESTE-${new Date(agora()).toISOString()}`;
      sim.webhookConfigurado = true;
      await registrar('whatsapp_webhook_configurado', envs().instancia || 'simulado', {
        simulado: true, url: urlWebhook(), eventos: EVENTOS_WEBHOOK,
      }).catch(() => {});
      await registrar('whatsapp_qr_gerado', envs().instancia || 'simulado', { simulado: true }).catch(() => {});
      return {
        ok: true,
        simulado: true,
        estado: 'connecting',
        estado_rotulo: ROTULOS_ESTADO.connecting,
        qr: gerarQrTesteSvg(sim.qrCodigo),
        webhook: { configurado: true, url: urlWebhook(), eventos: EVENTOS_WEBHOOK, simulado: true },
        mensagem: 'QR de demonstração gerado. Em poucos segundos a conexão simulada fica "Conectado".',
      };
    }
    if (!evolutionConfigurada()) {
      throw new ErroApi(
        `Evolution não configurada neste servidor (falta: ${faltandoEnvs().join(', ')}). ` +
        'Configure as variáveis da Evolution e tente de novo.');
    }
    const e = envs();
    const real = await estadoReal();
    if (!real.instanciaExiste) {
      await evoFetch('POST', '/instance/create', {
        instanceName: e.instancia,
        integration: 'WHATSAPP-BAILEYS',
        qrcode: true,
      });
    }
    await evoFetch('POST', `/webhook/set/${e.instancia}`, {
      webhook: {
        enabled: true,
        url: urlWebhook(),
        webhookByEvents: false,
        webhookBase64: false,
        events: EVENTOS_WEBHOOK,
      },
    });
    await registrar('whatsapp_webhook_configurado', e.instancia, {
      url: urlWebhook(), eventos: EVENTOS_WEBHOOK,
    }).catch(() => {});
    const conexao = await evoFetch('GET', `/instance/connect/${e.instancia}`);
    const qr = normalizarQrEvolution(conexao);
    await registrar('whatsapp_qr_gerado', e.instancia, { tem_imagem: Boolean(qr.imagem) }).catch(() => {});
    void config;
    return {
      ok: true,
      simulado: false,
      estado: 'connecting',
      estado_rotulo: ROTULOS_ESTADO.connecting,
      qr,
      webhook: { configurado: true, url: urlWebhook(), eventos: EVENTOS_WEBHOOK },
      mensagem: 'QR code gerado. Aponte o celular da Carol para o código.',
    };
  }

  async function desconectar() {
    if (simuladoAtivo()) {
      sim.estado = 'close';
      sim.qrCodigo = null;
      sim.conectadoRegistrado = false;
      await registrar('whatsapp_desconectado', envs().instancia || 'simulado', { simulado: true }).catch(() => {});
      return { ok: true, simulado: true, estado: 'close', estado_rotulo: ROTULOS_ESTADO.close };
    }
    if (!evolutionConfigurada()) {
      throw new ErroApi(`Evolution não configurada neste servidor (falta: ${faltandoEnvs().join(', ')}).`);
    }
    await evoFetch('DELETE', `/instance/logout/${envs().instancia}`);
    ultimoEstadoReal = 'close';
    await registrar('whatsapp_desconectado', envs().instancia, {}).catch(() => {});
    return { ok: true, simulado: false, estado: 'close', estado_rotulo: ROTULOS_ESTADO.close };
  }

  async function alterarModo(novoModo) {
    const modo = String(novoModo ?? '').trim().toLowerCase();
    if (!['teste', 'producao'].includes(modo)) {
      throw new ErroApi('Modo inválido. Escolha "teste" ou "producao".');
    }
    const config = await configAtual();
    const trava = producaoLiberada(config);
    if (modo === 'producao' && !trava.liberada) {
      const faltas = [];
      if (!trava.aprovado) faltas.push('o aval de Antonio (interruptor abaixo, com confirmação digitada)');
      if (!trava.numero_oficial) faltas.push('o número oficial confirmado da Carol');
      throw new ErroApi(
        `Produção bloqueada pela trava de segurança: falta ${faltas.join(' e ')}. ` +
        'Enquanto isso, o WhatsApp continua em modo teste e nenhuma mensagem real é enviada.', 403);
    }
    const de = modoEfetivo(config);
    await gravarConfig('whatsapp_modo', modo);
    sincronizarModo(modo);
    await registrar('whatsapp_modo_alterado', envs().instancia || null, { de, para: modo }).catch(() => {});
    return {
      ok: true,
      modo,
      modo_rotulo: modo === 'producao' ? 'Produção' : 'Teste',
      mensagem: modo === 'producao'
        ? 'Modo produção ligado: as mensagens passam a ser enviadas de verdade pelo número conectado.'
        : 'Modo teste ligado: nenhuma mensagem real é enviada; tudo fica registrado como simulado.',
    };
  }

  async function salvarNumeroOficial(numeroBruto) {
    const numero = normalizarTelefone(numeroBruto ?? '');
    if (!numero) {
      throw new ErroApi('Número inválido. Informe o WhatsApp oficial da Carol com DDD (ex.: (14) 99837-3935).');
    }
    await gravarConfig('whatsapp_numero_oficial', numero);
    await registrar('whatsapp_numero_oficial', numero, { numero }).catch(() => {});
    const config = await configAtual();
    return {
      ok: true,
      numero_oficial: numero,
      numero_oficial_formatado: formatarTelefone(numero),
      pode_producao: producaoLiberada({ ...config, whatsapp_numero_oficial: numero }).liberada,
    };
  }

  async function definirAprovacaoProducao({ aprovado, confirmacao } = {}) {
    const ligar = aprovado === true;
    if (ligar && String(confirmacao ?? '').trim().toUpperCase() !== CONFIRMACAO_AVAL) {
      throw new ErroApi(
        `Para ligar o aval de produção, digite ${CONFIRMACAO_AVAL} no campo de confirmação. ` +
        'Esse aval é só de Antonio: sem ele, o WhatsApp nunca envia mensagem real.');
    }
    const modoAntes = (await configAtual()).whatsapp_modo;
    await gravarConfig('whatsapp_producao_aprovado', ligar ? 'true' : 'false');
    await registrar('whatsapp_producao_aprovado', envs().instancia || null, { aprovado: ligar }).catch(() => {});
    let modo = modoEfetivo(await configAtual());
    if (!ligar && modoAntes === 'producao') {
      // Revogar o aval derruba a produção na hora (volta para teste).
      await gravarConfig('whatsapp_modo', 'teste');
      sincronizarModo('teste');
      await registrar('whatsapp_modo_alterado', envs().instancia || null, {
        de: 'producao', para: 'teste', motivo: 'aval_revogado',
      }).catch(() => {});
      modo = 'teste';
    }
    const trava = producaoLiberada(await configAtual());
    return {
      ok: true,
      producao_aprovado: ligar,
      pode_producao: trava.liberada,
      modo,
      mensagem: ligar
        ? 'Aval de produção ligado. Com o número oficial confirmado, já é possível ligar o modo produção.'
        : 'Aval de produção desligado. O WhatsApp fica em modo teste e nenhuma mensagem real é enviada.',
    };
  }

  return { status, conectar, desconectar, alterarModo, salvarNumeroOficial, definirAprovacaoProducao };
}

// ---------------------------------------------------------- rotas do painel
const servicoPadrao = criarServicoWhatsAppConfig();

export async function adminWhatsAppStatus(req) {
  await exigirAdmin(req);
  return servicoPadrao.status();
}

export async function adminWhatsAppConectar(req) {
  await exigirAdmin(req);
  return servicoPadrao.conectar();
}

export async function adminWhatsAppDesconectar(req) {
  await exigirAdmin(req);
  return servicoPadrao.desconectar();
}

export async function adminWhatsAppModo(req, corpo = {}) {
  await exigirAdmin(req);
  return servicoPadrao.alterarModo(corpo.modo);
}

export async function adminWhatsAppNumeroOficial(req, corpo = {}) {
  await exigirAdmin(req);
  return servicoPadrao.salvarNumeroOficial(corpo.numero);
}

export async function adminWhatsAppProducaoAprovado(req, corpo = {}) {
  await exigirAdmin(req);
  return servicoPadrao.definirAprovacaoProducao(corpo);
}
