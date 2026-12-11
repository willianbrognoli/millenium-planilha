import { test } from 'node:test';
import assert from 'node:assert/strict';
process.env.MCP_CHAVES = 'x=' + 'a'.repeat(24);
const { chaveDoModelo, decidir, lerBlocos, mesmaCor } = await import('../src/estoque.js');

const grade = [
  ['', '', '', 'IPHONE 14 128GB', '', '', '', '', '15 PRO 128GB'],
  ['', '', '', 'CORES', 'BATERIA', 'D/V', 'OBSERVAÇÕES', 'IMEI', 'COR', 'BATERIA', 'D/V', 'OBSERVAÇÕES'],
  ['', '', '', 'Preto', 88, '', '', 356789012345678, 'Titânio natural', 90, '', ''],
  ['', '', '', 'Preto', 91, 'Larissa', '', '', 'natural', 87, '', ''],
  ['', '', '', 'Roxo', 85, '', 'marcas', '', '0', '', '', ''],
  [],
  ['', '', '', '14 PRO MAX 1TB'],
  ['', '', '', 'COR', 'BATERIA', 'D/V', 'OBSERVAÇÕES'],
  ['', '', '', 'Roxo profundo', 100, '', ''],
];
const item = (titulo, o = {}) => ({ titulo, imei: '', cor: '', bateria: null, condicao: 'Seminovo', vendedor: 'Diego', ...o });

test('modelo e cor', () => {
  assert.equal(chaveDoModelo('IPHONE 14 128GB').chave, '14|128');
  assert.equal(chaveDoModelo('iPhone 15 Pro 128 GB Titânio natural Seminovo').chave, '15 pro|128');
  assert.equal(chaveDoModelo(' 13 pro max 1TB').chave, '13 pro max|1024');
  assert.ok(mesmaCor('Titânio natural', 'natural'));
  assert.ok(mesmaCor('Roxo profundo', 'Roxo'));
  assert.ok(!mesmaCor('Preto', 'Roxo'));
});

test('blocos', () => {
  const b = lerBlocos(grade);
  assert.deepEqual(b.map((x) => [x.chave, x.linhas.length, x.colImei]), [['14|128', 3, 7], ['15 pro|128', 2, null], ['14 pro max|1024', 1, null]]);
  assert.equal(b[0].linhas[0].imei, '356789012345678');
});

test('qual linha sai', () => {
  const b = lerBlocos(grade);
  const n = () => new Set();
  const r = (d) => (d.tipo === 'baixa' ? d.linha.linha : d.tipo);
  assert.equal(r(decidir(item('14 128 GB Preto Seminovo', { imei: '356789012345678' }), b, n())), 2);
  assert.equal(r(decidir(item('14 128 GB Roxo Seminovo'), b, n())), 4);
  assert.equal(r(decidir(item('14 128 GB Preto Seminovo', { bateria: 91 }), b, n())), 3);
  assert.equal(r(decidir(item('14 128 GB Preto Seminovo', { vendedor: 'Larissa vieira' }), b, n())), 3);
  assert.equal(r(decidir(item('14 128 GB Preto Seminovo'), b, n())), 2); // a única sem reserva
  assert.equal(r(decidir(item('iPhone 15 Pro 128 GB Titânio natural Seminovo'), b, n())), 'conferir');
  assert.equal(r(decidir(item('iPhone 15 Pro 128 GB Titânio natural Seminovo', { bateria: 87 }), b, n())), 3);
  assert.equal(r(decidir(item('iPhone 16 128 GB Preto Seminovo'), b, n())), 'conferir');
  assert.equal(r(decidir(item('iPhone 16 128 GB Preto', { condicao: 'Lacrado' }), b, n())), 'fora');
  assert.equal(r(decidir(item('14 128 GB Roxo Seminovo'), b, new Set([`${b[0].cabecalho}:${b[0].colCor}:4`]))), 'conferir');
});
