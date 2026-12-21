// Testes da redefinição de senha do painel por link (parte pura, sem banco).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarNovaSenha, REDEFINICAO_VALIDADE_MIN } from '../server/auth.js';
import { gerarToken, hashToken } from '../server/util.js';

test('validade do link de redefinição é curta (15 min)', () => {
  assert.equal(REDEFINICAO_VALIDADE_MIN, 15);
});

test('nova senha: aceita senha válida com confirmação igual', () => {
  assert.equal(validarNovaSenha('senha-boa-123', 'senha-boa-123'), 'senha-boa-123');
  assert.equal(validarNovaSenha('senha-boa-123'), 'senha-boa-123');
});

test('nova senha: rejeita curta, longa demais e confirmação diferente', () => {
  assert.throws(() => validarNovaSenha('curta', 'curta'), /pelo menos 8/);
  assert.throws(() => validarNovaSenha('', ''), /pelo menos 8/);
  assert.throws(() => validarNovaSenha(null, null), /pelo menos 8/);
  assert.throws(() => validarNovaSenha('x'.repeat(201), 'x'.repeat(201)), /longa demais/);
  assert.throws(() => validarNovaSenha('senha-boa-123', 'senha-boa-124'), /não conferem/);
});

test('token do link: hash sha256 estável e diferente do token', () => {
  const token = gerarToken(32);
  const hash = hashToken(token);
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.notEqual(hash, token);
  assert.equal(hashToken(token), hash);
  assert.notEqual(hashToken(gerarToken(32)), hash);
});
