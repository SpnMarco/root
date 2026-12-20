const wrap = (code: string) => (s: string | number) => `\x1b[${code}m${s}\x1b[0m`;
export const red = wrap('91'), green = wrap('92'), amber = wrap('93'), blue = wrap('94'), cyan = wrap('96'), dim = wrap('90'), bold = wrap('1');
export const strip = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '');
export const pad = (s: string | number, n: number) => {
  const t = String(s);
  return t + ' '.repeat(Math.max(0, n - strip(t).length));
};
/** Break prose at spaces so a terminal never splits a word. */
export const wrapText = (s: string, width = 76) => s.replace(new RegExp(`(?![^\\n]{1,${width}}$)([^\\n]{1,${width}}) `, 'gm'), '$1\n');
export function table(rows: (string | number)[][]): string {
  const widths: number[] = [];
  for (const r of rows) r.forEach((c, i) => { widths[i] = Math.max(widths[i] ?? 0, strip(String(c)).length); });
  return rows.map((r) => r.map((c, i) => (i === r.length - 1 ? String(c) : pad(c, widths[i]! + 2))).join('')).join('\n') + '\n';
}
