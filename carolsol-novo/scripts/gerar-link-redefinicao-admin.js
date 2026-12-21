// Gera um link de redefinição de senha do Painel da Carol (uso único, 15 min).
// Uso (com DATABASE_URL do ambiente alvo):
//   ADMIN_EMAIL=ola@carolsol.com.br APP_URL=https://novo.carolsol.com.br \
//     node scripts/gerar-link-redefinicao-admin.js
// Imprime a URL completa uma única vez para o operador repassar com segurança.
// No banco fica apenas o hash do token; gerar um link novo invalida o anterior.
import { gerarTokenRedefinicaoAdmin } from '../server/auth.js';
import { fecharPool } from '../server/db.js';

const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const appUrl = (process.env.APP_URL || 'https://novo.carolsol.com.br').replace(/\/+$/, '');

if (!email) {
  console.error('[gerar-link] ADMIN_EMAIL não definida. Nada foi feito.');
  process.exit(1);
}

try {
  const { token, email: conta, expira_em } = await gerarTokenRedefinicaoAdmin(email);
  console.log(`[gerar-link] Link de redefinição para ${conta} (uso único, expira em ${expira_em}):`);
  console.log(`${appUrl}/redefinir-senha?token=${token}`);
} catch (err) {
  console.error('[gerar-link] falhou:', err.message);
  process.exitCode = 1;
} finally {
  await fecharPool();
}
