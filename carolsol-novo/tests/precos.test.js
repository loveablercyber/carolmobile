// Testes do motor de preço/tempo/sinal (funções puras, sem banco).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularPrecoTempo, calcularSinal } from '../server/precos.js';

const servicoCombo = {
  nome: 'Microcápsula com material', duracao_min: 600,
  sinal_tipo: 'percentual', sinal_valor: 50,
};
const gradeMicro = { comprimento: '75/80 cm', gramas: 200, preco: 1380 };
const retirada = { opcional: { id: 'op1', nome: 'Retirada do mega atual', preco: 80, duracao_min: 40 }, ajuste: null };
const coloracao2Tubos = {
  opcional: { id: 'op2', nome: 'Coloração', preco: 130, duracao_min: 60 },
  ajuste: { rotulo: 'Tinta do salão — 2 tubos', preco: 250, duracao_min: 60 },
};

test('grade + opcionais: preço e tempo somam', () => {
  const r = calcularPrecoTempo({ servico: servicoCombo, grade: gradeMicro, opcionais: [retirada, coloracao2Tubos] });
  assert.equal(r.precoTotal, 1380 + 80 + 250);
  assert.equal(r.duracaoMin, 600 + 40 + 60);
  assert.equal(r.detalheBase.tipo, 'grade');
  assert.equal(r.itensOpcionais.length, 2);
  assert.equal(r.itensOpcionais[1].rotulo_ajuste, 'Tinta do salão — 2 tubos');
});

test('ajuste substitui preço e duração base', () => {
  const servico = { nome: 'Coloração', duracao_min: 120, preco_base: 130 };
  const ajuste = { rotulo: 'Tinta do salão — 3 tubos', preco: 310, duracao_min: 210 };
  const r = calcularPrecoTempo({ servico, ajuste, opcionais: [] });
  assert.equal(r.precoTotal, 310);
  assert.equal(r.duracaoMin, 210);
});

test('ajuste sem duração mantém a duração base', () => {
  const servico = { nome: 'Serviço', duracao_min: 90, preco_base: 100 };
  const r = calcularPrecoTempo({ servico, ajuste: { rotulo: 'Opção', preco: 150, duracao_min: null } });
  assert.equal(r.duracaoMin, 90);
  assert.equal(r.precoTotal, 150);
});

test('preço fixo sem grade/ajuste usa preco_base', () => {
  const servico = { nome: 'Corte', duracao_min: 90, preco_base: 180 };
  const r = calcularPrecoTempo({ servico, opcionais: [{ opcional: { nome: 'Tratamento', preco: 90, duracao_min: 40 }, ajuste: null }] });
  assert.equal(r.precoTotal, 270);
  assert.equal(r.duracaoMin, 130);
});

test('serviço sem preço definido gera erro', () => {
  assert.throws(() => calcularPrecoTempo({ servico: { duracao_min: 60, preco_base: null } }));
});

test('sinal percentual: 50% do total (microcápsula)', () => {
  const s = calcularSinal(servicoCombo, 1710);
  assert.equal(s.valor, 855);
  assert.equal(s.exigido, true);
});

test('sinal percentual: 30% dos tratamentos', () => {
  const s = calcularSinal({ sinal_tipo: 'percentual', sinal_valor: 30 }, 250);
  assert.equal(s.valor, 75);
});

test('sinal fixo: R$ 50 (ponto/entrelace)', () => {
  const s = calcularSinal({ sinal_tipo: 'fixo', sinal_valor: 50 }, 500);
  assert.equal(s.valor, 50);
  assert.equal(s.exigido, true);
});

test('sinal fixo nunca passa do total', () => {
  const s = calcularSinal({ sinal_tipo: 'fixo', sinal_valor: 50 }, 40);
  assert.equal(s.valor, 40);
});

test('sinal da avaliação: R$ 40 fixos', () => {
  const s = calcularSinal({ sinal_tipo: 'fixo', sinal_valor: 40 }, 40);
  assert.equal(s.valor, 40);
});

test('sem sinal: fita combo (sinal 0)', () => {
  const s = calcularSinal({ sinal_tipo: 'nenhum', sinal_valor: 0 }, 660);
  assert.equal(s.valor, 0);
  assert.equal(s.exigido, false);
});

test('arredondamento de centavos', () => {
  const s = calcularSinal({ sinal_tipo: 'percentual', sinal_valor: 30 }, 199.99);
  assert.equal(s.valor, 60);
});
