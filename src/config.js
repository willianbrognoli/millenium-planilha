// Tudo vem das variáveis de ambiente (aba Ambiente do serviço no Easypanel).
const env = process.env;

function contaServico() {
  const bruto = (env.GOOGLE_CONTA_SERVICO ?? '').trim();
  if (!bruto) return null;
  const json = bruto.startsWith('{') ? bruto : Buffer.from(bruto, 'base64').toString('utf8');
  return JSON.parse(json);
}

// MCP_CHAVES: "nome=chave,nome2=chave2" (ou só "chave"). Cada pessoa/IA recebe a sua; tirar daqui corta o acesso.
function chavesMcp() {
  return (env.MCP_CHAVES ?? '').split(',').map((s) => s.trim()).filter(Boolean).map((s, i) => {
    const k = s.indexOf('=');
    return k > 0 ? { nome: s.slice(0, k).trim(), chave: s.slice(k + 1).trim() } : { nome: `chave${i + 1}`, chave: s };
  }).filter((c) => c.chave.length >= 20);
}

export const config = {
  porta: Number(env.PORT || 3000),
  loja: env.LOJA_NOME || 'Millenium',
  tenfront: {
    api: env.TENFRONT_API || 'https://api.tenfront.com/v2',
    cabecalho: env.TENFRONT_CABECALHO || 'Authorization',
    chave: env.TENFRONT_CHAVE || '',
  },
  planilha: {
    id: env.PLANILHA_ID || '',
    aba: env.PLANILHA_ABA || 'Vendas Tenfront',
  },
  google: contaServico(),
  sync: {
    minutos: Number(env.SYNC_MINUTOS || 2), // 0 = sem rotina automática (só pelo MCP)
    dias: Number(env.SYNC_DIAS || 3),        // janela que a rotina relê (pega cancelamentos e vendas concluídas depois)
  },
  mcp: { chaves: chavesMcp() },
  // Baixa do estoque (estoque.js): desligado | simular (só anota no registro) | baixar (apaga na planilha).
  estoque: {
    modo: env.ESTOQUE_MODO || 'desligado',
    aba: env.ESTOQUE_ABA || 'Planilha1',
    registro: env.ESTOQUE_REGISTRO || 'Baixas do estoque',
    desde: env.ESTOQUE_DESDE || '', // só vendas criadas a partir daqui (ISO); vazio = as dos últimos 2 dias
  },
  // Espelho do estoque (espelho.js): aba com uma linha por aparelho, reescrita a cada N minutos (0 = desligado).
  espelho: {
    aba: env.ESPELHO_ABA || 'Estoque Tenfront',
    minutos: Number(env.ESPELHO_MINUTOS ?? 30),
  },
};

export function faltando() {
  const f = [];
  if (!config.tenfront.chave) f.push('TENFRONT_CHAVE');
  if (!config.planilha.id) f.push('PLANILHA_ID');
  if (!config.google) f.push('GOOGLE_CONTA_SERVICO');
  if (!config.mcp.chaves.length) f.push('MCP_CHAVES');
  return f;
}
