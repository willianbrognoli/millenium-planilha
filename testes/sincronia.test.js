import { test } from 'node:test';
import assert from 'node:assert/strict';
process.env.MCP_CHAVES = 'x=' + 'a'.repeat(24);
const { planejar } = await import('../src/sincronia.js');
const desde = '2026-01-10T00:00:00-03:00', antes = '2025-12-01T12:00:00-03:00', dep = '2026-01-12T12:00:00-03:00';
let n = 1;
const L = (o) => ({ linha: ++n, modelo: 'iPhone 14', gb: '128 GB', cor: 'Preto', bateria: 88, reservado: '', observacao: '', imei: '', situacao: 'Disponível', loja: '', ...o });
let k = 0;
const U = (o) => ({ id: `u${++k}`, imei: '', modelo: 'iPhone 14', gb: '128 GB', cor: 'Preto', bateria: 88, condicao: 'Seminovo', entrada: antes, situacao: 'fora_de_estoque', saiu_em: dep, saida_tipo: 'venda', vendedor: 'Kauan', ...o });
const I = '356789012345678';
const conta = (r) => Object.fromEntries(Object.entries(r).filter(([, v]) => v.length).map(([c, v]) => [c, v.length]));

test('IMEI manda, mesmo com outro igual', () => {
  const a = L(), b = L({ imei: I, bateria: 70 });
  const r = planejar([a, b], [U({ imei: I })], { desde });
  assert.equal(r.saidas[0].linha, b); assert.deepEqual(conta(r), { saidas: 1 });
});
test('iguais sem diferença: sai um só; duas vendas, dois', () => {
  const ls = [L(), L(), L()];
  assert.deepEqual(conta(planejar(ls, [U()], { desde })), { saidas: 1 });
  const r = planejar(ls, [U(), U()], { desde });
  assert.notEqual(r.saidas[0].linha, r.saidas[1].linha);
});
test('dúvida não mexe: observação diferente, bateria que não bate, bateria que falta', () => {
  assert.deepEqual(conta(planejar([L(), L({ observacao: 'marcas' })], [U()], { desde })), { conferir: 1 });
  assert.deepEqual(conta(planejar([L({ bateria: 91 })], [U()], { desde })), { conferir: 1 });
  assert.deepEqual(conta(planejar([L({ bateria: 91 }), L({ bateria: 80 })], [U({ bateria: null })], { desde })), { conferir: 1 });
});
test('reserva de quem vendeu vem primeiro; de outro vendedor fica', () => {
  const ana = L({ reservado: 'Ana' }), kauan = L({ reservado: 'KAUAN' }), livre = L();
  assert.equal(planejar([ana, kauan, livre], [U()], { desde }).saidas[0].linha, kauan);
  assert.equal(planejar([ana, livre], [U()], { desde }).saidas[0].linha, livre);
});
test('entrada só a partir do dia de ligar; já registrada ou repetida não', () => {
  const e = (o) => U({ situacao: 'em_estoque', saiu_em: null, imei: I, entrada: dep, ...o });
  assert.deepEqual(conta(planejar([], [e()], { desde })), { entradas: 1 });
  assert.deepEqual(conta(planejar([], [e({ entrada: antes })], { desde })), {});
  assert.deepEqual(conta(planejar([], [e({ condicao: 'Novo' })], { desde })), {});
  assert.deepEqual(conta(planejar([L({ imei: I })], [e()], { desde })), {});
  assert.deepEqual(conta(planejar([], [e({ imei: '' })], { desde })), { conferir: 1 });
});
test('bateria trocada, venda cancelada, já tratada e saída antiga', () => {
  const e = U({ situacao: 'em_estoque', saiu_em: null, imei: I, bateria: 100 });
  assert.deepEqual(conta(planejar([L({ imei: I })], [e], { desde })), { baterias: 1 });
  assert.deepEqual(conta(planejar([L({ imei: I, situacao: 'Vendido' })], [e], { desde })), { voltaram: 1 });
  const v = U();
  assert.deepEqual(conta(planejar([L()], [v], { desde, feitos: new Set([v.id]) })), {});
  assert.deepEqual(conta(planejar([L()], [U({ saiu_em: antes })], { desde })), {});
});
test('bateria escrita com %', () => {
  assert.deepEqual(conta(planejar([L({ bateria: '88%' }), L({ bateria: '91%' })], [U()], { desde })), { saidas: 1 });
});
