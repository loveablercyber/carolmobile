// Parsing do webhook da Evolution (função pura, sem banco).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extrairEntrada } from '../server/whatsapp.js';

test('mensagem de texto simples', () => {
  const e = extrairEntrada({
    event: 'messages.upsert',
    data: {
      key: { remoteJid: '5514998373935@s.whatsapp.net', fromMe: false },
      message: { conversation: 'agendar' },
    },
  });
  assert.equal(e.telefone, '5514998373935');
  assert.equal(e.texto, 'agendar');
  assert.equal(e.deMim, false);
  assert.equal(e.grupo, false);
});

test('resposta de lista traz o rowId', () => {
  const e = extrairEntrada({
    data: {
      key: { remoteJid: '5514998373935@s.whatsapp.net', fromMe: false },
      message: {
        listResponseMessage: {
          title: 'Fita Adesiva',
          singleSelectReply: { selectedRowId: 'srv:abc-123' },
        },
      },
    },
  });
  assert.equal(e.selecaoId, 'srv:abc-123');
});

test('resposta de botão traz o buttonId', () => {
  const e = extrairEntrada({
    data: {
      key: { remoteJid: '5514998373935@s.whatsapp.net', fromMe: false },
      message: { buttonsResponseMessage: { selectedButtonId: 'nota_5', selectedDisplayText: '⭐⭐⭐⭐⭐' } },
    },
  });
  assert.equal(e.selecaoId, 'nota_5');
});

test('mensagem própria e de grupo são marcadas', () => {
  const propria = extrairEntrada({
    data: { key: { remoteJid: '5514998373935@s.whatsapp.net', fromMe: true }, message: { conversation: 'oi' } },
  });
  assert.equal(propria.deMim, true);
  const grupo = extrairEntrada({
    data: { key: { remoteJid: '123456@g.us', fromMe: false }, message: { conversation: 'oi' } },
  });
  assert.equal(grupo.grupo, true);
});
