// Integridade dos dados do seed (catálogo convertido) — sem banco.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOGO } from '../scripts/seed.js';

function servico(codigo) {
  const s = CATALOGO.servicos.find((x) => x.codigo === codigo);
  assert.ok(s, `serviço ${codigo} existe`);
  return s;
}

test('categorias do contrato', () => {
  assert.deepEqual(
    CATALOGO.categorias.map((c) => c.codigo),
    ['mega-hair', 'aplicacao', 'manutencao', 'tratamentos', 'coloracao-corte', 'avaliacao']);
});

test('combos têm grade completa 2×6 com preços reais', () => {
  for (const codigo of ['combo-fita', 'combo-ponto', 'combo-entrelace', 'combo-micro']) {
    const s = servico(codigo);
    assert.equal(s.grade.length, 12, codigo);
    assert.equal(s.precisa_avaliacao, true, codigo);
    assert.equal(new Set(s.grade.map((g) => `${g.comprimento}|${g.gramas}`)).size, 12);
  }
  const fita = servico('combo-fita');
  assert.equal(fita.grade.find((g) => g.comprimento === '60/65/70 cm' && g.gramas === 100).preco, 440);
  assert.equal(fita.grade.find((g) => g.comprimento === '75/80 cm' && g.gramas === 350).preco, 1330);
  assert.equal(fita.sinal_tipo, 'nenhum');
  const micro = servico('combo-micro');
  assert.equal(micro.grade.find((g) => g.comprimento === '75/80 cm' && g.gramas === 200).preco, 1380);
  assert.equal(micro.sinal_tipo, 'percentual');
  assert.equal(micro.sinal_valor, 50);
  assert.equal(servico('combo-ponto').sinal_valor, 50);
  assert.equal(servico('combo-entrelace').duracao_min, 360);
});

test('mão de obra com ajustes', () => {
  assert.equal(servico('aplicacao-fita').ajustes.length, 4);
  assert.equal(servico('aplicacao-ponto').ajustes.find((a) => a.rotulo === 'Até 10 telas').preco, 320);
  assert.equal(servico('aplicacao-entrelace').preco_base, 360);
  assert.equal(servico('aplicacao-micro').ajustes.find((a) => a.rotulo === '350g').preco, 1750);
});

test('manutenção com ajustes e retorno', () => {
  assert.equal(servico('manutencao-fita').ajustes.length, 9);
  assert.equal(servico('manutencao-fita').retorno_dias, 40);
  assert.equal(servico('manutencao-ponto').retorno_dias, 50);
  assert.equal(servico('manutencao-entrelace').preco_base, 430);
  assert.equal(servico('manutencao-entrelace').duracao_min, 720);
  const micro = servico('manutencao-micro');
  assert.equal(micro.ajustes.length, 18);
  assert.equal(micro.ajustes.find((a) => a.rotulo.includes('remoção + aplicação 350g')).preco, 2070);
  assert.equal(micro.ajustes.find((a) => a.rotulo.includes('remoção + aplicação 350g')).duracao_min, 720);
});

test('tratamentos com sinal 30% e ajustes de comprimento', () => {
  for (const codigo of ['acidificacao', 'blindagem', 'botox-organic', 'selante-blond', 'espelhamento-3d']) {
    const s = servico(codigo);
    assert.equal(s.sinal_tipo, 'percentual', codigo);
    assert.equal(s.sinal_valor, 30, codigo);
    assert.equal(s.ajustes.length, 3, codigo);
    assert.equal(s.retorno_dias, 45, codigo);
  }
  assert.equal(servico('selante-blond').precisa_avaliacao, true);
  assert.equal(servico('acidificacao').ajustes[2].duracao_min, 150);
  assert.equal(servico('selante-blond').ajustes[2].duracao_min, 210);
});

test('coloração por tubos e corte fixo', () => {
  const coloracao = servico('coloracao');
  assert.equal(coloracao.ajustes.length, 5);
  assert.equal(coloracao.ajustes[4].preco, 370);
  assert.equal(coloracao.ajustes[4].duracao_min, 240);
  assert.equal(servico('corte').preco_base, 180);
  assert.equal(servico('corte').duracao_min, 90);
});

test('avaliação: 15 min, R$ 40', () => {
  const av = servico('avaliacao-alongamento');
  assert.equal(av.duracao_min, 15);
  assert.equal(av.preco_base, 40);
  assert.equal(av.sinal_valor, 40);
});

test('opcionais e ligações', () => {
  assert.equal(CATALOGO.opcionais.length, 4);
  const coloracao = CATALOGO.opcionais.find((o) => o.codigo === 'coloracao-opcional');
  assert.equal(coloracao.ajustes.length, 5);
  assert.equal(coloracao.ajustes[1].preco, 190);
  assert.equal(CATALOGO.opcionais.find((o) => o.codigo === 'lavagem-escova').preco, 50);
  for (const codigo of ['combo-fita', 'combo-micro', 'aplicacao-fita', 'aplicacao-micro']) {
    assert.deepEqual(servico(codigo).opcionais,
      ['retirada-mega', 'coloracao-opcional', 'lavagem-escova', 'tratamento-opcional'], codigo);
  }
  const codigosOpcionais = new Set(CATALOGO.opcionais.map((o) => o.codigo));
  for (const s of CATALOGO.servicos) {
    for (const o of s.opcionais ?? []) assert.ok(codigosOpcionais.has(o), `${s.codigo} -> ${o}`);
    assert.equal(s.garantia_dias, 30, s.codigo);
  }
});

test('todo serviço pertence a uma categoria existente', () => {
  const categorias = new Set(CATALOGO.categorias.map((c) => c.codigo));
  for (const s of CATALOGO.servicos) assert.ok(categorias.has(s.categoria), s.codigo);
  assert.equal(CATALOGO.servicos.length, 20);
});
