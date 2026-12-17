// App da Millenium: vendas da Tenfront na planilha (aba PLANILHA_ABA) + baixa do estoque (estoque.js) + conector MCP.
// Separado do CRM Chamô de propósito: só fala com a Tenfront e com a planilha.
import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { config, faltando } from './config.js';
import { dataHoraSP, diaSP, ehDia, somarDias } from './datas.js';
import { baixarEstoque, estadoEstoque } from './estoque.js';
import { espelharEstoque, estadoEspelho, iniciarEspelho } from './espelho.js';
import * as sheets from './sheets.js';
import { estado, sincronizar } from './sync.js';
import { agendarSimulacao } from './simulacao.js';
import { listarVendas } from './tenfront.js';

const json = (res, status, corpo) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(corpo)); };

function chaveValida(req) {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '');
  if (!m) return null;
  const dada = Buffer.from(m[1].trim());
  return config.mcp.chaves.find((c) => { const b = Buffer.from(c.chave); return b.length === dada.length && timingSafeEqual(b, dada); }) ?? null;
}

const lerCorpo = (req) => new Promise((ok, erro) => {
  let s = '';
  req.on('data', (c) => { s += c; if (s.length > 1e6) { erro(new Error('corpo grande demais')); req.destroy(); } });
  req.on('end', () => ok(s)); req.on('error', erro);
});

// ---------- ferramentas do conector (MCP) ----------
const FERRAMENTAS = [
  { name: 'situacao', description: `Situação do app da ${config.loja}: última cópia das vendas, última baixa do estoque, erros.`, inputSchema: { type: 'object', properties: {} } },
  {
    name: 'listar_vendas', description: `Vendas da Tenfront da ${config.loja} entre dois dias (AAAA-MM-DD, padrão: hoje).`,
    inputSchema: { type: 'object', properties: { desde: { type: 'string' }, ate: { type: 'string' } } },
  },
  { name: 'espelhar_estoque', description: 'Reescreve agora a aba do espelho do estoque (uma linha por aparelho da Tenfront), mantendo a Reserva e a Observação da loja pelo IMEI.', inputSchema: { type: 'object', properties: {} } },
  { name: 'sincronizar_agora', description: 'Copia agora as vendas dos últimos dias para a planilha e roda a baixa do estoque.', inputSchema: { type: 'object', properties: {} } },
  {
    name: 'baixas_do_estoque', description: 'Últimas linhas da aba de registro das baixas do estoque (o que o app apagou e o que ficou para conferir).',
    inputSchema: { type: 'object', properties: { quantas: { type: 'number' } } },
  },
];

async function chamarFerramenta(nome, a = {}) {
  if (nome === 'situacao') return { loja: config.loja, faltando: faltando(), vendas: estado, estoque: { modo: config.estoque.modo, aba: config.estoque.aba, ...estadoEstoque }, espelho: { aba: config.espelho.aba, minutos: config.espelho.minutos, ...estadoEspelho }, planilha: sheets.linkPlanilha() };
  if (nome === 'listar_vendas') {
    const hoje = diaSP();
    const desde = ehDia(a.desde) ? a.desde : hoje;
    const ate = ehDia(a.ate) ? a.ate : hoje;
    if (desde < somarDias(hoje, -60)) throw new Error('período máximo: 60 dias');
    return listarVendas({ desde, ate });
  }
  if (nome === 'espelhar_estoque') return espelharEstoque();
  if (nome === 'sincronizar_agora') return { vendas: await sincronizar(), estoque: await baixarEstoque() };
  if (nome === 'baixas_do_estoque') {
    const linhas = await sheets.ler(sheets.intervaloDaAba(config.estoque.registro, 'A1:M'));
    const n = Math.min(200, Math.max(1, Number(a.quantas) || 30));
    return { cabecalho: linhas[0] ?? [], linhas: linhas.slice(1).slice(-n) };
  }
  throw new Error(`ferramenta desconhecida: ${nome}`);
}

async function mcp(req, res) {
  if (!chaveValida(req)) return json(res, 401, { error: 'chave inválida' });
  if (req.method !== 'POST') return json(res, 405, { error: 'use POST' });
  let msg;
  try { msg = JSON.parse(await lerCorpo(req)); } catch { return json(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON inválido' } }); }
  const responder = async (m) => {
    if (m.id === undefined) return null; // notificação
    const ok = (result) => ({ jsonrpc: '2.0', id: m.id, result });
    if (m.method === 'initialize') return ok({ protocolVersion: m.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: `${config.loja} planilha`, version: '1.0.0' } });
    if (m.method === 'ping') return ok({});
    if (m.method === 'tools/list') return ok({ tools: FERRAMENTAS });
    if (m.method === 'tools/call') {
      try { return ok({ content: [{ type: 'text', text: JSON.stringify(await chamarFerramenta(m.params?.name, m.params?.arguments), null, 1) }] }); } catch (e) { return ok({ content: [{ type: 'text', text: `Erro: ${e.message}` }], isError: true }); }
    }
    return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `método desconhecido: ${m.method}` } };
  };
  const saida = Array.isArray(msg) ? (await Promise.all(msg.map(responder))).filter(Boolean) : await responder(msg);
  if (!saida || (Array.isArray(saida) && !saida.length)) { res.writeHead(202); return res.end(); }
  return json(res, 200, saida);
}

const servidor = createServer(async (req, res) => {
  const caminho = (req.url ?? '/').split('?')[0];
  try {
    if (caminho === '/health') return json(res, 200, { ok: true });
    if (caminho === '/mcp') return await mcp(req, res);
    if (caminho === '/status') {
      if (!chaveValida(req)) return json(res, 401, { error: 'chave inválida' });
      return json(res, 200, await chamarFerramenta('situacao'));
    }
    return json(res, 404, { error: 'não encontrado' });
  } catch (e) { return json(res, 500, { error: e.message }); }
});

servidor.listen(config.porta, () => {
  const f = faltando();
  console.log(`[app] ${config.loja} na porta ${config.porta}${f.length ? `; faltando: ${f.join(', ')}` : ''}; estoque: ${config.estoque.modo}`);
});

// Rotina: vendas -> planilha, depois a baixa do estoque. Uma por vez (a Tenfront aceita 10 consultas/min por chave).
if (config.sync.minutos && !faltando().filter((x) => x !== 'MCP_CHAVES').length) {
  const ms = config.sync.minutos * 60_000;
  const rodar = async () => {
    try { const r = await sincronizar(); console.log(`[vendas] ${r.novas} novas, ${r.atualizadas} atualizadas (${r.segundos}s)`); } catch (e) { console.error(`[vendas] erro: ${e.message}`); }
    try { const r = await baixarEstoque(); if (!r.desligado) console.log(`[estoque] ${r.itens} aparelhos: ${r.baixas} baixas, ${r.conferir} conferir, ${r.fora} fora (${r.modo})`); } catch (e) { console.error(`[estoque] erro: ${e.message}`); }
    estado.proxima = dataHoraSP(new Date(Date.now() + ms));
    setTimeout(rodar, ms);
  };
  setTimeout(rodar, 10_000);
  iniciarEspelho();
  agendarSimulacao();
}
