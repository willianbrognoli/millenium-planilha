// Escreve as vendas da Tenfront na aba PLANILHA_ABA: uma linha por venda, chave = coluna A (ID Tenfront).
// Venda nova = linha nova no fim; venda que já está lá e mudou (cancelada, valor corrigido) = linha reescrita.
// Linhas que alguém escreveu à mão (sem ID) e colunas depois da última não são tocadas.
import { nomeProprio, telefoneBR } from './formato.js';
import { config } from './config.js';
import { dataHoraSP, diaSP, somarDias } from './datas.js';
import * as sheets from './sheets.js';
import { listarVendas } from './tenfront.js';

export const COLUNAS = ['ID Tenfront', 'Código', 'Data da venda', 'Cliente', 'Telefone', 'Vendedor', 'Atendente', 'Produtos', 'Aparelho?', 'Valor (R$)', 'Situação', 'Atualizado em'];
const ULTIMA = String.fromCharCode(64 + COLUNAS.length); // L
const COL_VALOR = COLUNAS.indexOf('Valor (R$)');
const COL_SITUACAO = COLUNAS.indexOf('Situação');
const COL_PRODUTOS = COLUNAS.indexOf('Produtos');

// Texto que a planilha não pode transformar em número (zeros à esquerda, telefone): apóstrofo na frente.
const comoTexto = (s) => (s ? `'${s}` : '');

export function linhaDaVenda(v, agora = new Date()) {
  return [
    comoTexto(v.id), comoTexto(v.codigo), v.data, nomeProprio(v.cliente), comoTexto(telefoneBR(v.telefone)), nomeProprio(v.vendedor), nomeProprio(v.atendente),
    v.produtos, v.tem_aparelho ? 'sim' : 'não', v.valor ?? '', v.situacao, dataHoraSP(agora),
  ];
}

// A linha da planilha difere da venda nas colunas que importam?
export function mudou(linhaAtual, v) {
  const valorAtual = linhaAtual[COL_VALOR];
  const valorIgual = (valorAtual === '' || valorAtual === undefined) ? v.valor === null : Math.abs(Number(valorAtual) - Number(v.valor)) < 0.005;
  return !valorIgual || String(linhaAtual[COL_SITUACAO] ?? '') !== v.situacao || String(linhaAtual[COL_PRODUTOS] ?? '') !== v.produtos;
}

export const estado = { rodando: false, ultima: null, erro: null, proxima: null };

export async function sincronizar({ desde, ate } = {}, buscador = fetch) {
  if (estado.rodando) throw new Error('já tem uma sincronização rodando; espere ela terminar');
  estado.rodando = true;
  const inicio = new Date();
  try {
    desde ??= somarDias(diaSP(inicio), -config.sync.dias);
    const { vendas, sem_data } = await listarVendas({ desde, ate }, buscador);
    const aba = config.planilha.aba;
    const { id: sheetId, criada } = await sheets.garantirAba(aba);
    const atuais = await sheets.ler(sheets.intervaloDaAba(aba, `A1:${ULTIMA}`), { cru: true });

    if (!atuais.length || criada) {
      await sheets.escrever(sheets.intervaloDaAba(aba, `A1:${ULTIMA}1`), [COLUNAS]);
      await sheets.formatar([
        { repeatCell: { range: { sheetId, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true } } }, fields: 'userEnteredFormat.textFormat.bold' } },
        { updateSheetProperties: { properties: { sheetId, gridProperties: { frozenRowCount: 1 } }, fields: 'gridProperties.frozenRowCount' } },
        { repeatCell: { range: { sheetId, startRowIndex: 1, startColumnIndex: 2, endColumnIndex: 3 }, cell: { userEnteredFormat: { numberFormat: { type: 'DATE_TIME', pattern: 'dd/mm/yyyy hh:mm' } } }, fields: 'userEnteredFormat.numberFormat' } },
        { repeatCell: { range: { sheetId, startRowIndex: 1, startColumnIndex: COL_VALOR, endColumnIndex: COL_VALOR + 1 }, cell: { userEnteredFormat: { numberFormat: { type: 'CURRENCY', pattern: '"R$" #,##0.00' } } }, fields: 'userEnteredFormat.numberFormat' } },
        { repeatCell: { range: { sheetId, startRowIndex: 1, startColumnIndex: COLUNAS.length - 1, endColumnIndex: COLUNAS.length }, cell: { userEnteredFormat: { numberFormat: { type: 'DATE_TIME', pattern: 'dd/mm/yyyy hh:mm' } } }, fields: 'userEnteredFormat.numberFormat' } },
      ]);
      if (!atuais.length) atuais.push(COLUNAS);
    }

    const linhaDoId = new Map();
    atuais.forEach((l, i) => { if (i > 0 && l[0] !== undefined && l[0] !== '') linhaDoId.set(String(l[0]), i); });

    const novas = [];
    const reescritas = [];
    for (const v of vendas) {
      const i = linhaDoId.get(v.id);
      if (i === undefined) novas.push(linhaDaVenda(v, inicio));
      else if (mudou(atuais[i], v)) reescritas.push({ intervalo: sheets.intervaloDaAba(aba, `A${i + 1}:${ULTIMA}${i + 1}`), valores: [linhaDaVenda(v, inicio)] });
    }
    await sheets.escreverVarios(reescritas);
    await sheets.adicionar(sheets.intervaloDaAba(aba, `A1:${ULTIMA}`), novas);
    // Venda nova entra no fim; reordena pela data da venda, mais recente primeiro (como a gestão lê).
    if (novas.length) {
      const total = atuais.length + novas.length;
      await sheets.formatar([{ sortRange: { range: { sheetId, startRowIndex: 1, endRowIndex: total, startColumnIndex: 0, endColumnIndex: COLUNAS.length }, sortSpecs: [{ dimensionIndex: COLUNAS.indexOf('Data da venda'), sortOrder: 'DESCENDING' }] } }]);
    }

    const rel = {
      desde, ate: ate ?? diaSP(inicio), lidas_na_tenfront: vendas.length, sem_data, novas: novas.length,
      atualizadas: reescritas.length, iguais: vendas.length - novas.length - reescritas.length,
      aba, planilha: sheets.linkPlanilha(), em: dataHoraSP(inicio), segundos: Math.round((Date.now() - inicio) / 1000),
    };
    estado.ultima = rel;
    estado.erro = null;
    return rel;
  } catch (e) {
    estado.erro = { mensagem: e.message, em: dataHoraSP(inicio) };
    throw e;
  } finally {
    estado.rodando = false;
  }
}

export function iniciarRotina() {
  if (!config.sync.minutos) return;
  const ms = config.sync.minutos * 60_000;
  const rodar = async () => {
    try {
      const r = await sincronizar();
      console.log(`[sync] ${r.novas} novas, ${r.atualizadas} atualizadas, ${r.iguais} iguais (${r.desde}..${r.ate}, ${r.segundos}s)`);
    } catch (e) {
      console.error(`[sync] erro: ${e.message}`);
    }
    estado.proxima = dataHoraSP(new Date(Date.now() + ms));
    setTimeout(rodar, ms);
  };
  setTimeout(rodar, 10_000);
}
