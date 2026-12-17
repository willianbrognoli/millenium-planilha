// Planilha nova da loja (aba "Estoque", uma linha por aparelho) em dia com a Tenfront. Só a CONTA: recebe as linhas da
// planilha e as unidades da Tenfront e devolve o que faria. Não lê nem grava nada (quem grava confere o modo antes).
// - Saiu da Tenfront (venda, transferência, baixa, OS): pelo IMEI; linha sem IMEI, por modelo + GB + cor + bateria e a
//   reserva de quem vendeu. Sobraram só linhas iguais, sem reserva nem observação = qualquer uma delas (tanto faz).
//   Na dúvida = "conferir", nada muda.
// - Entrou na Tenfront a partir do dia de ligar = linha nova "Em teste". Estoque anterior a esse dia é ignorado.
// - Já está na planilha com o IMEI: só a bateria acompanha a Tenfront. Venda cancelada volta para "Em teste".
import { chaveDoModelo, mesmaCor } from './estoque.js';

const t = (c) => (c === undefined || c === null ? '' : String(c)).replace(/\s+/g, ' ').trim();
const semAcento = (s) => t(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const digitos = (s) => t(s).replace(/\D/g, '');
const nome1 = (s) => semAcento(s).split(' ')[0];
const bat = (b) => { const s = t(b).replace('%', '').replace(',', '.').trim(); return s === '' || !Number.isFinite(Number(s)) ? null : Math.round(Number(s)); }; // "88%" ou 88
const FORA = /^(vendido|saiu)/i;

// unidade = { id, imei, modelo, gb, cor, bateria, condicao, entrada, situacao, saiu_em, saida_tipo, vendedor }
export function planejar(linhas, unidades, { desde, feitos = new Set() }) {
  const inicio = new Date(desde).getTime();
  const depois = (d) => d && new Date(d).getTime() >= inicio;
  const usadas = new Set();
  const porImei = new Map(linhas.filter((l) => digitos(l.imei).length >= 14).map((l) => [digitos(l.imei), l]));
  const r = { saidas: [], entradas: [], baterias: [], voltaram: [], conferir: [], fora: [] };

  const saidas = unidades.filter((u) => u.situacao === 'fora_de_estoque' && depois(u.saiu_em) && !feitos.has(u.id))
    .sort((a, b) => new Date(a.saiu_em) - new Date(b.saiu_em));
  // Primeiro as de IMEI: nenhuma outra saída pode levar a linha delas.
  const semLinha = [];
  for (const u of saidas) {
    const l = porImei.get(digitos(u.imei));
    if (!l) { semLinha.push(u); continue; }
    usadas.add(l.linha);
    if (!FORA.test(t(l.situacao))) r.saidas.push({ unidade: u, linha: l, por: 'IMEI' });
  }
  for (const u of semLinha) {
    if (!/semi/i.test(t(u.condicao))) { r.fora.push({ unidade: u, motivo: 'não é seminovo' }); continue; }
    if (depois(u.entrada)) { r.fora.push({ unidade: u, motivo: 'entrou e saiu entre duas leituras' }); continue; }
    const chave = chaveDoModelo(`${u.modelo} ${u.gb}`)?.chave;
    let c = linhas.filter((l) => !usadas.has(l.linha) && !FORA.test(t(l.situacao)) && digitos(l.imei).length < 14
      && chave && chaveDoModelo(`${l.modelo} ${l.gb}`)?.chave === chave && mesmaCor(u.cor, l.cor));
    if (!c.length) { r.conferir.push({ unidade: u, motivo: 'não está na planilha', candidatas: [] }); continue; }
    let por = 'modelo, GB e cor';
    if (bat(u.bateria) !== null) {
      const b = c.filter((l) => bat(l.bateria) === bat(u.bateria));
      if (!b.length) { r.conferir.push({ unidade: u, motivo: 'nenhum com essa bateria', candidatas: c }); continue; }
      c = b; por = 'modelo, GB, cor e bateria';
    }
    if (c.length > 1) {
      const dele = u.vendedor ? c.filter((l) => t(l.reservado) && nome1(l.reservado) === nome1(u.vendedor)) : [];
      if (dele.length) { c = dele; por += ' e reserva de quem vendeu'; }
      else { const livres = c.filter((l) => !t(l.reservado)); if (livres.length) c = livres; }
    }
    const iguais = new Set(c.map((l) => [bat(l.bateria), semAcento(l.cor), semAcento(l.reservado), semAcento(l.observacao), semAcento(l.situacao), semAcento(l.loja)].join('|'))).size === 1;
    if (c.length > 1 && !iguais) { r.conferir.push({ unidade: u, motivo: `${c.length} parecidos`, candidatas: c }); continue; }
    usadas.add(c[0].linha);
    r.saidas.push({ unidade: u, linha: c[0], por: c.length > 1 ? `${por} (${c.length} iguais)` : por });
  }

  for (const u of unidades.filter((x) => x.situacao === 'em_estoque')) {
    const imei = digitos(u.imei);
    const l = porImei.get(imei);
    if (l) {
      if (/^vendido/i.test(t(l.situacao))) r.voltaram.push({ unidade: u, linha: l });
      else if (bat(u.bateria) !== null && bat(u.bateria) !== bat(l.bateria)) r.baterias.push({ unidade: u, linha: l });
      continue;
    }
    if (!depois(u.entrada) || !/semi/i.test(t(u.condicao)) || feitos.has(u.id)) continue;
    if (imei.length < 14) { r.conferir.push({ unidade: u, motivo: 'entrou sem IMEI', candidatas: [] }); continue; }
    r.entradas.push({ unidade: u, situacao: 'Em teste' });
  }
  return r;
}

// Unidade crua de /v2/estoque-identificado?situacao=todas.
export function unidadeDaTenfront(x, vendedorDaVenda = () => '') {
  return {
    id: t(x.id), imei: t(x.imei_serial), modelo: t(x.produto_nome), gb: t(x.memoria), cor: t(x.cor), bateria: x.bateria_pct ?? null,
    condicao: t(x.categoria), entrada: x.data_entrada ?? x.created_at, situacao: x.situacao, saiu_em: x.saiu_em, saida_tipo: x.saida_tipo,
    vendedor: vendedorDaVenda(x.saida_atendimento_id),
  };
}
