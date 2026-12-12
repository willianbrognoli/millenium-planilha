// Espelho do estoque da Tenfront (Eduardo 12/12): uma aba com UMA LINHA POR APARELHO em estoque (celulares do
// /v2/estoque-identificado, quantidade > 0), em ordem de modelo, GB, condição e cor. A aba é reescrita inteira a cada
// rodada (a Tenfront recomenda estoque no máximo a cada 30 min). As colunas da loja (Reserva e Observação da loja)
// ficam guardadas pelo IMEI: quem preenche não perde quando a aba atualiza; aparelho que saiu leva junto a anotação.
import { nomeProprio } from './formato.js';
import { config } from './config.js';
import { dataHoraSP } from './datas.js';
import * as sheets from './sheets.js';
import { estoqueBruto } from './tenfront.js';

export const COLUNAS = ['IMEI', 'Modelo', 'GB', 'Cor', 'Bateria %', 'Condição', 'Local', 'Preço de venda', 'Custo', 'Entrada', 'Dias em estoque',
  'De quem veio', 'Observação Tenfront', 'Reserva (loja)', 'Observação (loja)', 'Atualizado em'];
const ULTIMA = String.fromCharCode(64 + COLUNAS.length); // P
const DA_LOJA = ['Reserva (loja)', 'Observação (loja)'].map((c) => COLUNAS.indexOf(c));
const COL_IMEI = 0;

const texto = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim() : '');
const reais = (c) => (c === null || c === undefined || c === '' || !Number.isFinite(Number(c)) ? '' : Number(c) / 100);
const comoTexto = (s) => (s ? `'${s}` : '');

// "iPhone 15 Pro Max" -> chave de ordem: número do modelo e variante (base, Plus, Pro, Pro Max).
function ordemModelo(nome) {
  const n = texto(nome).toLowerCase();
  const m = n.match(/iphone\s*(\d+|x[rs]?|se)/);
  const num = m ? (/^\d+$/.test(m[1]) ? Number(m[1]) : m[1].startsWith('x') ? 10 : 8) : 999;
  const variante = /pro\s*max/.test(n) ? 3 : /pro/.test(n) ? 2 : /plus/.test(n) ? 1 : /mini/.test(n) ? 0.5 : 0;
  return num * 10 + variante;
}
const gb = (m) => { const x = texto(m).match(/(\d+)\s*(gb|tb)/i); return x ? Number(x[1]) * (x[2].toLowerCase() === 'tb' ? 1024 : 1) : 0; };

export function aparelhosDoEstoque(brutos) {
  return brutos
    .filter((x) => x && Number(x.quantidade) > 0 && (texto(x.grupo).toLowerCase() === 'celular' || texto(x.product_type) === 'dispositivo'))
    .map((x) => ({
      imei: texto(x.imei_serial) || texto(x.numero_serie) || texto(x.imei2) || `sem-imei:${texto(x.id)}`,
      modelo: texto(x.produto_nome),
      gb: texto(x.memoria),
      cor: texto(x.cor),
      bateria: x.bateria_pct ?? '',
      condicao: texto(x.categoria),
      local: texto(x.local),
      preco: reais(x.preco_venda_unidade_cents ?? x.preco_varejo_cents),
      custo: reais(x.custo_cents),
      entrada: x.data_entrada ? new Date(x.data_entrada) : null,
      origem: texto(x.origem_entrada),
      obs: texto(x.observacoes),
    }))
    .sort((a, b) => ordemModelo(a.modelo) - ordemModelo(b.modelo) || a.modelo.localeCompare(b.modelo) || gb(a.gb) - gb(b.gb)
      || a.condicao.localeCompare(b.condicao) || a.cor.localeCompare(b.cor) || Number(a.bateria || 0) - Number(b.bateria || 0) || a.imei.localeCompare(b.imei));
}

export function linhaDoAparelho(a, daLoja = ['', ''], agora = new Date()) {
  const dias = a.entrada ? Math.max(0, Math.floor((agora - a.entrada) / 86_400_000)) : '';
  return [comoTexto(a.imei), a.modelo, a.gb, a.cor, a.bateria, a.condicao, a.local, a.preco, a.custo, a.entrada ? dataHoraSP(a.entrada) : '', dias,
    nomeProprio(a.origem), a.obs, daLoja[0] ?? '', daLoja[1] ?? '', dataHoraSP(agora)];
}

export const estadoEspelho = { rodando: false, ultima: null, erro: null, proxima: null };

export async function espelharEstoque(buscador = fetch) {
  if (estadoEspelho.rodando) throw new Error('o espelho do estoque já está rodando');
  estadoEspelho.rodando = true;
  const inicio = new Date();
  try {
    const aparelhos = aparelhosDoEstoque(await estoqueBruto(buscador));
    if (!aparelhos.length) throw new Error('a Tenfront devolveu o estoque vazio: nada foi mudado na aba');
    const aba = config.espelho.aba;
    const { id: sheetId, criada } = await sheets.garantirAba(aba);
    const atuais = await sheets.ler(sheets.intervaloDaAba(aba, `A1:${ULTIMA}`), { cru: true });

    // O que a loja escreveu, pelo IMEI.
    const daLoja = new Map();
    atuais.forEach((l, i) => {
      if (!i) return;
      const imei = String(l[COL_IMEI] ?? '').replace(/^'/, '').trim();
      const vals = DA_LOJA.map((c) => l[c] ?? '');
      if (imei && vals.some((v) => String(v).trim())) daLoja.set(imei, vals);
    });

    const linhas = [COLUNAS, ...aparelhos.map((a) => linhaDoAparelho(a, daLoja.get(a.imei), inicio))];
    // Linhas que sobram de uma rodada anterior maior ficam em branco.
    for (let i = linhas.length; i < atuais.length; i++) linhas.push(COLUNAS.map(() => ''));
    await sheets.escrever(sheets.intervaloDaAba(aba, `A1:${ULTIMA}${linhas.length}`), linhas);

    if (criada || !atuais.length) {
      const fmt = (col, numberFormat) => ({ repeatCell: { range: { sheetId, startRowIndex: 1, startColumnIndex: col, endColumnIndex: col + 1 }, cell: { userEnteredFormat: { numberFormat } }, fields: 'userEnteredFormat.numberFormat' } });
      await sheets.formatar([
        { repeatCell: { range: { sheetId, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true } } }, fields: 'userEnteredFormat.textFormat.bold' } },
        { updateSheetProperties: { properties: { sheetId, gridProperties: { frozenRowCount: 1 } }, fields: 'gridProperties.frozenRowCount' } },
        fmt(COLUNAS.indexOf('Preço de venda'), { type: 'CURRENCY', pattern: '"R$" #,##0.00' }),
        fmt(COLUNAS.indexOf('Custo'), { type: 'CURRENCY', pattern: '"R$" #,##0.00' }),
        fmt(COLUNAS.indexOf('Entrada'), { type: 'DATE_TIME', pattern: 'dd/mm/yyyy hh:mm' }),
        fmt(COLUNAS.indexOf('Atualizado em'), { type: 'DATE_TIME', pattern: 'dd/mm/yyyy hh:mm' }),
        // As colunas da loja em amarelo claro: é ali que se escreve.
        ...DA_LOJA.map((c) => ({ repeatCell: { range: { sheetId, startRowIndex: 0, startColumnIndex: c, endColumnIndex: c + 1 }, cell: { userEnteredFormat: { backgroundColor: { red: 1, green: 0.97, blue: 0.8 } } }, fields: 'userEnteredFormat.backgroundColor' } })),
      ]);
    }

    const saiu = [...daLoja.keys()].filter((imei) => !aparelhos.some((a) => a.imei === imei)).length;
    const rel = { aba, aparelhos: aparelhos.length, anotacoes_mantidas: daLoja.size - saiu, anotacoes_de_aparelho_que_saiu: saiu, em: dataHoraSP(inicio), segundos: Math.round((Date.now() - inicio) / 1000) };
    estadoEspelho.ultima = rel;
    estadoEspelho.erro = null;
    return rel;
  } catch (e) {
    estadoEspelho.erro = { mensagem: e.message, em: dataHoraSP(inicio) };
    throw e;
  } finally {
    estadoEspelho.rodando = false;
  }
}

export function iniciarEspelho() {
  if (!config.espelho.minutos) return;
  const ms = config.espelho.minutos * 60_000;
  const rodar = async () => {
    try {
      const r = await espelharEstoque();
      console.log(`[espelho] ${r.aparelhos} aparelhos, ${r.anotacoes_mantidas} anotações da loja mantidas (${r.segundos}s)`);
    } catch (e) {
      console.error(`[espelho] erro: ${e.message}`);
    }
    estadoEspelho.proxima = dataHoraSP(new Date(Date.now() + ms));
    setTimeout(rodar, ms);
  };
  setTimeout(rodar, 40_000);
}
