// Configurador WhatsApp (QR code Evolution): serviço com dependências
// injetadas (memória), sem banco e sem Evolution real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  criarServicoWhatsAppConfig, producaoLiberada, normalizarQrEvolution, gerarQrTesteSvg,
} from '../server/whatsapp-config.js';

function memoria() {
  const config = {};
  const eventos = [];
  return {
    config,
    eventos,
    deps: {
      getConfig: async () => ({ ...config }),
      setConfig: async (chave, valor) => { config[chave] = String(valor); },
      registrarEvento: async (tipo, referencia, dados) => {
        eventos.push({ tipo, referencia, dados, criado_em: new Date().toISOString() });
      },
      listarEventos: async () => [...eventos].reverse().slice(0, 12),
      definirModoCache: () => {},
    },
  };
}

test('status sem envs da Evolution: não configurado, com instrução e simulação declarada', async () => {
  const m = memoria();
  const servico = criarServicoWhatsAppConfig({ env: { WHATSAPP_MODE: 'teste' }, ...m.deps });
  const st = await servico.status();
  assert.equal(st.configurado, false);
  assert.equal(st.simulado, true);
  assert.equal(st.estado, 'close');
  assert.deepEqual(st.faltando, ['EVOLUTION_API_URL', 'EVOLUTION_API_KEY', 'EVOLUTION_INSTANCE']);
  assert.match(st.instrucao, /EVOLUTION_API_URL/);
  assert.equal(st.modo, 'teste');
  assert.equal(st.pode_producao, false);
  assert.equal(st.envs.EVOLUTION_API_KEY, false);
});

test('fluxo simulado: conectar gera QR de teste, depois open com número e eventos', async () => {
  const m = memoria();
  let agora = 1_000_000;
  const servico = criarServicoWhatsAppConfig({
    env: { WHATSAPP_MODE: 'teste' },
    agora: () => agora,
    simuladoAtrasoMs: 3000,
    ...m.deps,
  });
  const conexao = await servico.conectar();
  assert.equal(conexao.simulado, true);
  assert.equal(conexao.estado, 'connecting');
  assert.ok(conexao.qr.imagem.startsWith('data:image/svg+xml;base64,'));
  assert.match(Buffer.from(conexao.qr.imagem.split(',')[1], 'base64').toString('utf8'), /QR DE TESTE/);

  let st = await servico.status();
  assert.equal(st.estado, 'connecting');
  assert.ok(st.qr.imagem);

  agora += 3001; // passa o tempo simulado de leitura
  st = await servico.status();
  assert.equal(st.estado, 'open');
  assert.equal(st.estado_rotulo, 'Conectado');
  assert.ok(st.numero_conectado);
  assert.equal(st.webhook.configurado, true);

  const tipos = m.eventos.map((e) => e.tipo);
  assert.ok(tipos.includes('whatsapp_qr_gerado'));
  assert.ok(tipos.includes('whatsapp_webhook_configurado'));
  assert.ok(tipos.includes('whatsapp_conectado'));
});

test('desconectar simulado volta para close e registra evento', async () => {
  const m = memoria();
  let agora = 0;
  const servico = criarServicoWhatsAppConfig({
    env: {}, agora: () => agora, simuladoAtrasoMs: 10, ...m.deps,
  });
  await servico.conectar();
  agora += 20;
  assert.equal((await servico.status()).estado, 'open');
  const r = await servico.desconectar();
  assert.equal(r.estado, 'close');
  assert.equal((await servico.status()).estado, 'close');
  assert.ok(m.eventos.some((e) => e.tipo === 'whatsapp_desconectado'));
});

test('trava de produção: recusa sem aval e sem número; aceita com os dois', async () => {
  const m = memoria();
  const servico = criarServicoWhatsAppConfig({ env: { WHATSAPP_MODE: 'teste' }, ...m.deps });

  await assert.rejects(servico.alterarModo('producao'), /Produção bloqueada pela trava/);
  assert.equal(m.config.whatsapp_modo, undefined);

  // Só o número, sem aval: continua recusando.
  await servico.salvarNumeroOficial('(14) 99837-3935');
  assert.equal(m.config.whatsapp_numero_oficial, '5514998373935');
  await assert.rejects(servico.alterarModo('producao'), /aval de Antonio/);

  // Aval sem confirmação digitada: recusa.
  await assert.rejects(
    servico.definirAprovacaoProducao({ aprovado: true, confirmacao: 'sim' }),
    /digite APROVO/);
  assert.notEqual(m.config.whatsapp_producao_aprovado, 'true');

  // Aval com confirmação: libera e a produção liga.
  const aval = await servico.definirAprovacaoProducao({ aprovado: true, confirmacao: 'APROVO' });
  assert.equal(aval.pode_producao, true);
  const modo = await servico.alterarModo('producao');
  assert.equal(modo.modo, 'producao');
  assert.equal(m.config.whatsapp_modo, 'producao');
  assert.ok(m.eventos.some((e) => e.tipo === 'whatsapp_modo_alterado' && e.dados.para === 'producao'));

  // Revogar o aval derruba a produção para teste na hora.
  await servico.definirAprovacaoProducao({ aprovado: false });
  assert.equal(m.config.whatsapp_modo, 'teste');
  assert.equal((await servico.status()).modo, 'teste');
});

test('número oficial inválido é recusado', async () => {
  const m = memoria();
  const servico = criarServicoWhatsAppConfig({ env: {}, ...m.deps });
  await assert.rejects(servico.salvarNumeroOficial('123'), /Número inválido/);
});

test('producaoLiberada exige aval + número válido', () => {
  assert.equal(producaoLiberada({}).liberada, false);
  assert.equal(producaoLiberada({ whatsapp_producao_aprovado: 'true' }).liberada, false);
  assert.equal(producaoLiberada({ whatsapp_numero_oficial: '5514998373935' }).liberada, false);
  assert.equal(
    producaoLiberada({ whatsapp_producao_aprovado: 'true', whatsapp_numero_oficial: '(14) 99837-3935' }).liberada,
    true);
});

test('normalizarQrEvolution aceita base64 cru e data URI', () => {
  assert.equal(normalizarQrEvolution({ base64: 'abc' }).imagem, 'data:image/png;base64,abc');
  assert.equal(normalizarQrEvolution({ base64: 'data:image/png;base64,xyz' }).imagem, 'data:image/png;base64,xyz');
  assert.equal(normalizarQrEvolution({}).imagem, null);
});

test('gerarQrTesteSvg é determinístico e rotulado', () => {
  const a = gerarQrTesteSvg('CAROLSOL-TESTE-1');
  const b = gerarQrTesteSvg('CAROLSOL-TESTE-1');
  assert.equal(a.imagem, b.imagem);
  assert.match(a.svg, /QR DE TESTE/);
});

test('Evolution real (fetch simulado): conectar cria instância, webhook e QR', async () => {
  const m = memoria();
  const chamadas = [];
  const fetchImpl = async (url, opcoes = {}) => {
    chamadas.push(`${opcoes.method ?? 'GET'} ${url}`);
    const responder = (corpo) => ({ ok: true, status: 200, json: async () => corpo });
    if (url.endsWith('/instance/fetchInstances')) return responder([]);
    if (url.endsWith('/instance/create')) return responder({ instance: { instanceName: 'carolsol' } });
    if (url.includes('/webhook/set/')) return responder({ ok: true });
    if (url.includes('/instance/connect/')) return responder({ base64: 'iVBORw0KGgo=', code: '2@teste' });
    if (url.includes('/instance/connectionState/')) return responder({ instance: { state: 'connecting' } });
    if (url.includes('/webhook/find/')) {
      return responder({ enabled: true, url: 'https://novo.carolsol.com.br/webhook/whatsapp', events: ['MESSAGES_UPSERT'] });
    }
    return responder({});
  };
  const servico = criarServicoWhatsAppConfig({
    env: {
      WHATSAPP_MODE: 'teste',
      EVOLUTION_API_URL: 'https://evolution.exemplo.com',
      EVOLUTION_API_KEY: 'chave-de-teste',
      EVOLUTION_INSTANCE: 'carolsol',
      APP_URL: 'https://novo.carolsol.com.br',
    },
    fetchImpl,
    ...m.deps,
  });
  const r = await servico.conectar();
  assert.equal(r.simulado, false);
  assert.equal(r.qr.imagem, 'data:image/png;base64,iVBORw0KGgo=');
  assert.ok(chamadas.some((c) => c.startsWith('POST') && c.endsWith('/instance/create')));
  assert.ok(chamadas.some((c) => c.includes('/webhook/set/carolsol')));
  assert.ok(chamadas.some((c) => c.includes('/instance/connect/carolsol')));
  assert.ok(m.eventos.some((e) => e.tipo === 'whatsapp_webhook_configurado'));
  assert.ok(m.eventos.some((e) => e.tipo === 'whatsapp_qr_gerado'));

  const st = await servico.status();
  assert.equal(st.configurado, true);
  assert.equal(st.simulado, false);
  assert.equal(st.webhook.configurado, true);
  // A chave da Evolution nunca aparece na resposta.
  assert.ok(!JSON.stringify(st).includes('chave-de-teste'));
});
