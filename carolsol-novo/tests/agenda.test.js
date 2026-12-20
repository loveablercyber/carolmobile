// Testes de slots e conflito da agenda única (funções puras, sem banco).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slotsLivres, sobrepoe, validarInicio } from '../server/precos.js';
import { instanteDeDataHoraLocal } from '../server/util.js';

const config = {
  expediente_seg_sex: '09:00-19:00',
  expediente_sab: '09:00-16:00',
  expediente_dom: 'fechado',
  slot_min: '30',
  antecedencia_min: '60',
};

// Segunda-feira 2026-12-21, "agora" = domingo anterior (tudo livre).
const agora = instanteDeDataHoraLocal('2026-12-20', '08:00');

test('sobreposição de intervalos [inicio, fim)', () => {
  const a = new Date('2026-12-21T12:00:00Z'), b = new Date('2026-12-21T13:00:00Z');
  const c = new Date('2026-12-21T13:00:00Z'), d = new Date('2026-12-21T14:00:00Z');
  assert.equal(sobrepoe(a, b, b, d), false); // encostado não conflita
  assert.equal(sobrepoe(a, b, c, d), false);
  assert.equal(sobrepoe(a, d, b, c), true);
  assert.equal(sobrepoe(b, c, a, d), true);
});

test('slots de 30 min respeitam o expediente seg–sex (9–19)', () => {
  const livres = slotsLivres({ data: '2026-12-21', duracaoMin: 60, config, agora });
  assert.equal(livres[0].hora, '09:00');
  assert.equal(livres.at(-1).hora, '18:00'); // 18:00 + 60min = 19:00
  assert.equal(livres.length, 19);
});

test('serviço longo (600 min) só cabe no início do dia útil', () => {
  const livres = slotsLivres({ data: '2026-12-21', duracaoMin: 600, config, agora });
  assert.deepEqual(livres.map((s) => s.hora), ['09:00']); // 09:00+10h=19:00
});

test('serviço de 720 min não cabe em nenhum dia', () => {
  assert.equal(slotsLivres({ data: '2026-12-21', duracaoMin: 720, config, agora }).length, 0);
  assert.equal(slotsLivres({ data: '2026-12-26', duracaoMin: 720, config, agora }).length, 0);
});

test('sábado fecha às 16h', () => {
  const livres = slotsLivres({ data: '2026-12-26', duracaoMin: 60, config, agora }); // sábado
  assert.equal(livres.at(-1).hora, '15:00');
});

test('domingo fechado', () => {
  assert.equal(slotsLivres({ data: '2026-12-27', duracaoMin: 60, config, agora }).length, 0);
});

test('horário ocupado bloqueia slots que se sobrepõem', () => {
  const ocupados = [{
    inicio: instanteDeDataHoraLocal('2026-12-21', '10:00'),
    fim: instanteDeDataHoraLocal('2026-12-21', '11:00'),
  }];
  const livres = slotsLivres({ data: '2026-12-21', duracaoMin: 60, ocupados, config, agora });
  const horas = livres.map((s) => s.hora);
  assert.ok(!horas.includes('09:30')); // 09:30–10:30 sobrepõe
  assert.ok(!horas.includes('10:00'));
  assert.ok(!horas.includes('10:30'));
  assert.ok(horas.includes('09:00'));  // 09:00–10:00 encosta, não sobrepõe
  assert.ok(horas.includes('11:00'));
});

test('antecedência mínima de 60 min filtra o dia atual', () => {
  const agoraSeg = instanteDeDataHoraLocal('2026-12-21', '10:15');
  const livres = slotsLivres({ data: '2026-12-21', duracaoMin: 30, config, agora: agoraSeg });
  assert.equal(livres[0].hora, '11:30'); // primeiro slot >= 11:15
});

test('validarInicio aceita slot livre e recusa conflito/fora do expediente', () => {
  const ocupados = [{
    inicio: instanteDeDataHoraLocal('2026-12-21', '10:00'),
    fim: instanteDeDataHoraLocal('2026-12-21', '11:00'),
  }];
  assert.equal(validarInicio({
    inicio: instanteDeDataHoraLocal('2026-12-21', '11:00'), duracaoMin: 60, ocupados, config, agora,
  }), true);
  assert.equal(validarInicio({
    inicio: instanteDeDataHoraLocal('2026-12-21', '10:30'), duracaoMin: 60, ocupados, config, agora,
  }), false);
  assert.equal(validarInicio({
    inicio: instanteDeDataHoraLocal('2026-12-21', '18:30'), duracaoMin: 60, ocupados, config, agora,
  }), false); // terminaria depois das 19h
});
