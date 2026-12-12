// Formatação só para mostrar na planilha (Eduardo 12/12): nomes com a primeira letra maiúscula e telefone legível.
const MINUSCULAS = new Set(['da', 'de', 'do', 'das', 'dos', 'e', 'di', 'du']);

// "CEZAR EDUARDO marcante DOS santos" -> "Cezar Eduardo Marcante dos Santos". Sem nome, devolve vazio.
export function nomeProprio(s) {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  return t.toLocaleLowerCase('pt-BR').split(' ').map((p, i) => {
    if (i > 0 && MINUSCULAS.has(p)) return p;
    return p.split(/([-'])/).map((q) => (q.length ? q[0].toLocaleUpperCase('pt-BR') + q.slice(1) : q)).join('');
  }).join(' ');
}

// Dígitos de telefone BR -> "(11) 97733-4489" / "(11) 3333-4444". Com 55 na frente, tira. Fora do padrão, devolve os dígitos.
export function telefoneBR(s) {
  let d = String(s ?? '').replace(/\D/g, '');
  if (!d) return '';
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) d = d.slice(2);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return d;
}
