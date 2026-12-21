// Reset seguro da senha do Painel da Carol (admin).
// Uso: ADMIN_EMAIL=ola@carolsol.com.br ADMIN_RESET_PASSWORD='<nova senha>' node scripts/reset-admin-senha.js
// - Atualiza o hash no banco (trocar a variável ADMIN_INITIAL_PASSWORD NÃO troca a senha,
//   porque o seed só cria o admin se ele ainda não existir).
// - Marca trocar_senha=true: a Carol troca a senha no primeiro acesso.
// - Apaga as sessões admin existentes.
// A senha nova nunca é impressa nem registrada em log.
import { query, queryUm, fecharPool } from '../server/db.js';
import { hashSenha } from '../server/auth.js';

const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const novaSenha = process.env.ADMIN_RESET_PASSWORD || '';

if (!email) {
  console.error('[reset-admin] ADMIN_EMAIL não definida. Nada foi feito.');
  process.exit(1);
}
if (novaSenha.length < 8) {
  console.error('[reset-admin] ADMIN_RESET_PASSWORD precisa de pelo menos 8 caracteres. Nada foi feito.');
  process.exit(1);
}

try {
  const admin = await queryUm('select id, email from admin_usuarios where email = $1', [email]);
  if (!admin) {
    console.error(`[reset-admin] Admin ${email} não encontrado. Nada foi feito.`);
    process.exit(1);
  }
  await query('update admin_usuarios set senha_hash = $1, trocar_senha = true where id = $2',
    [await hashSenha(novaSenha), admin.id]);
  await query('delete from sessoes_admin where admin_id = $1', [admin.id]);
  console.log(`[reset-admin] Senha do admin ${email} redefinida. Troca obrigatória no próximo acesso; sessões encerradas.`);
} finally {
  await fecharPool();
}
