// Registra no boot um token de redefinição de senha do painel preparado fora
// do servidor: o operador gera o token, calcula o sha256 e define no Coolify
// REDEFINICAO_ADMIN_EMAIL + REDEFINICAO_ADMIN_TOKEN_HASH (só o hash viaja).
// O token em si nunca passa por env, log ou banco. Idempotente: rodar de novo
// com o mesmo hash não revive token usado/expirado. Sem as envs, não faz nada
// e nunca bloqueia a subida do site.
import { registrarTokenRedefinicaoAdminPorHash, REDEFINICAO_VALIDADE_MIN } from '../server/auth.js';
import { fecharPool } from '../server/db.js';

const email = (process.env.REDEFINICAO_ADMIN_EMAIL || '').trim().toLowerCase();
const tokenHash = (process.env.REDEFINICAO_ADMIN_TOKEN_HASH || '').trim().toLowerCase();
const validadeBruta = Number(process.env.REDEFINICAO_ADMIN_VALIDADE_MIN);
const validadeMin = Number.isFinite(validadeBruta)
  ? Math.min(60, Math.max(5, Math.trunc(validadeBruta)))
  : REDEFINICAO_VALIDADE_MIN;

try {
  if (!email && !tokenHash) {
    console.log('[redefinicao-boot] sem envs de redefinição; nada a registrar.');
  } else if (!email || !/^[a-f0-9]{64}$/.test(tokenHash)) {
    console.error('[redefinicao-boot] envs de redefinição inválidas (e-mail ou hash sha256). Nada foi registrado.');
  } else {
    const r = await registrarTokenRedefinicaoAdminPorHash(email, tokenHash, validadeMin);
    if (r.registrado) {
      console.log(`[redefinicao-boot] token de redefinição registrado para ${r.email}; expira em ${validadeMin} min.`);
    } else {
      console.log(`[redefinicao-boot] token não registrado (${r.motivo}).`);
    }
  }
} catch (err) {
  console.error('[redefinicao-boot] falhou ao registrar:', err.message);
} finally {
  await fecharPool();
}
