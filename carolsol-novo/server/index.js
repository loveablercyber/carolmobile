// Servidor HTTP CarolSol Novo (Fase 1): API pública, API admin, webhooks,
// arquivos estáticos de public/ e fotos de UPLOAD_DIR. Sem dependências além de `pg`.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { query, queryUm, getConfig, dbOk, fecharPool } from './db.js';
import { buscarCatalogo, validarSelecao, buscarServico } from './catalogo.js';
import {
  horariosDisponiveis, criarAgendamento, remarcarAgendamento, cancelarAgendamento,
} from './agenda.js';
import { criarPixSinal, confirmarPagamentoSimulado, processarWebhookSumUp, modoPagamentos } from './pagamentos.js';
import {
  gerarCodigoAcesso, verificarCodigoAcesso, criarSessaoCliente, exigirCliente,
  cookieApagar, validarTokenRedefinicaoAdmin, redefinirSenhaAdminComToken,
} from './auth.js';
import { processarWebhookWhatsApp, enviarMensagemWhatsApp, modoWhatsApp, carregarModoWhatsApp } from './whatsapp.js';
import {
  adminWhatsAppStatus, adminWhatsAppConectar, adminWhatsAppDesconectar,
  adminWhatsAppModo, adminWhatsAppNumeroOficial, adminWhatsAppProducaoAprovado,
} from './whatsapp-config.js';
import { iniciarWorkerLembretes, pararWorkerLembretes } from './lembretes.js';
import * as admin from './admin.js';
import * as loja from './loja.js';
import * as cursos from './cursos.js';
import * as elo from './elo.js';
import * as receita from './receita.js';
import { ErroApi } from './util.js';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const PUBLIC_DIR = join(RAIZ, 'public');
const UPLOAD_DIR = process.env.UPLOAD_DIR || '/data/uploads';
const PORTA = Number(process.env.PORT) || 3000;
const CORPO_MAX = 7 * 1024 * 1024; // fotos base64 de até 5 MB

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

// ------------------------------------------------------------------- helpers
function responderJson(res, status, corpo, cabecalhos = {}) {
  const texto = JSON.stringify(corpo);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...cabecalhos });
  res.end(texto);
}

async function lerCorpo(req) {
  const partes = [];
  let tamanho = 0;
  for await (const parte of req) {
    tamanho += parte.length;
    if (tamanho > CORPO_MAX) throw new ErroApi('Envio muito grande.', 413);
    partes.push(parte);
  }
  if (!partes.length) return {};
  try {
    return JSON.parse(Buffer.concat(partes).toString('utf8'));
  } catch {
    throw new ErroApi('Corpo da requisição inválido (JSON esperado).');
  }
}

async function servirArquivo(res, caminhoAbsoluto) {
  const info = await stat(caminhoAbsoluto).catch(() => null);
  if (!info?.isFile()) return false;
  const conteudo = await readFile(caminhoAbsoluto);
  res.writeHead(200, {
    'Content-Type': MIME[extname(caminhoAbsoluto).toLowerCase()] ?? 'application/octet-stream',
    'Cache-Control': caminhoAbsoluto.endsWith('.html') ? 'no-cache' : 'public, max-age=3600',
  });
  res.end(conteudo);
  return true;
}

async function servirEstatico(req, res, url) {
  let caminho = decodeURIComponent(url.pathname);
  if (caminho.startsWith('/uploads/')) {
    const nome = normalize(caminho.slice('/uploads/'.length)).replace(/^(\.\.[/\\])+/, '');
    return servirArquivo(res, join(UPLOAD_DIR, nome));
  }
  if (caminho === '/') caminho = '/index.html';
  if (!extname(caminho)) caminho = `${caminho}.html`; // /agendar -> agendar.html
  const seguro = normalize(caminho).replace(/^(\.\.[/\\])+/, '');
  return servirArquivo(res, join(PUBLIC_DIR, seguro));
}

// -------------------------------------------------------------------- rotas
const rotas = [];
function rota(metodo, padrao, handler) {
  const nomes = [];
  const regex = new RegExp('^' + padrao.replace(/:[^/]+/g, (m) => { nomes.push(m.slice(1)); return '([^/]+)'; }) + '$');
  rotas.push({ metodo, regex, nomes, handler });
}

// Saúde
rota('GET', '/healthz', async (req, res) => {
  const ok = await dbOk();
  responderJson(res, ok ? 200 : 503, { ok, db: ok });
});

// Configuração pública (número oficial, modos) — usada pelo front
rota('GET', '/api/config-publica', async (req, res) => {
  responderJson(res, 200, {
    whatsapp_oficial: process.env.WHATSAPP_OFICIAL || '5514998373935',
    pagamentos_modo: process.env.PAYMENTS_MODE || 'simulado',
    whatsapp_modo: process.env.WHATSAPP_MODE || 'teste',
    ambiente_teste: (process.env.PAYMENTS_MODE || 'simulado') !== 'sumup',
  });
});

// Catálogo e horários
rota('GET', '/api/catalogo', async (req, res, params, url) => {
  const canal = url.searchParams.get('canal') === 'whatsapp' ? 'whatsapp' : 'site';
  responderJson(res, 200, await buscarCatalogo(canal));
});

rota('GET', '/api/horarios', async (req, res, params, url) => {
  const servicoId = url.searchParams.get('servico_id');
  const data = url.searchParams.get('data');
  let duracao = Number(url.searchParams.get('duracao_min'));
  if (!data) throw new ErroApi('Informe a data.');
  if (servicoId && !duracao) {
    const servico = await buscarServico(servicoId);
    if (!servico) throw new ErroApi('Serviço não encontrado.', 404);
    const config = await getConfig();
    if (servico.precisa_avaliacao) {
      duracao = Number(config.avaliacao_duracao_min) || 15;
    } else if (url.searchParams.get('comprimento') || url.searchParams.get('ajuste_id')) {
      const selecao = await validarSelecao(servicoId, {
        grade: url.searchParams.get('comprimento')
          ? { comprimento: url.searchParams.get('comprimento'), gramas: Number(url.searchParams.get('gramas')) }
          : null,
        ajuste_id: url.searchParams.get('ajuste_id') || null,
        opcionais: (url.searchParams.get('opcionais') ?? '').split(',').filter(Boolean),
      });
      duracao = selecao.calculo.duracaoMin;
    } else {
      duracao = servico.duracao_min;
    }
  }
  if (!duracao) throw new ErroApi('Informe a duração ou o serviço.');
  responderJson(res, 200, await horariosDisponiveis({ duracaoMin: duracao, data }));
});

// Cotação ao vivo (preço/tempo calculados no servidor)
rota('POST', '/api/cotacao', async (req, res) => {
  const corpo = await lerCorpo(req);
  const selecao = await validarSelecao(corpo.servico_id, {
    grade: corpo.grade ?? null, ajuste_id: corpo.ajuste_id ?? null, opcionais: corpo.opcionais ?? [],
  });
  // Etapa 4: com telefone, mostra benefícios disponíveis e o total com o
  // benefício escolhido (prévia — nada é consumido na cotação).
  let beneficios = null;
  let comBeneficio = null;
  if (corpo.telefone && !selecao.servico.precisa_avaliacao) {
    beneficios = await receita.beneficiosParaCotacao(corpo.telefone, corpo.servico_id).catch(() => null);
    if (beneficios) {
      const { aplicarBeneficio } = await import('./receita-precos.js');
      const escolha = corpo.beneficio ?? 'auto';
      let tipo = null;
      if (escolha !== 'nenhum') {
        if (escolha === 'assinatura' && beneficios.assinatura?.credito?.restantes > 0) tipo = 'assinatura_credito';
        else if (escolha === 'pacote' && beneficios.pacote?.restantes > 0) tipo = 'pacote';
        else if (escolha === 'auto' && beneficios.assinatura?.credito?.restantes > 0) tipo = 'assinatura_credito';
        else if (escolha === 'auto' && beneficios.pacote?.restantes > 0) tipo = 'pacote';
        else if (beneficios.assinatura?.vigente && beneficios.assinatura.desconto_extras_pct > 0) tipo = 'assinatura_desconto';
      }
      const aplicado = aplicarBeneficio(selecao.calculo, {
        tipo: tipo === 'assinatura_desconto' ? null : tipo,
        descontoExtrasPct: beneficios.assinatura?.vigente ? beneficios.assinatura.desconto_extras_pct : 0,
      });
      comBeneficio = {
        tipo, total: aplicado.totalPagar, componentes: aplicado.componentes,
        sem_sinal: aplicado.semSinal,
      };
    }
  }
  responderJson(res, 200, {
    preco_total: selecao.calculo.precoTotal,
    duracao_min: selecao.calculo.duracaoMin,
    detalhe_base: selecao.calculo.detalheBase,
    opcionais: selecao.calculo.itensOpcionais,
    sinal: selecao.sinal,
    precisa_avaliacao: selecao.servico.precisa_avaliacao,
    beneficios,
    com_beneficio: comBeneficio,
  });
});

// Agendamento
rota('POST', '/api/agendamentos', async (req, res) => {
  const corpo = await lerCorpo(req);
  const resultado = await criarAgendamento({
    nome: corpo.nome, telefone: corpo.telefone, servicoId: corpo.servico_id,
    grade: corpo.grade ?? null, ajusteId: corpo.ajuste_id ?? null,
    opcionais: corpo.opcionais ?? [], inicio: corpo.inicio, canal: 'site',
    liberacaoToken: corpo.liberacao ?? null,
    beneficio: ['auto', 'assinatura', 'pacote', 'nenhum'].includes(corpo.beneficio) ? corpo.beneficio : 'auto',
  });
  responderJson(res, 201, {
    agendamento: resultado.agendamento, tipo: resultado.tipo,
    beneficio: resultado.beneficio ?? null,
    ambiente_teste: modoPagamentos() === 'simulado',
  });
});

// Pagamentos
rota('POST', '/api/pagamentos/sinal', async (req, res) => {
  const corpo = await lerCorpo(req);
  responderJson(res, 200, await criarPixSinal(corpo.agendamento_id));
});

rota('POST', '/api/pagamentos/confirmar-teste', async (req, res) => {
  const corpo = await lerCorpo(req);
  const r = await confirmarPagamentoSimulado(corpo.pagamento_id);
  responderJson(res, 200, { ok: true, agendamento: r.agendamento ?? null, ja_pago: r.ja_pago ?? false });
});

// Área da cliente
rota('POST', '/api/cliente/codigo', async (req, res) => {
  const corpo = await lerCorpo(req);
  const { telefone, codigo } = await gerarCodigoAcesso(corpo.telefone);
  const envio = await enviarMensagemWhatsApp(telefone, {
    texto: `Seu código de acesso à área da cliente Carol Sol é: *${codigo}*\n\nEle vale por 10 minutos. Não compartilhe com ninguém 💛`,
    referencia: 'codigo_acesso',
  }).catch(() => ({ simulado: true }));
  const resposta = { ok: true, mensagem: 'Código enviado para o seu WhatsApp.' };
  if (modoWhatsApp() !== 'producao') resposta.codigo_teste = codigo;
  if (envio.simulado && modoWhatsApp() === 'producao') resposta.mensagem = 'Não conseguimos enviar agora. Tente de novo em instantes.';
  responderJson(res, 200, resposta);
});

rota('POST', '/api/cliente/entrar', async (req, res) => {
  const corpo = await lerCorpo(req);
  const cliente = await verificarCodigoAcesso(corpo.telefone, corpo.codigo);
  const { cookie } = await criarSessaoCliente(cliente.id);
  responderJson(res, 200, { ok: true, cliente: { nome: cliente.nome, telefone: cliente.telefone } }, { 'Set-Cookie': cookie });
});

rota('POST', '/api/cliente/sair', async (req, res) => {
  responderJson(res, 200, { ok: true }, { 'Set-Cookie': cookieApagar('carolsol_cliente') });
});

rota('GET', '/api/cliente/me', async (req, res) => {
  const cliente = await exigirCliente(req);
  const futuros = (await query(
    `select * from agendamentos where cliente_id = $1
       and status in ('confirmado','aguardando_sinal') and inicio > now() order by inicio`, [cliente.id])).rows;
  const historico = (await query(
    `select * from agendamentos where cliente_id = $1 and status in ('concluido','cancelado')
     order by inicio desc limit 50`, [cliente.id])).rows;
  const fichas = (await query(
    'select * from fichas where cliente_id = $1 order by criado_em desc limit 50', [cliente.id])).rows;
  const config = await getConfig();
  const hoje = new Date();
  const lembreteRetorno = fichas
    .filter((f) => f.retorno_em && new Date(f.retorno_em) > hoje)
    .sort((a, b) => new Date(a.retorno_em) - new Date(b.retorno_em))[0] ?? null;
  responderJson(res, 200, {
    cliente: {
      nome: cliente.nome, telefone: cliente.telefone,
      profissional: cliente.profissional === true,
      atacado_status: cliente.atacado_status ?? 'nenhum',
    },
    agendamentos_futuros: futuros,
    historico, fichas,
    lembrete_retorno: lembreteRetorno
      ? { servico_nome: lembreteRetorno.servico_nome, retorno_em: lembreteRetorno.retorno_em, garantia_ate: lembreteRetorno.garantia_ate }
      : null,
    politica_cancelamento: config.politica_cancelamento ?? null,
    whatsapp_oficial: process.env.WHATSAPP_OFICIAL ?? null,
  });
});

rota('POST', '/api/cliente/remarcar', async (req, res) => {
  const cliente = await exigirCliente(req);
  const corpo = await lerCorpo(req);
  const r = await remarcarAgendamento({
    agendamentoId: corpo.agendamento_id, novoInicio: corpo.novo_inicio, clienteId: cliente.id,
  });
  responderJson(res, 200, { agendamento: r.agendamento });
});

rota('POST', '/api/cliente/cancelar', async (req, res) => {
  const cliente = await exigirCliente(req);
  const corpo = await lerCorpo(req);
  const r = await cancelarAgendamento({
    agendamentoId: corpo.agendamento_id, clienteId: cliente.id, origem: 'site',
  });
  responderJson(res, 200, { agendamento: r.agendamento, destino_sinal: r.destinoSinal });
});

rota('POST', '/api/cliente/repetir', async (req, res) => {
  const cliente = await exigirCliente(req);
  const corpo = await lerCorpo(req);
  let origem = null;
  if (corpo.agendamento_id) {
    origem = await queryUm('select * from agendamentos where id = $1 and cliente_id = $2', [corpo.agendamento_id, cliente.id]);
  } else if (corpo.ficha_id) {
    const ficha = await queryUm('select * from fichas where id = $1 and cliente_id = $2', [corpo.ficha_id, cliente.id]);
    if (ficha?.agendamento_id) {
      origem = await queryUm('select * from agendamentos where id = $1', [ficha.agendamento_id]);
    }
  }
  if (!origem) throw new ErroApi('Atendimento anterior não encontrado.', 404);
  const snapshot = origem.snapshot ?? {};
  responderJson(res, 200, {
    prefill: {
      servico_id: origem.servico_id,
      grade: snapshot.base?.tipo === 'grade'
        ? { comprimento: snapshot.base.comprimento, gramas: snapshot.base.gramas } : null,
      ajuste_rotulo: snapshot.base?.rotulo ?? null,
      opcionais: snapshot.opcionais ?? [],
      preco_referencia: Number(origem.preco_total),
      duracao_min: origem.duracao_min,
      aviso: 'Confira os valores atuais: o preço é recalculado no novo agendamento.',
    },
  });
});

rota('POST', '/api/cliente/ciencia', async (req, res) => {
  const cliente = await exigirCliente(req);
  const corpo = await lerCorpo(req);
  const r = await query(
    `update fichas set ciencia_em = now() where id = $1 and cliente_id = $2 returning *`,
    [corpo.ficha_id, cliente.id]);
  if (!r.rows[0]) throw new ErroApi('Ficha não encontrada.', 404);
  responderJson(res, 200, { ficha: r.rows[0] });
});

rota('POST', '/api/cliente/avaliacao', async (req, res) => {
  const cliente = await exigirCliente(req);
  const corpo = await lerCorpo(req);
  const nota = Number(corpo.nota);
  if (!Number.isInteger(nota) || nota < 1 || nota > 5) throw new ErroApi('Nota inválida (1 a 5).');
  const agendamento = await queryUm(
    'select * from agendamentos where id = $1 and cliente_id = $2', [corpo.agendamento_id, cliente.id]);
  if (!agendamento) throw new ErroApi('Agendamento não encontrado.', 404);
  if (agendamento.status !== 'concluido') throw new ErroApi('Só é possível avaliar atendimentos concluídos.');
  const avaliacao = await queryUm(
    `insert into avaliacoes (agendamento_id, cliente_id, nota, comentario) values ($1,$2,$3,$4)
     on conflict (agendamento_id) do update set nota = excluded.nota, comentario = excluded.comentario
     returning *`,
    [agendamento.id, cliente.id, nota, String(corpo.comentario ?? '').slice(0, 1000) || null]);
  const config = await getConfig();
  responderJson(res, 200, {
    avaliacao,
    google_avaliacao_url: nota >= 4 ? (config.google_avaliacao_url || null) : null,
    mensagem: nota >= 4
      ? 'Obrigada pela avaliação! 💛'
      : 'Obrigada por contar. A Carol vai falar com você para resolver.',
  });
});

// Webhooks
rota('GET', '/webhook/whatsapp', async (req, res) => responderJson(res, 200, { ok: true }));
rota('POST', '/webhook/whatsapp', async (req, res) => {
  const corpo = await lerCorpo(req);
  const r = await processarWebhookWhatsApp(corpo);
  responderJson(res, 200, r);
});
rota('POST', '/webhook/sumup', async (req, res) => {
  const corpo = await lerCorpo(req);
  const r = await processarWebhookSumUp(corpo).catch((err) => ({ erro: err.message }));
  responderJson(res, 200, r);
});

// Redefinição de senha do painel por link de uso único (token só no corpo
// das chamadas à API; a página é servida sem cache e sem referrer).
rota('GET', '/redefinir-senha', async (req, res) => {
  const conteudo = await readFile(join(PUBLIC_DIR, 'redefinir-senha.html'));
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
  });
  res.end(conteudo);
});
rota('POST', '/api/admin/redefinir-senha/validar', async (req, res) => {
  const corpo = await lerCorpo(req);
  responderJson(res, 200, await validarTokenRedefinicaoAdmin(corpo.token));
});
rota('POST', '/api/admin/redefinir-senha', async (req, res) => {
  const corpo = await lerCorpo(req);
  responderJson(res, 200, await redefinirSenhaAdminComToken(corpo));
});

// Admin
rota('POST', '/api/admin/entrar', async (req, res) => {
  const corpo = await lerCorpo(req);
  const r = await admin.adminEntrar(corpo);
  responderJson(res, 200, { ok: true, admin: r.admin }, { 'Set-Cookie': r.cookie });
});
rota('POST', '/api/admin/sair', async (req, res) => {
  responderJson(res, 200, { ok: true }, { 'Set-Cookie': cookieApagar('carolsol_admin') });
});
rota('POST', '/api/admin/senha', async (req, res) => {
  responderJson(res, 200, await admin.adminTrocarSenha(req, await lerCorpo(req)));
});
rota('GET', '/api/admin/hoje', async (req, res, params, url) => {
  responderJson(res, 200, await admin.adminHoje(req, url.searchParams.get('data')));
});
rota('GET', '/api/admin/agenda', async (req, res, params, url) => {
  responderJson(res, 200, await admin.adminAgenda(req, url.searchParams.get('de'), url.searchParams.get('ate')));
});
rota('POST', '/api/admin/agendamentos', async (req, res) => {
  responderJson(res, 201, await admin.adminCriarAgendamento(req, await lerCorpo(req)));
});
rota('POST', '/api/admin/agendamentos/:id/remarcar', async (req, res, params) => {
  responderJson(res, 200, await admin.adminRemarcar(req, params.id, await lerCorpo(req)));
});
rota('POST', '/api/admin/agendamentos/:id/cancelar', async (req, res, params) => {
  responderJson(res, 200, await admin.adminCancelar(req, params.id));
});
rota('POST', '/api/admin/agendamentos/:id/concluir', async (req, res, params) => {
  responderJson(res, 200, await admin.adminConcluir(req, params.id, await lerCorpo(req)));
});
rota('POST', '/api/admin/agendamentos/:id/aprovar-avaliacao', async (req, res, params) => {
  responderJson(res, 200, await admin.adminAprovarAvaliacao(req, params.id, await lerCorpo(req)));
});
rota('GET', '/api/admin/categorias', async (req, res) => responderJson(res, 200, await admin.adminListarCategorias(req)));
rota('POST', '/api/admin/categorias', async (req, res) => {
  responderJson(res, 201, await admin.adminSalvarCategoria(req, await lerCorpo(req)));
});
rota('PUT', '/api/admin/categorias/:id', async (req, res, params) => {
  responderJson(res, 200, await admin.adminSalvarCategoria(req, await lerCorpo(req), params.id));
});
rota('DELETE', '/api/admin/categorias/:id', async (req, res, params) => {
  responderJson(res, 200, await admin.adminExcluirCategoria(req, params.id));
});
rota('GET', '/api/admin/servicos', async (req, res) => responderJson(res, 200, await admin.adminListarServicos(req)));
rota('POST', '/api/admin/servicos', async (req, res) => {
  responderJson(res, 201, await admin.adminSalvarServico(req, await lerCorpo(req)));
});
rota('PUT', '/api/admin/servicos/:id', async (req, res, params) => {
  responderJson(res, 200, await admin.adminSalvarServico(req, await lerCorpo(req), params.id));
});
rota('PATCH', '/api/admin/servicos/:id', async (req, res, params) => {
  responderJson(res, 200, await admin.adminInterruptoresServico(req, params.id, await lerCorpo(req)));
});
rota('POST', '/api/admin/servicos/:id/duplicar', async (req, res, params) => {
  responderJson(res, 201, await admin.adminDuplicarServico(req, params.id));
});
rota('DELETE', '/api/admin/servicos/:id', async (req, res, params) => {
  responderJson(res, 200, await admin.adminExcluirServico(req, params.id));
});
rota('GET', '/api/admin/opcionais', async (req, res) => responderJson(res, 200, await admin.adminListarOpcionais(req)));
rota('POST', '/api/admin/opcionais', async (req, res) => {
  responderJson(res, 201, await admin.adminSalvarOpcional(req, await lerCorpo(req)));
});
rota('PUT', '/api/admin/opcionais/:id', async (req, res, params) => {
  responderJson(res, 200, await admin.adminSalvarOpcional(req, await lerCorpo(req), params.id));
});
rota('DELETE', '/api/admin/opcionais/:id', async (req, res, params) => {
  responderJson(res, 200, await admin.adminExcluirOpcional(req, params.id));
});
rota('GET', '/api/admin/clientes', async (req, res, params, url) => {
  responderJson(res, 200, await admin.adminListarClientes(req, url.searchParams.get('busca') ?? ''));
});
rota('GET', '/api/admin/clientes/:id', async (req, res, params) => {
  responderJson(res, 200, await admin.adminDetalheCliente(req, params.id));
});
rota('POST', '/api/admin/fichas', async (req, res) => {
  responderJson(res, 201, await admin.adminCriarFicha(req, await lerCorpo(req)));
});
rota('GET', '/api/admin/lembretes', async (req, res) => responderJson(res, 200, await admin.adminListarLembretes(req)));
rota('POST', '/api/admin/lembretes/processar', async (req, res) => {
  responderJson(res, 200, await admin.adminProcessarLembretes(req));
});
rota('POST', '/api/admin/lembretes/:id/enviar', async (req, res, params) => {
  responderJson(res, 200, await admin.adminEnviarLembrete(req, params.id));
});
rota('GET', '/api/admin/avaliacoes', async (req, res) => responderJson(res, 200, await admin.adminListarAvaliacoes(req)));
rota('GET', '/api/admin/configuracoes', async (req, res) => responderJson(res, 200, await admin.adminConfiguracoes(req)));
rota('PUT', '/api/admin/configuracoes', async (req, res) => {
  responderJson(res, 200, await admin.adminSalvarConfiguracoes(req, await lerCorpo(req)));
});
rota('GET', '/api/admin/conversas', async (req, res) => responderJson(res, 200, await admin.adminConversas(req)));
rota('POST', '/api/admin/conversas/:telefone/reativar', async (req, res, params) => {
  responderJson(res, 200, await admin.adminReativarBot(req, decodeURIComponent(params.telefone)));
});
rota('GET', '/api/admin/eventos', async (req, res) => responderJson(res, 200, await admin.adminEventos(req)));

// --------------------------------------------------------------------- Loja
// Páginas da loja (URLs limpas): /loja, /loja/produto/:slug, /loja/checkout
rota('GET', '/loja/produto/:slug', async (req, res) => {
  await servirArquivo(res, join(PUBLIC_DIR, 'loja-produto.html'));
});
rota('GET', '/loja/checkout', async (req, res) => {
  await servirArquivo(res, join(PUBLIC_DIR, 'loja-checkout.html'));
});

// API pública da loja
rota('GET', '/api/loja/categorias', async (req, res) => {
  responderJson(res, 200, await loja.listarCategoriasLoja());
});
rota('GET', '/api/loja/produtos', async (req, res, params, url) => {
  responderJson(res, 200, await loja.listarProdutosLoja(req, {
    busca: url.searchParams.get('busca') ?? '',
    categoria: url.searchParams.get('categoria') ?? '',
  }));
});
rota('GET', '/api/loja/produtos/:slug', async (req, res, params) => {
  responderJson(res, 200, await loja.buscarProdutoLoja(req, decodeURIComponent(params.slug)));
});
rota('POST', '/api/loja/sacola/validar', async (req, res) => {
  responderJson(res, 200, await loja.validarSacolaPublica(req, await lerCorpo(req)));
});
rota('POST', '/api/loja/checkout', async (req, res) => {
  responderJson(res, 201, await loja.checkoutLoja(await lerCorpo(req)));
});
rota('POST', '/api/loja/pedidos/:id/confirmar-teste', async (req, res, params) => {
  responderJson(res, 200, await loja.confirmarPagamentoPedido(params.id));
});
rota('GET', '/api/loja/meus-pedidos', async (req, res) => {
  responderJson(res, 200, await loja.meusPedidos(req));
});
rota('GET', '/api/loja/meus-pedidos/:id', async (req, res, params) => {
  responderJson(res, 200, await loja.meuPedidoDetalhe(req, params.id));
});
rota('POST', '/api/loja/meus-pedidos/:id/recompra', async (req, res, params) => {
  responderJson(res, 200, await loja.recompra(req, params.id));
});
rota('GET', '/api/loja/favoritos', async (req, res) => {
  responderJson(res, 200, await loja.listarFavoritos(req));
});
rota('POST', '/api/loja/favoritos', async (req, res) => {
  responderJson(res, 201, await loja.adicionarFavorito(req, await lerCorpo(req)));
});
rota('DELETE', '/api/loja/favoritos/:produtoId', async (req, res, params) => {
  responderJson(res, 200, await loja.removerFavorito(req, params.produtoId));
});
rota('GET', '/api/loja/enderecos', async (req, res) => {
  responderJson(res, 200, await loja.listarEnderecos(req));
});
rota('POST', '/api/loja/enderecos', async (req, res) => {
  responderJson(res, 201, await loja.salvarEndereco(req, await lerCorpo(req)));
});
rota('PUT', '/api/loja/enderecos/:id', async (req, res, params) => {
  responderJson(res, 200, await loja.salvarEndereco(req, await lerCorpo(req), params.id));
});
rota('DELETE', '/api/loja/enderecos/:id', async (req, res, params) => {
  responderJson(res, 200, await loja.excluirEndereco(req, params.id));
});

// API Admin da loja (sessão admin)
rota('GET', '/api/admin/loja/pedidos', async (req, res, params, url) => {
  responderJson(res, 200, await loja.adminListarPedidos(req, url.searchParams.get('status') ?? ''));
});
rota('GET', '/api/admin/loja/pedidos/:id', async (req, res, params) => {
  responderJson(res, 200, await loja.adminDetalhePedido(req, params.id));
});
rota('POST', '/api/admin/loja/pedidos/:id/status', async (req, res, params) => {
  responderJson(res, 200, await loja.adminMudarStatusPedido(req, params.id, await lerCorpo(req)));
});
rota('PUT', '/api/admin/loja/pedidos/:id/fornecedor', async (req, res, params) => {
  responderJson(res, 200, await loja.adminAtualizarFornecedor(req, params.id, await lerCorpo(req)));
});
rota('GET', '/api/admin/loja/produtos', async (req, res) => {
  responderJson(res, 200, await loja.adminListarProdutos(req));
});
rota('POST', '/api/admin/loja/produtos', async (req, res) => {
  responderJson(res, 201, await loja.adminSalvarProduto(req, await lerCorpo(req)));
});
rota('PUT', '/api/admin/loja/produtos/:id', async (req, res, params) => {
  responderJson(res, 200, await loja.adminSalvarProduto(req, await lerCorpo(req), params.id));
});
rota('DELETE', '/api/admin/loja/produtos/:id', async (req, res, params) => {
  responderJson(res, 200, await loja.adminExcluirProduto(req, params.id));
});
rota('POST', '/api/admin/loja/produtos/:id/estoque', async (req, res, params) => {
  responderJson(res, 200, await loja.adminAjustarEstoque(req, params.id, await lerCorpo(req)));
});
rota('POST', '/api/admin/loja/categorias', async (req, res) => {
  responderJson(res, 201, await loja.adminSalvarCategoriaLoja(req, await lerCorpo(req)));
});
rota('PUT', '/api/admin/loja/categorias/:id', async (req, res, params) => {
  responderJson(res, 200, await loja.adminSalvarCategoriaLoja(req, await lerCorpo(req), params.id));
});
rota('DELETE', '/api/admin/loja/categorias/:id', async (req, res, params) => {
  responderJson(res, 200, await loja.adminExcluirCategoriaLoja(req, params.id));
});
rota('GET', '/api/admin/loja/cupons', async (req, res) => {
  responderJson(res, 200, await loja.adminListarCupons(req));
});
rota('POST', '/api/admin/loja/cupons', async (req, res) => {
  responderJson(res, 201, await loja.adminSalvarCupom(req, await lerCorpo(req)));
});
rota('PUT', '/api/admin/loja/cupons/:id', async (req, res, params) => {
  responderJson(res, 200, await loja.adminSalvarCupom(req, await lerCorpo(req), params.id));
});
rota('DELETE', '/api/admin/loja/cupons/:id', async (req, res, params) => {
  responderJson(res, 200, await loja.adminExcluirCupom(req, params.id));
});
rota('GET', '/api/admin/loja/importacoes', async (req, res) => {
  responderJson(res, 200, await loja.adminListarImportacoes(req));
});
rota('POST', '/api/admin/loja/importacoes', async (req, res) => {
  responderJson(res, 201, await loja.adminCriarImportacao(req, await lerCorpo(req)));
});
rota('PUT', '/api/admin/loja/importacoes/:id', async (req, res, params) => {
  responderJson(res, 200, await loja.adminRevisarImportacao(req, params.id, await lerCorpo(req)));
});
rota('POST', '/api/admin/loja/importacoes/:id/publicar', async (req, res, params) => {
  responderJson(res, 201, await loja.adminPublicarImportacao(req, params.id));
});
rota('POST', '/api/admin/loja/importacoes/:id/recusar', async (req, res, params) => {
  responderJson(res, 200, await loja.adminRecusarImportacao(req, params.id));
});
rota('GET', '/api/admin/loja/clientes', async (req, res) => {
  responderJson(res, 200, await loja.adminClientesLoja(req));
});
rota('PATCH', '/api/admin/clientes/:id/profissional', async (req, res, params) => {
  responderJson(res, 200, await loja.adminAlternarProfissional(req, params.id, await lerCorpo(req)));
});
rota('GET', '/api/admin/loja/config', async (req, res) => {
  responderJson(res, 200, await loja.adminConfigLoja(req));
});
rota('PUT', '/api/admin/loja/config', async (req, res) => {
  responderJson(res, 200, await loja.adminSalvarConfigLoja(req, await lerCorpo(req)));
});

// ------------------------------------------------------------------- Cursos
// Páginas (URLs limpas): /cursos, /cursos/:slug, /cursos/:slug/aula/:id,
// /certificado/:codigo
rota('GET', '/cursos/:slug/aula/:aulaId', async (req, res) => {
  await servirArquivo(res, join(PUBLIC_DIR, 'curso-aula.html'));
});
rota('GET', '/cursos/:slug', async (req, res) => {
  await servirArquivo(res, join(PUBLIC_DIR, 'curso.html'));
});
rota('GET', '/certificado/:codigo', async (req, res) => {
  await servirArquivo(res, join(PUBLIC_DIR, 'certificado.html'));
});

// API pública/aluna de cursos
rota('GET', '/api/cursos', async (req, res) => {
  responderJson(res, 200, await cursos.listarCursosPublicos(req));
});
rota('GET', '/api/cursos/meus-cursos', async (req, res) => {
  responderJson(res, 200, await cursos.meusCursos(req));
});
rota('GET', '/api/cursos/:slug', async (req, res, params) => {
  responderJson(res, 200, await cursos.buscarCursoPublico(req, decodeURIComponent(params.slug)));
});
rota('POST', '/api/cursos/cotacao', async (req, res) => {
  responderJson(res, 200, await cursos.cotarMatricula(await lerCorpo(req)));
});
rota('POST', '/api/cursos/matricular', async (req, res) => {
  responderJson(res, 201, await cursos.matricular(await lerCorpo(req)));
});
rota('POST', '/api/cursos/matriculas/:id/confirmar-teste', async (req, res, params) => {
  responderJson(res, 200, await cursos.confirmarPagamentoMatricula(params.id));
});
rota('GET', '/api/cursos/aulas/:id', async (req, res, params) => {
  responderJson(res, 200, await cursos.buscarAulaAluno(req, params.id));
});
rota('POST', '/api/cursos/aulas/:id/progresso', async (req, res, params) => {
  responderJson(res, 200, await cursos.salvarProgressoAula(req, params.id, await lerCorpo(req)));
});
rota('GET', '/api/cursos/certificados/verificar/:codigo', async (req, res, params) => {
  responderJson(res, 200, await cursos.verificarCertificadoPublico(decodeURIComponent(params.codigo)));
});
rota('GET', '/api/cursos/meus-cursos/:id/certificado', async (req, res, params) => {
  responderJson(res, 200, await cursos.meuCertificado(req, params.id));
});

// API Admin de cursos
rota('GET', '/api/admin/cursos', async (req, res) => {
  responderJson(res, 200, await cursos.adminListarCursos(req));
});
rota('POST', '/api/admin/cursos', async (req, res) => {
  responderJson(res, 201, await cursos.adminSalvarCurso(req, await lerCorpo(req)));
});
rota('PUT', '/api/admin/cursos/:id', async (req, res, params) => {
  responderJson(res, 200, await cursos.adminSalvarCurso(req, await lerCorpo(req), params.id));
});
rota('DELETE', '/api/admin/cursos/:id', async (req, res, params) => {
  responderJson(res, 200, await cursos.adminExcluirCurso(req, params.id));
});
rota('GET', '/api/admin/cursos/:id/grade', async (req, res, params) => {
  responderJson(res, 200, await cursos.adminGradeCurso(req, params.id));
});
rota('POST', '/api/admin/cursos/:id/modulos', async (req, res, params) => {
  responderJson(res, 201, await cursos.adminSalvarModulo(req, params.id, await lerCorpo(req)));
});
rota('PUT', '/api/admin/cursos/:id/modulos/:moduloId', async (req, res, params) => {
  responderJson(res, 200, await cursos.adminSalvarModulo(req, params.id, await lerCorpo(req), params.moduloId));
});
rota('DELETE', '/api/admin/cursos/modulos/:moduloId', async (req, res, params) => {
  responderJson(res, 200, await cursos.adminExcluirModulo(req, params.moduloId));
});
rota('POST', '/api/admin/cursos/modulos/:moduloId/aulas', async (req, res, params) => {
  responderJson(res, 201, await cursos.adminSalvarAula(req, params.moduloId, await lerCorpo(req)));
});
rota('PUT', '/api/admin/cursos/modulos/:moduloId/aulas/:aulaId', async (req, res, params) => {
  responderJson(res, 200, await cursos.adminSalvarAula(req, params.moduloId, await lerCorpo(req), params.aulaId));
});
rota('DELETE', '/api/admin/cursos/aulas/:aulaId', async (req, res, params) => {
  responderJson(res, 200, await cursos.adminExcluirAula(req, params.aulaId));
});
rota('POST', '/api/admin/cursos/:id/reordenar', async (req, res, params) => {
  responderJson(res, 200, await cursos.adminReordenarGrade(req, params.id, await lerCorpo(req)));
});
rota('GET', '/api/admin/cursos/matriculas', async (req, res, params, url) => {
  responderJson(res, 200, await cursos.adminListarMatriculas(req, {
    status: url.searchParams.get('status') ?? '',
    cursoId: url.searchParams.get('curso_id') ?? '',
  }));
});
rota('GET', '/api/admin/cursos/matriculas/:id', async (req, res, params) => {
  responderJson(res, 200, await cursos.adminDetalheMatricula(req, params.id));
});
rota('POST', '/api/admin/cursos/matriculas/:id/cancelar', async (req, res, params) => {
  responderJson(res, 200, await cursos.adminCancelarMatricula(req, params.id));
});
rota('GET', '/api/admin/cursos/alunas', async (req, res) => {
  responderJson(res, 200, await cursos.adminListarAlunas(req));
});
rota('GET', '/api/admin/cursos/certificados', async (req, res) => {
  responderJson(res, 200, await cursos.adminListarCertificados(req));
});
rota('POST', '/api/admin/cursos/certificados/:id/revogar', async (req, res, params) => {
  responderJson(res, 200, await cursos.adminRevogarCertificado(req, params.id, await lerCorpo(req)));
});
rota('GET', '/api/admin/cursos/relatorios', async (req, res) => {
  responderJson(res, 200, await cursos.adminRelatoriosCursos(req));
});

// ---------------------------------------------------------------- Projeto Elo
rota('GET', '/api/elo/transparencia', async (req, res) => {
  responderJson(res, 200, await elo.transparenciaPublica());
});
rota('POST', '/api/elo/doacoes', async (req, res) => {
  responderJson(res, 201, await elo.criarDoacao(await lerCorpo(req)));
});
rota('POST', '/api/elo/solicitacoes', async (req, res) => {
  responderJson(res, 201, await elo.criarSolicitacao(await lerCorpo(req)));
});
rota('POST', '/api/elo/acompanhar', async (req, res) => {
  responderJson(res, 200, await elo.acompanharElo(await lerCorpo(req)));
});
rota('GET', '/api/elo/meu-elo', async (req, res) => {
  responderJson(res, 200, await elo.meuElo(req));
});
rota('GET', '/api/admin/elo/doacoes', async (req, res, params, url) => {
  responderJson(res, 200, await elo.adminListarDoacoes(req, url.searchParams.get('status') ?? ''));
});
rota('POST', '/api/admin/elo/doacoes/:id/status', async (req, res, params) => {
  responderJson(res, 200, await elo.adminMudarStatusDoacao(req, params.id, await lerCorpo(req)));
});
rota('GET', '/api/admin/elo/solicitacoes', async (req, res, params, url) => {
  responderJson(res, 200, await elo.adminListarSolicitacoes(req, url.searchParams.get('status') ?? ''));
});
rota('POST', '/api/admin/elo/solicitacoes/:id/status', async (req, res, params) => {
  responderJson(res, 200, await elo.adminMudarStatusSolicitacao(req, params.id, await lerCorpo(req)));
});
rota('GET', '/api/admin/elo/transparencia', async (req, res) => {
  responderJson(res, 200, await elo.adminTransparencia(req));
});
rota('PUT', '/api/admin/elo/transparencia', async (req, res) => {
  responderJson(res, 200, await elo.adminSalvarTransparencia(req, await lerCorpo(req)));
});

// Status mínimo do agendamento (conferir o sinal após pagar; UUID é a chave)
rota('GET', '/api/agendamentos/:id/status', async (req, res, params) => {
  const agendamento = await queryUm(
    'select id, status, sinal_status, sinal_valor, preco_total, inicio from agendamentos where id = $1', [params.id]);
  if (!agendamento) throw new ErroApi('Agendamento não encontrado.', 404);
  responderJson(res, 200, {
    id: agendamento.id, status: agendamento.status, sinal_status: agendamento.sinal_status,
    sinal_valor: Number(agendamento.sinal_valor), preco_total: Number(agendamento.preco_total),
    inicio: agendamento.inicio,
  });
});

// ------------------------------------------------------- Receita (Etapa 4)
rota('GET', '/api/receita/planos', async (req, res) => {
  responderJson(res, 200, await receita.listarPlanosPublicos());
});
rota('GET', '/api/receita/pacotes', async (req, res) => {
  responderJson(res, 200, await receita.listarPacotesPublicos());
});
rota('POST', '/api/receita/assinar', async (req, res) => {
  responderJson(res, 201, await receita.assinarPlano(await lerCorpo(req)));
});
rota('POST', '/api/receita/assinaturas/:id/confirmar-teste', async (req, res, params) => {
  responderJson(res, 200, await receita.confirmarPagamentoAssinatura(params.id));
});
rota('POST', '/api/receita/pacotes/comprar', async (req, res) => {
  responderJson(res, 201, await receita.comprarPacote(await lerCorpo(req)));
});
rota('POST', '/api/receita/pacotes/compras/:id/confirmar-teste', async (req, res, params) => {
  responderJson(res, 200, await receita.confirmarPagamentoPacote(params.id));
});
rota('GET', '/api/receita/minha', async (req, res) => {
  responderJson(res, 200, await receita.minhaReceita(req));
});
rota('POST', '/api/receita/espera', async (req, res) => {
  responderJson(res, 201, await receita.entrarNaEspera(await lerCorpo(req)));
});
rota('POST', '/api/receita/espera/:id/cancelar', async (req, res, params) => {
  responderJson(res, 200, await receita.cancelarEspera(req, params.id));
});
rota('POST', '/api/receita/espera/ofertas/:id/aceitar', async (req, res, params) => {
  responderJson(res, 201, await receita.aceitarOferta(req, params.id));
});
rota('POST', '/api/receita/espera/ofertas/:id/recusar', async (req, res, params) => {
  responderJson(res, 200, await receita.recusarOferta(req, params.id));
});
rota('GET', '/api/receita/recomendados', async (req, res, params, url) => {
  responderJson(res, 200, await receita.recomendadosParaServico({
    servicoId: url.searchParams.get('servico_id'),
    agendamentoId: url.searchParams.get('agendamento_id') || null,
  }));
});
rota('POST', '/api/receita/agendamentos/:id/produtos', async (req, res, params) => {
  responderJson(res, 201, await receita.aceitarProdutosAgendamento(req, params.id, await lerCorpo(req)));
});
rota('POST', '/api/loja/atacado/solicitar', async (req, res) => {
  responderJson(res, 201, await receita.solicitarAtacado(req, await lerCorpo(req)));
});

// Admin da receita (sessão admin)
rota('GET', '/api/admin/receita/planos', async (req, res) => {
  responderJson(res, 200, await receita.adminListarPlanos(req));
});
rota('POST', '/api/admin/receita/planos', async (req, res) => {
  responderJson(res, 201, await receita.adminSalvarPlano(req, await lerCorpo(req)));
});
rota('PUT', '/api/admin/receita/planos/:id', async (req, res, params) => {
  responderJson(res, 200, await receita.adminSalvarPlano(req, await lerCorpo(req), params.id));
});
rota('DELETE', '/api/admin/receita/planos/:id', async (req, res, params) => {
  responderJson(res, 200, await receita.adminExcluirPlano(req, params.id));
});
rota('GET', '/api/admin/receita/assinaturas', async (req, res, params, url) => {
  responderJson(res, 200, await receita.adminListarAssinaturas(req, url.searchParams.get('status') ?? ''));
});
rota('POST', '/api/admin/receita/assinaturas/processar-renovacoes', async (req, res) => {
  responderJson(res, 200, await receita.adminProcessarRenovacoes(req));
});
rota('POST', '/api/admin/receita/assinaturas/:id/pausar', async (req, res, params) => {
  responderJson(res, 200, await receita.adminPausarAssinatura(req, params.id));
});
rota('POST', '/api/admin/receita/assinaturas/:id/reativar', async (req, res, params) => {
  responderJson(res, 200, await receita.adminReativarAssinatura(req, params.id));
});
rota('POST', '/api/admin/receita/assinaturas/:id/cancelar', async (req, res, params) => {
  responderJson(res, 200, await receita.adminCancelarAssinatura(req, params.id));
});
rota('POST', '/api/admin/receita/assinaturas/:id/inadimplente', async (req, res, params) => {
  responderJson(res, 200, await receita.adminInadimplenteAssinatura(req, params.id));
});
rota('POST', '/api/admin/receita/assinaturas/:id/registrar-pagamento', async (req, res, params) => {
  responderJson(res, 200, await receita.adminRegistrarPagamentoAssinatura(req, params.id));
});
rota('GET', '/api/admin/receita/pacotes', async (req, res) => {
  responderJson(res, 200, await receita.adminListarPacotes(req));
});
rota('POST', '/api/admin/receita/pacotes', async (req, res) => {
  responderJson(res, 201, await receita.adminSalvarPacote(req, await lerCorpo(req)));
});
rota('PUT', '/api/admin/receita/pacotes/:id', async (req, res, params) => {
  responderJson(res, 200, await receita.adminSalvarPacote(req, await lerCorpo(req), params.id));
});
rota('DELETE', '/api/admin/receita/pacotes/:id', async (req, res, params) => {
  responderJson(res, 200, await receita.adminExcluirPacote(req, params.id));
});
rota('GET', '/api/admin/receita/pacotes/compras', async (req, res) => {
  responderJson(res, 200, await receita.adminListarComprasPacotes(req));
});
rota('POST', '/api/admin/receita/pacotes/compras/:id/cancelar', async (req, res, params) => {
  responderJson(res, 200, await receita.adminCancelarCompraPacote(req, params.id));
});
rota('GET', '/api/admin/receita/espera', async (req, res) => {
  responderJson(res, 200, await receita.adminListarEspera(req));
});
rota('POST', '/api/admin/receita/espera/processar', async (req, res) => {
  responderJson(res, 200, await receita.adminProcessarEspera(req));
});
rota('POST', '/api/admin/receita/espera/:id/cancelar', async (req, res, params) => {
  responderJson(res, 200, await receita.adminCancelarEspera(req, params.id));
});
rota('PUT', '/api/admin/receita/recomendados', async (req, res) => {
  responderJson(res, 200, await receita.adminSalvarRecomendados(req, await lerCorpo(req)));
});
rota('GET', '/api/admin/receita/relatorio', async (req, res) => {
  responderJson(res, 200, await receita.adminRelatorioReceita(req));
});
rota('GET', '/api/admin/loja/atacado', async (req, res) => {
  responderJson(res, 200, await receita.adminListarAtacado(req));
});
rota('POST', '/api/admin/loja/atacado/:clienteId/aprovar', async (req, res, params) => {
  responderJson(res, 200, await receita.adminDecidirAtacado(req, params.clienteId, true));
});
rota('POST', '/api/admin/loja/atacado/:clienteId/recusar', async (req, res, params) => {
  responderJson(res, 200, await receita.adminDecidirAtacado(req, params.clienteId, false));
});

// Configurador WhatsApp (QR code Evolution) — todas exigem sessão admin
rota('GET', '/api/admin/whatsapp/status', async (req, res) => {
  responderJson(res, 200, await adminWhatsAppStatus(req));
});
rota('POST', '/api/admin/whatsapp/conectar', async (req, res) => {
  responderJson(res, 200, await adminWhatsAppConectar(req));
});
rota('POST', '/api/admin/whatsapp/desconectar', async (req, res) => {
  responderJson(res, 200, await adminWhatsAppDesconectar(req));
});
rota('POST', '/api/admin/whatsapp/modo', async (req, res) => {
  responderJson(res, 200, await adminWhatsAppModo(req, await lerCorpo(req)));
});
rota('POST', '/api/admin/whatsapp/numero-oficial', async (req, res) => {
  responderJson(res, 200, await adminWhatsAppNumeroOficial(req, await lerCorpo(req)));
});
rota('POST', '/api/admin/whatsapp/producao-aprovado', async (req, res) => {
  responderJson(res, 200, await adminWhatsAppProducaoAprovado(req, await lerCorpo(req)));
});

// ------------------------------------------------------------------- servidor
const servidor = createServer(async (req, res) => {
  const inicioReq = Date.now();
  const url = new URL(req.url, 'http://localhost');
  try {
    for (const r of rotas) {
      if (r.metodo !== req.method) continue;
      const m = r.regex.exec(url.pathname);
      if (!m) continue;
      const params = {};
      r.nomes.forEach((nome, i) => { params[nome] = m[i + 1]; });
      await r.handler(req, res, params, url);
      console.log(`[http] ${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - inicioReq}ms`);
      return;
    }
    if (req.method === 'GET' && await servirEstatico(req, res, url)) return;
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/webhook/')) {
      responderJson(res, 404, { erro: 'Rota não encontrada.' });
      return;
    }
    responderJson(res, 404, { erro: 'Página não encontrada.' });
  } catch (err) {
    if (err instanceof ErroApi) {
      responderJson(res, err.status, { erro: err.message });
    } else {
      console.error(`[http] erro em ${req.method} ${url.pathname}:`, err.message);
      responderJson(res, 500, { erro: 'Algo deu errado por aqui. Tente novamente em instantes.' });
    }
  }
});

servidor.listen(PORTA, async () => {
  await carregarModoWhatsApp().catch(() => {});
  console.log(`[carolsol] servidor na porta ${PORTA} · pagamentos=${modoPagamentos()} · whatsapp=${modoWhatsApp()}`);
  iniciarWorkerLembretes();
});

for (const sinal of ['SIGTERM', 'SIGINT']) {
  process.on(sinal, async () => {
    pararWorkerLembretes();
    servidor.close();
    await fecharPool();
    process.exit(0);
  });
}
