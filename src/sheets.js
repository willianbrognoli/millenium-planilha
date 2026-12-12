// Google Planilhas pela API REST, com a conta de serviço (JWT assinado aqui, sem biblioteca).
// O app só mexe na planilha de PLANILHA_ID: a pessoa compartilha essa planilha com o e-mail da conta como Editor.
import { createSign } from 'node:crypto';
import { config } from './config.js';

const API = 'https://sheets.googleapis.com/v4/spreadsheets';
let token = { valor: '', expira: 0 };

const b64url = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');

async function acesso() {
  if (token.valor && Date.now() < token.expira - 60_000) return token.valor;
  const sa = config.google;
  if (!sa) throw new Error('GOOGLE_CONTA_SERVICO não configurada');
  const agora = Math.floor(Date.now() / 1000);
  const corpo = `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: sa.token_uri || 'https://oauth2.googleapis.com/token', iat: agora, exp: agora + 3600,
  })}`;
  const assinatura = createSign('RSA-SHA256').update(corpo).sign(sa.private_key).toString('base64url');
  const r = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${corpo}.${assinatura}` }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Google recusou a conta de serviço: ${j.error_description || j.error || r.status}`);
  token = { valor: j.access_token, expira: Date.now() + j.expires_in * 1000 };
  return token.valor;
}

async function chamar(caminho, { method = 'GET', body } = {}) {
  const r = await fetch(`${API}/${config.planilha.id}${caminho}`, {
    method,
    headers: { Authorization: `Bearer ${await acesso()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(60_000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = j.error?.message || `erro ${r.status}`;
    if (r.status === 403 || r.status === 404) throw new Error(`sem acesso à planilha (${msg}). Compartilhe a planilha com ${config.google?.client_email} como Editor.`);
    throw new Error(`Google Planilhas: ${msg}`);
  }
  return j;
}

export const intervaloDaAba = (aba, faixa = '') => `'${String(aba).replace(/'/g, "''")}'${faixa ? `!${faixa}` : ''}`;
const enc = encodeURIComponent;

export async function abas() {
  const j = await chamar('?fields=properties.title,sheets.properties(sheetId,title,gridProperties(rowCount,columnCount))');
  return { titulo: j.properties?.title, abas: (j.sheets ?? []).map((s) => ({ id: s.properties.sheetId, nome: s.properties.title, linhas: s.properties.gridProperties?.rowCount, colunas: s.properties.gridProperties?.columnCount })) };
}

export async function garantirAba(nome) {
  const { abas: lista } = await abas();
  const achada = lista.find((a) => a.nome === nome);
  if (achada) return { id: achada.id, criada: false };
  const j = await chamar(':batchUpdate', { method: 'POST', body: { requests: [{ addSheet: { properties: { title: nome } } }] } });
  return { id: j.replies[0].addSheet.properties.sheetId, criada: true };
}

// cru = números e datas como valor (para comparar); senão, como aparecem na tela.
export async function ler(intervalo, { cru = false } = {}) {
  const q = cru ? 'valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING' : 'valueRenderOption=FORMATTED_VALUE';
  const j = await chamar(`/values/${enc(intervalo)}?${q}`);
  return j.values ?? [];
}

export async function escrever(intervalo, valores) {
  const j = await chamar(`/values/${enc(intervalo)}?valueInputOption=USER_ENTERED`, { method: 'PUT', body: { range: intervalo, values: valores } });
  return { intervalo: j.updatedRange, celulas: j.updatedCells ?? 0 };
}

export async function escreverVarios(dados) {
  if (!dados.length) return { celulas: 0 };
  const j = await chamar('/values:batchUpdate', { method: 'POST', body: { valueInputOption: 'USER_ENTERED', data: dados.map((d) => ({ range: d.intervalo, values: d.valores })) } });
  return { celulas: j.totalUpdatedCells ?? 0 };
}

// Escreve as linhas logo abaixo da última linha preenchida do intervalo ("'Aba'!A1:L"), sempre a partir da 1ª
// coluna dele. Não usa o :append do Google: com coluna escondida ou filtro ele chegou a gravar uma coluna para a direita.
export async function adicionar(intervalo, linhas) {
  if (!linhas.length) return { intervalo: null, linhas: 0 };
  const m = /^(.*)!([A-Z]+)\d*:([A-Z]+)\d*$/.exec(intervalo);
  if (!m) throw new Error(`intervalo inválido para adicionar: ${intervalo}`);
  const [, aba, c0, c1] = m;
  const atuais = await ler(`${aba}!${c0}1:${c1}`, { cru: true });
  const inicio = atuais.length + 1;
  const destino = `${aba}!${c0}${inicio}:${c1}${inicio + linhas.length - 1}`;
  const j = await chamar(`/values/${enc(destino)}?valueInputOption=USER_ENTERED`, { method: 'PUT', body: { range: destino, values: linhas } });
  return { intervalo: j.updatedRange, linhas: j.updatedRows ?? 0 };
}

export async function formatar(requests) {
  if (requests.length) await chamar(':batchUpdate', { method: 'POST', body: { requests } });
}

export const linkPlanilha = () => `https://docs.google.com/spreadsheets/d/${config.planilha.id}/edit`;
