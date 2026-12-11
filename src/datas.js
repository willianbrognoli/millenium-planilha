const FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const partes = (d) => Object.fromEntries(FMT.formatToParts(d).map((p) => [p.type, p.value]));

// AAAA-MM-DD no fuso de São Paulo.
export function diaSP(d = new Date()) {
  const p = partes(d);
  return `${p.year}-${p.month}-${p.day}`;
}
// "AAAA-MM-DD HH:MM" em São Paulo (a planilha entende como data em qualquer idioma).
export function dataHoraSP(d) {
  const p = partes(d);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}
export function somarDias(dia, n) {
  const d = new Date(`${dia}T12:00:00-03:00`);
  return diaSP(new Date(d.getTime() + n * 86_400_000));
}
export const ehDia = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(`${s}T12:00:00-03:00`).getTime());
