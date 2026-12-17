// Leitura das vendas da Tenfront (mesma API que o Chamo usa para a Millenium):
//   GET /v2/atendimentos?concluida=sim&data_venda_inicial=AAAA-MM-DD&limit=200&page=N, chave num cabeçalho;
//   resposta { data: [...], page_info: { has_next, cursor } }. Limite: 10 consultas/min POR CHAVE (o Chamo usa a mesma
//   chave), então toda consulta passa por uma fila com 6,5 s entre uma e outra.
import { config } from './config.js';
import { dataHoraSP } from './datas.js';

const POR_PAGINA = 200;
const MAX_PAGINAS = 60;
const INTERVALO_MS = Number(process.env.TENFRONT_INTERVALO_MS ?? 6500);
const CACHE_MS = 120_000;

export class ErroTenfront extends Error {}

let fila = Promise.resolve();
let ultimaChamada = 0;
function naFila(fn) {
  const p = fila.then(async () => {
    const espera = ultimaChamada + INTERVALO_MS - Date.now();
    if (espera > 0) await new Promise((r) => setTimeout(r, espera));
    try { return await fn(); } finally { ultimaChamada = Date.now(); }
  });
  fila = p.catch(() => {});
  return p;
}

async function chamar(caminho, buscador) {
  return naFila(async () => {
    let r;
    try {
      r = await buscador(`${config.tenfront.api}${caminho}`, {
        headers: { [config.tenfront.cabecalho]: config.tenfront.chave, Accept: 'application/json' },
        signal: AbortSignal.timeout(60_000),
      });
    } catch { throw new ErroTenfront('a Tenfront não respondeu'); }
    if ([401, 402, 403].includes(r.status)) throw new ErroTenfront('chave recusada pela Tenfront (confira TENFRONT_CHAVE e TENFRONT_CABECALHO)');
    if (r.status === 429) throw new ErroTenfront('limite de consultas da Tenfront atingido; tente de novo em 1 minuto');
    if (!r.ok) throw new ErroTenfront(`a Tenfront respondeu com erro ${r.status}`);
    try { return await r.json(); } catch { throw new ErroTenfront('a Tenfront respondeu algo que não é JSON'); }
  });
}

const cache = new Map();
export const limparCache = () => cache.clear();

// Vendas brutas com data_venda >= desde (AAAA-MM-DD), todas as páginas.
export async function vendasBrutas(desde, buscador = fetch) {
  const c = cache.get(desde);
  if (c && Date.now() - c.em < CACHE_MS) return c.vendas;
  const todas = [];
  const vistos = new Set();
  let cursor = '';
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const q = new URLSearchParams({ concluida: 'sim', data_venda_inicial: desde, limit: String(POR_PAGINA), page: String(pagina) });
    if (cursor) q.set('cursor', cursor);
    const r = await chamar(`/atendimentos?${q}`, buscador);
    if (!Array.isArray(r?.data)) throw new ErroTenfront('a Tenfront respondeu sem a lista de vendas (a API mudou?)');
    let novas = 0;
    for (const v of r.data) {
      const id = String(v?.id ?? '');
      if (!id || vistos.has(id)) continue;
      vistos.add(id); todas.push(v); novas++;
    }
    if (r.page_info?.has_next !== true) {
      cache.set(desde, { em: Date.now(), vendas: todas });
      return todas;
    }
    cursor = texto(r.page_info?.cursor);
    if (!novas) throw new ErroTenfront('a Tenfront diz que tem mais páginas, mas repetiu a mesma: lista cortada');
  }
  throw new ErroTenfront(`mais de ${MAX_PAGINAS * POR_PAGINA} vendas no período: diminua o período`);
}

// Estoque identificado (uma unidade por IMEI) da Tenfront, todas as páginas pelo cursor.
// filtros (opcional): { situacao: 'todas', atualizado_desde: ISO } traz também o que já saiu, só do que mudou.
export async function estoqueBruto(buscador = fetch, filtros = {}) {
  const todos = [];
  const vistos = new Set();
  let cursor = '';
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const q = new URLSearchParams({ ...filtros, limit: String(POR_PAGINA) });
    if (cursor) q.set('cursor', cursor);
    const r = await chamar(`/estoque-identificado?${q}`, buscador);
    if (!Array.isArray(r?.data)) throw new ErroTenfront('a Tenfront respondeu sem a lista do estoque (a API mudou?)');
    let novos = 0;
    for (const x of r.data) {
      const id = String(x?.id ?? '');
      if (!id || vistos.has(id)) continue;
      vistos.add(id); todos.push(x); novos++;
    }
    if (r.page_info?.has_next !== true) return todos;
    cursor = texto(r.page_info?.cursor);
    if (!novos || !cursor) throw new ErroTenfront('a Tenfront repetiu a mesma página do estoque: lista cortada');
  }
  throw new ErroTenfront(`mais de ${MAX_PAGINAS * POR_PAGINA} itens no estoque`);
}

const texto = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim() : '');
const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const pessoa = (x) => (typeof x === 'object' && x ? texto(x.nome ?? x.name) : texto(x));

export function dataTenfront(valor) {
  const s = texto(valor);
  if (!s) return null;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00-03:00`) : new Date(s.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function situacao(v) {
  const s = texto(v.status).toLowerCase();
  if (v.cancelado_em || /cancel|estorn|devol/.test(s)) return 'cancelada';
  return ['concluido', 'concluida', 'concluído'].includes(s) ? 'concluída' : (s || 'pendente');
}

function nomeProduto(p) {
  return texto(p.nome) || texto(p.name) || texto(p.titulo) || texto(p.descricao) || texto(p.produto_nome) || texto(p.produto?.nome) || texto(p.produto?.titulo);
}

// Venda no formato do app (o que vai para a planilha e para a IA).
export function normalizar(v) {
  const quando = dataTenfront(v?.data_venda);
  const id = texto(v?.id);
  if (!id || !quando) return null;
  const c = v.cliente ?? {};
  const centavos = num(v.valor_total_cents) ?? num(v.totais?.valor_total_cents);
  const valor = centavos !== null ? centavos / 100 : num(v.valor_total) ?? num(v.total) ?? num(v.valor);
  const produtos = (v.produtos ?? []).filter(Boolean)
    .map((p) => ({ nome: nomeProduto(p), aparelho: texto(p.product_type).toLowerCase() === 'dispositivo', qtd: num(p.quantidade ?? p.qtd) ?? 1 }))
    .filter((p) => p.nome)
    .sort((a, b) => Number(b.aparelho) - Number(a.aparelho));
  const data = dataHoraSP(quando);
  return {
    id,
    codigo: texto(v.codigo) || texto(v.cod_atendimento) || '',
    data,
    dia: data.slice(0, 10),
    cliente: texto(c.nome) || texto(c.name) || texto(v.cliente_nome) || '',
    telefone: (texto(c.telefone) || texto(c.celular) || texto(c.whatsapp)).replace(/\D/g, ''),
    vendedor: pessoa(v.vendedor),
    atendente: pessoa(v.atendente),
    produtos: produtos.map((p) => (p.qtd > 1 ? `${p.qtd}x ${p.nome}` : p.nome)).join(' + ').slice(0, 500),
    tem_aparelho: produtos.some((p) => p.aparelho),
    valor,
    situacao: situacao(v),
  };
}

// Vendas normalizadas entre dois dias (inclusive), mais antigas primeiro.
export async function listarVendas({ desde, ate }, buscador = fetch) {
  const brutas = await vendasBrutas(desde, buscador);
  const vendas = [];
  let semData = 0;
  for (const b of brutas) {
    const v = normalizar(b);
    if (!v) { semData++; continue; }
    if (v.dia < desde || (ate && v.dia > ate)) continue;
    vendas.push(v);
  }
  vendas.sort((a, b) => a.data.localeCompare(b.data) || a.id.localeCompare(b.id));
  return { vendas, sem_data: semData };
}
