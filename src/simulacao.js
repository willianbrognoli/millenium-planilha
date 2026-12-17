// Teste da planilha nova (Willian 17/12/2026): reproduz os dias desde SIMULAR_DESDE com IMEI e bateria reais e escreve
// só no log. NÃO grava na planilha nem na Tenfront: usa apenas consultas. Roda uma vez quando o app sobe.
import { estoqueBruto, vendasBrutas } from './tenfront.js';
import { planejar, unidadeDaTenfront } from './sincronia.js';

const PLANILHA = process.env.SIMULAR_PLANILHA ?? '1UuWWVwvGaxpt3h4KPPZ0jbLqaHCDNMGH6fq-IbV6gZE';
const DESDE = process.env.SIMULAR_DESDE ?? '2026-12-12T09:00:00-03:00';

export function lerCsv(s) {
  const linhas = [[]]; let campo = '', dentro = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (dentro) { if (c !== '"') campo += c; else if (s[i + 1] === '"') { campo += '"'; i++; } else dentro = false; continue; }
    if (c === '"') dentro = true;
    else if (c === ',' || c === '\n') { linhas.at(-1).push(campo); campo = ''; if (c === '\n') linhas.push([]); }
    else if (c !== '\r') campo += c;
  }
  linhas.at(-1).push(campo);
  return linhas;
}

export function linhasDaPlanilha(csv) {
  const [cab, ...resto] = lerCsv(csv);
  const col = (n) => cab.findIndex((c) => c.trim().toLowerCase().startsWith(n));
  const c = { modelo: col('modelo'), gb: col('gb'), cor: col('cor'), bateria: col('bateria'), reservado: col('reservado'), observacao: col('observa'), imei: col('imei'), situacao: col('situa'), loja: col('loja') };
  if (Object.values(c).some((i) => i < 0)) throw new Error('a aba Estoque mudou de colunas');
  return resto.map((l, i) => ({ linha: i + 2, ...Object.fromEntries(Object.entries(c).map(([k, n]) => [k, l[n] ?? ''])) })).filter((l) => l.modelo.trim());
}

const contar = (lista, f) => lista.reduce((o, x) => { const k = f(x); o[k] = (o[k] ?? 0) + 1; return o; }, {});

export async function simular(buscador = fetch) {
  const r = await fetch(`https://docs.google.com/spreadsheets/d/${PLANILHA}/gviz/tq?tqx=out:csv&sheet=Estoque`, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`a planilha não abriu (${r.status})`);
  const linhas = linhasDaPlanilha(await r.text());
  const vendedor = new Map((await vendasBrutas(DESDE.slice(0, 10), buscador)).map((v) => [String(v.id), typeof v.vendedor === 'object' ? v.vendedor?.nome : v.vendedor]));
  const brutas = (await estoqueBruto(buscador, { situacao: 'todas', atualizado_desde: DESDE }))
    .filter((x) => !x.excluido_em && (String(x.grupo).toLowerCase() === 'celular' || x.product_type === 'dispositivo'));
  const unidades = brutas.map((x) => unidadeDaTenfront(x, (id) => vendedor.get(String(id)) ?? ''));
  const p = planejar(linhas, unidades, { desde: DESDE });
  const ini = new Date(DESDE).getTime();
  const sairam = unidades.filter((u) => u.situacao === 'fora_de_estoque' && u.saiu_em && new Date(u.saiu_em).getTime() >= ini);
  const semi = sairam.filter((u) => /semi/i.test(u.condicao));
  const com = (l, f) => l.filter(f).length;
  const temImei = (u) => /\d{14,}/.test(u.imei), temBat = (u) => u.bateria !== null && u.bateria !== '';
  return {
    planilha: linhas.length, unidades: unidades.length, sairam: sairam.length, como_sairam: contar(sairam, (u) => u.saida_tipo),
    seminovos: { total: semi.length, com_imei: com(semi, temImei), com_bateria: com(semi, temBat) },
    plano: Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v.length])),
    saidas_por: contar(p.saidas, (x) => x.por.replace(/\(\d+/, '(N')),
    conferir_por: contar(p.conferir, (x) => x.motivo.replace(/^\d+/, 'N')), fora_por: contar(p.fora, (x) => x.motivo),
    conferir_sem_bateria: com(p.conferir, (x) => !temBat(x.unidade)), entradas_sem_bateria: com(p.entradas, (x) => !temBat(x.unidade)),
    idade_do_que_nao_estava: contar(p.conferir.filter((x) => /não está/.test(x.motivo)), (x) => { const d = (ini - new Date(x.unidade.entrada).getTime()) / 864e5; return d < 3 ? 'ate 3 dias antes' : d < 15 ? '3 a 15 dias' : d < 60 ? '15 a 60 dias' : 'mais de 60 dias'; }),
  };
}

export function agendarSimulacao() {
  if (process.env.SIMULAR === 'nao') return;
  setTimeout(() => simular().then((r) => console.log(`[simulacao] ${JSON.stringify(r)}`), (e) => console.error(`[simulacao] erro: ${e.message}`)), 90_000);
}
