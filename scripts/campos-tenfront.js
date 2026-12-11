// Diagnóstico: quais campos a Tenfront manda nos produtos das vendas (procura IMEI/serial, cor, bateria).
// Uso: TENFRONT_CHAVE=... [TENFRONT_CABECALHO=Authorization] node scripts/campos-tenfront.js [dias]
// Não imprime dados de cliente: só nomes de campos, contagens e exemplos dos campos de aparelho.
const dias = Number(process.argv[2] || 7);
const desde = new Date(Date.now() - dias * 86_400_000).toISOString().slice(0, 10);
const q = new URLSearchParams({ concluida: 'sim', data_venda_inicial: desde, limit: '200', page: '1' });
const r = await fetch(`https://api.tenfront.com/v2/atendimentos?${q}`, {
  headers: { [process.env.TENFRONT_CABECALHO || 'Authorization']: process.env.TENFRONT_CHAVE, Accept: 'application/json' },
});
if (!r.ok) { console.error('Tenfront respondeu', r.status); process.exit(1); }
const { data = [] } = await r.json();

const chaves = (o, pre = '', fora = new Map()) => {
  for (const [k, v] of Object.entries(o ?? {})) {
    const nome = pre + k;
    if (v && typeof v === 'object' && !Array.isArray(v)) chaves(v, `${nome}.`, fora);
    else fora.set(nome, (fora.get(nome) ?? 0) + (v !== null && v !== '' && v !== undefined ? 1 : 0));
  }
  return fora;
};
const campos = new Map();
let aparelhos = 0;
const exemplos = [];
for (const v of data) for (const p of v.produtos ?? []) {
  if (String(p.product_type).toLowerCase() !== 'dispositivo') continue;
  aparelhos++;
  for (const [k, n] of chaves(p)) campos.set(k, (campos.get(k) ?? 0) + n);
  if (exemplos.length < 3) exemplos.push(p);
}
const interessa = /imei|serial|serie|cor|color|bateria|battery|saude|condi|estoque|sku|codigo/i;
console.log(`${data.length} vendas desde ${desde}, ${aparelhos} aparelhos vendidos`);
console.log('\nCampos do produto (preenchidos / total de aparelhos):');
for (const [k, n] of [...campos].sort()) console.log(`${interessa.test(k) ? '>>' : '  '} ${k}: ${n}/${aparelhos}`);
console.log('\nExemplos de aparelho (campos de interesse):');
for (const p of exemplos) console.log(Object.fromEntries([...chaves(p).keys()].filter((k) => interessa.test(k) || /nome|name|titulo/.test(k)).map((k) => [k, k.split('.').reduce((o, x) => o?.[x], p)])));
