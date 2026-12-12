// Baixa do estoque na planilha ESTOQUE (aba ESTOQUE_ABA) pelas vendas da Tenfront.
// A planilha é livre: blocos lado a lado e um embaixo do outro; cada bloco tem o modelo na linha de cima e as colunas
// COR | BATERIA | D/V | OBSERVAÇÕES (+ IMEI, se a loja criar logo depois de OBSERVAÇÕES). Uma linha = um aparelho.
// Vendido, a loja apaga a linha: aqui o app limpa só as células do bloco naquela linha (apagar a linha inteira levaria
// junto os aparelhos dos blocos ao lado).
// Qual linha: 1) IMEI igual; 2) mesmo modelo + GB + cor + bateria; 3) entre as da mesma cor, a reservada (D/V) para
// quem vendeu, ou a única livre. Se ainda sobrar dúvida, não apaga: anota "CONFERIR" na aba de registro.
// Toda baixa fica na aba ESTOQUE_REGISTRO com o que estava na linha (para desfazer à mão). A mesma aba é a memória do
// app: item de venda que já está lá não é tratado de novo.
import { nomeProprio } from './formato.js';
import { config } from './config.js';
import { dataHoraSP, diaSP, somarDias } from './datas.js';
import * as sheets from './sheets.js';
import { vendasBrutas, situacao } from './tenfront.js';

const t = (c) => (c === undefined || c === null ? '' : String(c)).replace(/\s+/g, ' ').trim();
const semAcento = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const digitos = (s) => t(s).replace(/\D/g, '');

// "IPHONE 12 64GB", " 13 pro max 1TB", "15 Pro Max 256 GB Preto Seminovo" -> { chave: "15 pro max|256", resto }.
export function chaveDoModelo(texto) {
  const s = semAcento(t(texto)).replace(/iphone/g, ' ').replace(/\s+/g, ' ').trim();
  const m = /^(\d{1,2})\s*(pro\s*max|pro|plus|mini|max|e)?\s*(\d+)\s*(gb|tb)\b\s*(.*)$/.exec(s);
  if (!m) return null;
  const gb = Number(m[3]) * (m[4] === 'tb' ? 1024 : 1);
  return { chave: `${[m[1], (m[2] ?? '').replace(/\s+/g, ' ')].filter(Boolean).join(' ')}|${gb}`, resto: m[5].trim() };
}

// Cor da venda ("Titânio azul", "Roxo profundo") x cor da planilha ("Azul", "Roxo", "natural"): uma contém a outra.
const palavrasDaCor = (s) => semAcento(t(s)).replace(/\b(titanio|seminovo|novo|lacrado|vitrine|com caixa)\b/g, ' ').split(/[^a-z]+/).filter((p) => p.length > 1);
export function mesmaCor(venda, planilha) {
  const a = palavrasDaCor(venda); const b = palavrasDaCor(planilha);
  if (!a.length || !b.length) return false;
  return b.every((p) => a.includes(p)) || a.every((p) => b.includes(p));
}

export function lerBlocos(grade) {
  const cabecalhos = [];
  grade.forEach((l, r) => (l ?? []).forEach((c, i) => { if (/^bateria\b/i.test(t(c))) cabecalhos.push({ r, c: i }); }));
  const blocos = [];
  for (const { r, c } of cabecalhos) {
    const colCor = c - 1;
    if (colCor < 0) continue;
    const acima = grade[r - 1] ?? [];
    const modelo = [colCor, c, colCor - 1, c + 1].map((i) => t(acima[i])).find((x) => chaveDoModelo(x)) ?? t(acima[colCor]);
    const cab = grade[r] ?? [];
    let largura = 4;
    let colImei = null;
    for (let i = c + 1; i <= c + 4; i++) {
      const h = t(cab[i]);
      if (/^imei/i.test(h)) { colImei = i; largura = Math.max(largura, i - colCor + 1); }
      if (/^(cor|cores|bateria)\b/i.test(h)) break;
    }
    const proximo = cabecalhos.filter((h) => h.c === c && h.r > r).map((h) => h.r).sort((a, b) => a - b)[0];
    const fim = proximo !== undefined ? proximo - 2 : grade.length - 1;
    const linhas = [];
    for (let i = r + 1; i <= fim; i++) {
      const l = grade[i] ?? [];
      const cor = t(l[colCor]);
      if (!/[a-z]/i.test(cor)) continue; // vazia, "0", "*"
      linhas.push({ linha: i, cor, bateria: t(l[c]), dv: t(l[c + 1]), obs: t(l[c + 2]), imei: colImei !== null ? digitos(l[colImei]) : '' });
    }
    blocos.push({ modelo, chave: chaveDoModelo(modelo)?.chave ?? null, cabecalho: r, colCor, colImei, largura, linhas });
  }
  return blocos;
}

const primeiroNome = (s) => semAcento(t(s)).split(/\s+/).filter(Boolean)[0] ?? '';
const chaveLinha = (b, l) => `${b.cabecalho}:${b.colCor}:${l.linha}`;

// item = { titulo, imei, cor, bateria, condicao, vendedor }
export function decidir(item, blocos, usadas) {
  const livre = (b, l) => !usadas.has(chaveLinha(b, l));
  if (item.imei && item.imei.length >= 14) {
    for (const b of blocos) for (const l of b.linhas) if (l.imei && l.imei === item.imei && livre(b, l)) return { tipo: 'baixa', bloco: b, linha: l, por: 'IMEI' };
  }
  if (/lacrado|novo/i.test(item.condicao ?? '') && !/seminovo/i.test(item.condicao ?? '')) return { tipo: 'fora', motivo: 'lacrado (a planilha é dos seminovos)' };
  const m = chaveDoModelo(item.titulo);
  if (!m) return { tipo: 'fora', motivo: 'não é iPhone com modelo e GB no nome' };
  const doModelo = blocos.filter((b) => b.chave === m.chave);
  const nomeModelo = m.chave.replace('|', ' ') + 'GB';
  if (!doModelo.length) return { tipo: 'conferir', motivo: `não achei o bloco do ${nomeModelo} na planilha`, candidatas: [] };
  const cor = item.cor || m.resto.replace(/\b(seminovo|novo|lacrado|vitrine)\b/gi, '').trim();
  let cand = doModelo.flatMap((b) => b.linhas.filter((l) => livre(b, l) && mesmaCor(cor, l.cor)).map((l) => ({ b, l })));
  if (!cand.length) return { tipo: 'conferir', motivo: `nenhum ${nomeModelo} ${cor} na planilha`, candidatas: [] };
  const umSo = (lista, por) => (lista.length === 1 ? { tipo: 'baixa', bloco: lista[0].b, linha: lista[0].l, por } : null);
  // Bateria: a Tenfront manda em boa parte das vendas; filtra quando bate.
  let semBat = false;
  if (item.bateria) {
    const mesmaBat = cand.filter(({ l }) => digitos(l.bateria) === String(item.bateria));
    if (mesmaBat.length) cand = mesmaBat; else semBat = true;
  }
  const porBat = item.bateria && cand.every(({ l }) => digitos(l.bateria) === String(item.bateria)) ? 'cor e bateria' : 'cor';
  const r1 = umSo(cand, porBat); if (r1) return r1;
  const nome = primeiroNome(item.vendedor);
  const reservadas = nome ? cand.filter(({ l }) => primeiroNome(l.dv) === nome) : [];
  const r2 = umSo(reservadas, `${porBat} e reserva de quem vendeu`); if (r2) return r2;
  const semReserva = cand.filter(({ l }) => !primeiroNome(l.dv));
  if (!reservadas.length) { const r3 = umSo(semReserva, `${porBat} (única sem reserva)`); if (r3) return r3; }
  return { tipo: 'conferir', motivo: `${cand.length} aparelhos ${nomeModelo} ${cor}${semBat ? ` e nenhum com ${item.bateria}% de bateria` : item.bateria ? ` com ${item.bateria}%` : ''}: qual saiu?`, candidatas: cand.map(({ l }) => l) };
}

// Aparelhos das vendas concluídas (seminovos e o que mais vier como dispositivo).
export function itensDaVenda(v) {
  return (v.produtos ?? []).filter((p) => t(p?.product_type).toLowerCase() === 'dispositivo').map((p) => ({
    venda_id: t(v.id), codigo: t(v.codigo), item_id: t(p.id) || `${t(v.id)}:${t(p.sku)}`,
    titulo: t(p.descricao) || [t(p.produto_nome), t(p.memoria), t(p.cor)].join(' '),
    imei: digitos(p.imei_serial), cor: t(p.cor), bateria: Number.isFinite(Number(p.bateria_pct)) && p.bateria_pct !== null ? Number(p.bateria_pct) : null,
    condicao: t(p.categoria), vendedor: typeof v.vendedor === 'object' ? t(v.vendedor?.nome) : t(v.vendedor),
    criada: t(v.created_at), data: t(v.data_venda),
  }));
}

const CAB_REGISTRO = ['Quando', 'Venda', 'Item (não mexer)', 'Vendedor', 'Aparelho vendido', 'IMEI', 'Bateria', 'O que o app fez', 'Linha', 'Cor', 'Bateria na planilha', 'D/V', 'Observações'];
export const estadoEstoque = { ultima: null, erro: null };

export async function baixarEstoque(buscador = fetch, agora = new Date()) {
  const e = config.estoque;
  if (!e.modo || e.modo === 'desligado') return { desligado: true };
  const inicio = Date.now();
  try {
    const { abas: lista } = await sheets.abas();
    if (!lista.some((a) => a.nome === e.aba)) throw new Error(`a aba "${e.aba}" não existe na planilha`);
    const { criada } = await sheets.garantirAba(e.registro);
    if (criada) await sheets.escrever(sheets.intervaloDaAba(e.registro, 'A1:M1'), [CAB_REGISTRO]);
    const feitos = new Set((await sheets.ler(sheets.intervaloDaAba(e.registro, 'C2:C'))).map((l) => t(l[0])).filter(Boolean));

    // Mesma janela da cópia das vendas: a consulta à Tenfront sai do cache (10 consultas/min por chave).
    const desdeDia = somarDias(diaSP(agora), -config.sync.dias);
    const brutas = await vendasBrutas(desdeDia, buscador);
    const itens = brutas.filter((v) => situacao(v) === 'concluída' && (!e.desde || new Date(t(v.created_at) || t(v.data_venda)).getTime() >= new Date(e.desde).getTime()))
      .flatMap(itensDaVenda).filter((i) => !feitos.has(i.item_id));
    if (!itens.length) { estadoEstoque.ultima = { em: dataHoraSP(agora), itens: 0, baixas: 0, conferir: 0, fora: 0, modo: e.modo }; estadoEstoque.erro = null; return estadoEstoque.ultima; }

    // Valores crus: IMEI digitado como número vem inteiro (na tela vira 3,59E+14).
    const grade = await sheets.ler(sheets.intervaloDaAba(e.aba), { cru: true });
    const blocos = lerBlocos(grade);
    const usadas = new Set();
    const registro = [];
    const limpar = [];
    const res = { em: dataHoraSP(agora), itens: itens.length, baixas: 0, conferir: 0, fora: 0, modo: e.modo };
    for (const it of itens) {
      const d = decidir(it, blocos, usadas);
      const base = [dataHoraSP(agora), it.codigo ? `'${it.codigo}` : '', it.item_id, nomeProprio(it.vendedor), it.titulo, it.imei ? `'${it.imei}` : '', it.bateria ?? ''];
      if (d.tipo === 'fora') { res.fora++; registro.push([...base, `Fora: ${d.motivo}`]); continue; }
      if (d.tipo === 'conferir') {
        res.conferir++;
        const linhas = d.candidatas.map((l) => l.linha + 1).join(', ');
        registro.push([...base, `CONFERIR: ${d.motivo}${linhas ? ` (linhas ${linhas})` : ''}`]);
        continue;
      }
      usadas.add(chaveLinha(d.bloco, d.linha));
      res.baixas++;
      registro.push([...base, `${e.modo === 'baixar' ? 'Apagou' : 'SIMULADO, apagaria'} no bloco ${d.bloco.modelo} (por ${d.por})`, d.linha.linha + 1, d.linha.cor, d.linha.bateria, d.linha.dv, d.linha.obs]);
      const col = (i) => { let n = d.bloco.colCor + i, s = ''; n++; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
      limpar.push({ intervalo: sheets.intervaloDaAba(e.aba, `${col(0)}${d.linha.linha + 1}:${col(d.bloco.largura - 1)}${d.linha.linha + 1}`), valores: [Array(d.bloco.largura).fill('')] });
    }
    if (e.modo === 'baixar' && limpar.length) await sheets.escreverVarios(limpar);
    // Fora (acessório, lacrado) não precisa ficar no registro a cada rodada, mas precisa ser lembrado: fica, curto.
    await sheets.adicionar(sheets.intervaloDaAba(e.registro, 'A1:M'), registro);
    res.segundos = Math.round((Date.now() - inicio) / 1000);
    estadoEstoque.ultima = res; estadoEstoque.erro = null;
    return res;
  } catch (err) {
    estadoEstoque.erro = { mensagem: err.message, em: dataHoraSP(agora) };
    throw err;
  }
}
