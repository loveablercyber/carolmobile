// Testes de autenticação e utilidades (sem banco).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gerarCodigo6, hashSenha, verificarSenha, assinarToken, verificarAssinatura } from '../server/auth.js';
import {
  normalizarTelefone, formatarTelefone, instanteDeDataHoraLocal, dataLocalDe,
  horaLocalDe, diaSemanaDe, somarDias, formatarDuracao, expedienteDoDia,
} from '../server/util.js';

process.env.SESSION_SECRET = 'segredo-de-teste';

test('código de acesso tem 6 dígitos', () => {
  for (let i = 0; i < 50; i++) assert.match(gerarCodigo6(), /^\d{6}$/);
});

test('senha scrypt: hash verifica e senha errada falha', async () => {
  const hash = await hashSenha('senha-secreta-123');
  assert.match(hash, /^scrypt\$/);
  assert.equal(await verificarSenha('senha-secreta-123', hash), true);
  assert.equal(await verificarSenha('outra-senha', hash), false);
  assert.equal(await verificarSenha('senha-secreta-123', 'lixo'), false);
});

test('cookie assinado: assinatura válida passa, adulterada não', () => {
  const assinado = assinarToken('token-abc');
  assert.equal(verificarAssinatura(assinado), 'token-abc');
  assert.equal(verificarAssinatura(assinado.replace('token-abc', 'token-xyz')), null);
  assert.equal(verificarAssinatura('sem-assinatura'), null);
  assert.equal(verificarAssinatura(null), null);
});

test('telefone: normaliza com DDI 55 e rejeita inválidos', () => {
  assert.equal(normalizarTelefone('(14) 99837-3935'), '5514998373935');
  assert.equal(normalizarTelefone('5514998373935'), '5514998373935');
  assert.equal(normalizarTelefone('14 3232-1010'), '551432321010');
  assert.equal(normalizarTelefone('123'), null);
  assert.equal(normalizarTelefone('(00) 99837-3935'), null);
  assert.equal(normalizarTelefone(''), null);
  assert.equal(formatarTelefone('5514998373935'), '(14) 99837-3935');
});

test('datas America/Sao_Paulo: ida e volta', () => {
  const instante = instanteDeDataHoraLocal('2026-12-21', '09:30');
  assert.equal(dataLocalDe(instante), '2026-12-21');
  assert.equal(horaLocalDe(instante), '09:30');
  assert.equal(instante.toISOString(), '2026-12-21T12:30:00.000Z'); // UTC-3
});

test('dia da semana e soma de dias', () => {
  assert.equal(diaSemanaDe('2026-12-21'), 1); // segunda
  assert.equal(diaSemanaDe('2026-12-26'), 6); // sábado
  assert.equal(diaSemanaDe('2026-12-27'), 0); // domingo
  assert.equal(somarDias('2026-12-31', 1), '2027-01-01');
  assert.equal(somarDias('2026-12-21', -7), '2026-12-14');
});

test('expediente por dia da semana', () => {
  const config = { expediente_seg_sex: '09:00-19:00', expediente_sab: '09:00-16:00', expediente_dom: 'fechado' };
  assert.deepEqual(expedienteDoDia('2026-12-21', config), { abre: '09:00', fecha: '19:00' });
  assert.deepEqual(expedienteDoDia('2026-12-26', config), { abre: '09:00', fecha: '16:00' });
  assert.equal(expedienteDoDia('2026-12-27', config), null);
});

test('formatação de duração', () => {
  assert.equal(formatarDuracao(15), '15 min');
  assert.equal(formatarDuracao(90), '1h30');
  assert.equal(formatarDuracao(600), '10h');
  assert.equal(formatarDuracao(720), '12h');
});
