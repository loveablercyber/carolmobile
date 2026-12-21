// Autenticação: senha admin (scrypt), sessões por cookie httpOnly assinado
// (HMAC) e código de acesso da cliente (6 dígitos, 10 min, tentativas limitadas).
import { createHmac, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { query, queryUm, transacao, registrarEvento } from './db.js';
import { gerarToken, hashToken, normalizarTelefone, ErroApi } from './util.js';

const scryptAsync = promisify(scrypt);
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

// ------------------------------------------------------------- senha (scrypt)
export async function hashSenha(senha) {
  const salt = gerarToken(16);
  const chave = await scryptAsync(String(senha), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt}$${chave.toString('base64url')}`;
}

export async function verificarSenha(senha, hashArmazenado) {
  const partes = String(hashArmazenado ?? '').split('$');
  if (partes.length !== 6 || partes[0] !== 'scrypt') return false;
  const [, N, r, p, salt, esperadoB64] = partes;
  const esperado = Buffer.from(esperadoB64, 'base64url');
  const calculado = await scryptAsync(String(senha), salt, esperado.length, {
    N: Number(N), r: Number(r), p: Number(p),
  });
  return calculado.length === esperado.length && timingSafeEqual(calculado, esperado);
}

// ------------------------------------------------- cookie de sessão assinado
function segredoSessao() {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error('SESSION_SECRET não definida.');
  return s;
}

export function assinarToken(token) {
  const assinatura = createHmac('sha256', segredoSessao()).update(token).digest('base64url');
  return `${token}.${assinatura}`;
}

export function verificarAssinatura(valorCookie) {
  if (!valorCookie || !valorCookie.includes('.')) return null;
  const [token, assinatura] = valorCookie.split('.');
  const esperada = createHmac('sha256', segredoSessao()).update(token).digest('base64url');
  const a = Buffer.from(assinatura);
  const b = Buffer.from(esperada);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return token;
}

export function lerCookies(req) {
  const bruto = req.headers.cookie ?? '';
  const cookies = {};
  for (const parte of bruto.split(';')) {
    const idx = parte.indexOf('=');
    if (idx > 0) cookies[parte.slice(0, idx).trim()] = decodeURIComponent(parte.slice(idx + 1).trim());
  }
  return cookies;
}

export function cookieSessao(nome, valor, maxAgeSeg) {
  const seguro = String(process.env.APP_URL ?? '').startsWith('https://') ? '; Secure' : '';
  return `${nome}=${encodeURIComponent(valor)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAgeSeg}${seguro}`;
}

export function cookieApagar(nome) {
  return `${nome}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`;
}

// ------------------------------------------------------------------- sessões
const SESSAO_CLIENTE_DIAS = 30;
const SESSAO_ADMIN_HORAS = 12;

export async function criarSessaoCliente(clienteId) {
  const token = gerarToken(32);
  const expira = new Date(Date.now() + SESSAO_CLIENTE_DIAS * 86400000);
  await query('insert into sessoes_cliente (cliente_id, token_hash, expira_em) values ($1,$2,$3)',
    [clienteId, hashToken(token), expira]);
  return { cookie: cookieSessao('carolsol_cliente', assinarToken(token), SESSAO_CLIENTE_DIAS * 86400) };
}

export async function clienteDaRequisicao(req) {
  const token = verificarAssinatura(lerCookies(req).carolsol_cliente);
  if (!token) return null;
  return queryUm(
    `select c.* from sessoes_cliente s join clientes c on c.id = s.cliente_id
     where s.token_hash = $1 and s.expira_em > now()`, [hashToken(token)]);
}

export async function criarSessaoAdmin(adminId) {
  const token = gerarToken(32);
  const expira = new Date(Date.now() + SESSAO_ADMIN_HORAS * 3600000);
  await query('insert into sessoes_admin (admin_id, token_hash, expira_em) values ($1,$2,$3)',
    [adminId, hashToken(token), expira]);
  return { cookie: cookieSessao('carolsol_admin', assinarToken(token), SESSAO_ADMIN_HORAS * 3600) };
}

export async function adminDaRequisicao(req) {
  const token = verificarAssinatura(lerCookies(req).carolsol_admin);
  if (!token) return null;
  return queryUm(
    `select a.id, a.email, a.trocar_senha from sessoes_admin s
     join admin_usuarios a on a.id = s.admin_id
     where s.token_hash = $1 and s.expira_em > now()`, [hashToken(token)]);
}

export async function exigirCliente(req) {
  const cliente = await clienteDaRequisicao(req);
  if (!cliente) throw new ErroApi('Entre com seu código de acesso para continuar.', 401);
  return cliente;
}

export async function exigirAdmin(req) {
  const admin = await adminDaRequisicao(req);
  if (!admin) throw new ErroApi('Sessão do painel expirada. Entre novamente.', 401);
  return admin;
}

// ------------------------------------------- redefinição de senha do painel
// Link de uso único com expiração curta. No banco fica só o hash (sha256) do
// token. Ao redefinir: grava o hash scrypt, marca trocar_senha=true (a Carol
// troca no primeiro acesso), encerra as sessões e invalida todos os tokens.
// A senha nova nunca é registrada em log nem em eventos.
export const REDEFINICAO_VALIDADE_MIN = 15;
const REDEFINICAO_ERRO = 'Este link é inválido ou já expirou. Peça um novo link de redefinição.';

export function validarNovaSenha(novaSenha, confirmacao) {
  const senha = String(novaSenha ?? '');
  if (senha.length < 8) throw new ErroApi('A nova senha precisa de pelo menos 8 caracteres.');
  if (senha.length > 200) throw new ErroApi('A nova senha é longa demais.');
  if (confirmacao !== undefined && String(confirmacao ?? '') !== senha) {
    throw new ErroApi('As senhas não conferem. Confira e tente de novo.');
  }
  return senha;
}

async function buscarAdminPorEmail(emailBruto) {
  const email = String(emailBruto ?? '').trim().toLowerCase();
  if (!email) return null;
  return queryUm('select id, email from admin_usuarios where email = $1', [email]);
}

// Gera um token novo (invalida os anteriores ainda não usados).
export async function gerarTokenRedefinicaoAdmin(emailBruto, validadeMin = REDEFINICAO_VALIDADE_MIN) {
  const admin = await buscarAdminPorEmail(emailBruto);
  if (!admin) throw new ErroApi('Conta do painel não encontrada.', 404);
  const token = gerarToken(32);
  const expira = new Date(Date.now() + validadeMin * 60000);
  await transacao(async (client) => {
    await client.query(
      'update admin_redefinicoes_senha set usado_em = now() where admin_id = $1 and usado_em is null',
      [admin.id]);
    await client.query(
      'insert into admin_redefinicoes_senha (admin_id, token_hash, expira_em) values ($1,$2,$3)',
      [admin.id, hashToken(token), expira]);
    await registrarEvento('admin_redefinicao_gerada', admin.id, { validade_min: validadeMin }, client);
  });
  return { token, email: admin.email, expira_em: expira.toISOString() };
}

// Registra um token cujo hash foi preparado fora do servidor (boot via env).
// Idempotente: se o hash já existir (usado ou expirado), não revive o token.
export async function registrarTokenRedefinicaoAdminPorHash(emailBruto, tokenHash, validadeMin = REDEFINICAO_VALIDADE_MIN) {
  const admin = await buscarAdminPorEmail(emailBruto);
  if (!admin) return { registrado: false, motivo: 'admin_nao_encontrado' };
  const expira = new Date(Date.now() + validadeMin * 60000);
  const r = await query(
    `insert into admin_redefinicoes_senha (admin_id, token_hash, expira_em) values ($1,$2,$3)
     on conflict (token_hash) do nothing returning id, expira_em`,
    [admin.id, String(tokenHash), expira]);
  if (!r.rows[0]) return { registrado: false, motivo: 'ja_existia' };
  await registrarEvento('admin_redefinicao_gerada', admin.id, { validade_min: validadeMin, via: 'boot' });
  return { registrado: true, email: admin.email, expira_em: r.rows[0].expira_em };
}

async function buscarRedefinicaoValida(tokenBruto) {
  const token = String(tokenBruto ?? '').trim();
  if (!token || token.length > 200) return null;
  return queryUm(
    `select r.id, r.admin_id, r.expira_em, a.email
     from admin_redefinicoes_senha r join admin_usuarios a on a.id = r.admin_id
     where r.token_hash = $1 and r.usado_em is null and r.expira_em > now()`,
    [hashToken(token)]);
}

export async function validarTokenRedefinicaoAdmin(tokenBruto) {
  const registro = await buscarRedefinicaoValida(tokenBruto);
  if (!registro) throw new ErroApi(REDEFINICAO_ERRO, 410);
  return { ok: true, email: registro.email, expira_em: registro.expira_em };
}

export async function redefinirSenhaAdminComToken({ token, nova_senha, confirmacao } = {}) {
  const senha = validarNovaSenha(nova_senha, confirmacao);
  const tokenLimpo = String(token ?? '').trim();
  if (!tokenLimpo || tokenLimpo.length > 200) throw new ErroApi(REDEFINICAO_ERRO, 410);
  const senhaHash = await hashSenha(senha);
  return transacao(async (client) => {
    const r = await client.query(
      `select r.id, r.admin_id, a.email
       from admin_redefinicoes_senha r join admin_usuarios a on a.id = r.admin_id
       where r.token_hash = $1 and r.usado_em is null and r.expira_em > now()
       for update of r`,
      [hashToken(tokenLimpo)]);
    const registro = r.rows[0];
    if (!registro) throw new ErroApi(REDEFINICAO_ERRO, 410);
    await client.query(
      'update admin_usuarios set senha_hash = $1, trocar_senha = true where id = $2',
      [senhaHash, registro.admin_id]);
    await client.query('delete from sessoes_admin where admin_id = $1', [registro.admin_id]);
    await client.query(
      'update admin_redefinicoes_senha set usado_em = now() where admin_id = $1 and usado_em is null',
      [registro.admin_id]);
    await registrarEvento('admin_senha_redefinida_link', registro.admin_id, {}, client);
    return { ok: true, email: registro.email };
  });
}

// ------------------------------------------------------- código de acesso
export function gerarCodigo6() {
  return String(randomInt(0, 1000000)).padStart(6, '0');
}

const CODIGO_VALIDADE_MIN = 10;
const CODIGO_MAX_TENTATIVAS = 5;
const CODIGO_MAX_POR_JANELA = 3;      // por telefone, em 15 min
const CODIGO_JANELA_MIN = 15;

export async function gerarCodigoAcesso(telefoneBruto) {
  const telefone = normalizarTelefone(telefoneBruto);
  if (!telefone) throw new ErroApi('Informe um WhatsApp válido com DDD.');
  const recentes = await queryUm(
    `select count(*)::int as total from codigos_acesso
     where telefone = $1 and criado_em > now() - ($2 * interval '1 minute')`,
    [telefone, CODIGO_JANELA_MIN]);
  if (recentes.total >= CODIGO_MAX_POR_JANELA) {
    throw new ErroApi('Muitos códigos pedidos. Aguarde alguns minutos e tente de novo.', 429);
  }
  const codigo = gerarCodigo6();
  const expira = new Date(Date.now() + CODIGO_VALIDADE_MIN * 60000);
  await query('insert into codigos_acesso (telefone, codigo_hash, expira_em) values ($1,$2,$3)',
    [telefone, hashToken(`${telefone}:${codigo}`), expira]);
  await registrarEvento('codigo_acesso_gerado', telefone, {});
  return { telefone, codigo };
}

export async function verificarCodigoAcesso(telefoneBruto, codigoBruto) {
  const telefone = normalizarTelefone(telefoneBruto);
  const codigo = String(codigoBruto ?? '').replace(/\D/g, '');
  if (!telefone || codigo.length !== 6) throw new ErroApi('Código inválido.');
  const registro = await queryUm(
    `select * from codigos_acesso
     where telefone = $1 and usado_em is null and expira_em > now()
     order by criado_em desc limit 1`, [telefone]);
  if (!registro) throw new ErroApi('Código expirado. Peça um novo código.');
  if (registro.tentativas >= CODIGO_MAX_TENTATIVAS) {
    throw new ErroApi('Muitas tentativas. Peça um novo código.', 429);
  }
  const confere = hashToken(`${telefone}:${codigo}`) === registro.codigo_hash;
  if (!confere) {
    await query('update codigos_acesso set tentativas = tentativas + 1 where id = $1', [registro.id]);
    throw new ErroApi('Código incorreto. Confira e tente de novo.');
  }
  await query('update codigos_acesso set usado_em = now() where id = $1', [registro.id]);
  const cliente = await queryUm('select * from clientes where telefone = $1', [telefone]);
  if (!cliente) throw new ErroApi('Ainda não encontramos agendamentos para este número. Faça seu primeiro agendamento para criar seu perfil.', 404);
  return cliente;
}
