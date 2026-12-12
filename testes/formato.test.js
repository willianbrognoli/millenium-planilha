import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nomeProprio, telefoneBR } from '../src/formato.js';
test('nome próprio', () => {
  assert.equal(nomeProprio('CEZAR EDUARDO marcante'), 'Cezar Eduardo Marcante');
  assert.equal(nomeProprio('  flavio josé GOMES da silva '), 'Flavio José Gomes da Silva');
  assert.equal(nomeProprio("joão d'avila santos-lima"), "João D'Avila Santos-Lima");
  assert.equal(nomeProprio(''), '');
});
test('telefone', () => {
  assert.equal(telefoneBR('11977334489'), '(11) 97733-4489');
  assert.equal(telefoneBR('5511977334489'), '(11) 97733-4489');
  assert.equal(telefoneBR('1133334444'), '(11) 3333-4444');
  assert.equal(telefoneBR('123'), '123');
  assert.equal(telefoneBR(''), '');
});
