/** Parses a command line into pipelines. Expansion happens later, when variables and files are known. */
export interface Segment { text: string; quote: '' | "'" | '"' }
export type Word = Segment[];
export interface Redirect { op: '>' | '>>' | '<' | '2>'; target: Word }
export interface Simple { words: Word[]; redirects: Redirect[] }
export interface Step { join: ';' | '&&' | '||'; pipe: Simple[] }

export class SyntaxErr extends Error {}

type Token = { op: string } | { word: Word };

function tokenize(line: string): Token[] {
  const out: Token[] = [];
  let word: Word | null = null, i = 0;
  const add = (text: string, quote: Segment['quote']) => {
    word ??= [];
    const last = word[word.length - 1];
    if (last && last.quote === quote) last.text += text;
    else word.push({ text, quote });
  };
  const flush = () => { if (word) out.push({ word }); word = null; };
  while (i < line.length) {
    const c = line[i]!;
    if (c === ' ' || c === '\t') { flush(); i++; continue; }
    if (c === '#' && !word) break;
    if (c === "'" || c === '"') {
      let j = i + 1, text = '';
      while (j < line.length && line[j] !== c) {
        if (c === '"' && line[j] === '\\' && /["\\$]/.test(line[j + 1] ?? '')) {
          // An escaped character must not be expanded, so it goes in as single-quoted text.
          if (text) add(text, '"');
          add(line[j + 1]!, "'");
          text = '';
          j += 2;
        } else text += line[j++];
      }
      if (j >= line.length) throw new SyntaxErr(`unexpected end of line while looking for matching ${c}`);
      add(text, c);
      i = j + 1;
      continue;
    }
    if (c === '\\' && i + 1 < line.length) { add(line[i + 1]!, "'"); i += 2; continue; }
    const op = (!word && /^2>(?:&1)?/.exec(line.slice(i))?.[0]) || /^(&&|\|\||>>|[|;<>&])/.exec(line.slice(i))?.[0];
    if (op) { flush(); out.push({ op }); i += op.length; continue; }
    add(c, '');
    i++;
  }
  flush();
  return out;
}

export function parse(line: string): Step[] {
  const steps: Step[] = [];
  let cur: Simple = { words: [], redirects: [] }, pipe: Simple[] = [], join: Step['join'] = ';';
  const tokens = tokenize(line);
  const endSimple = (op: string) => {
    if (!cur.words.length) throw new SyntaxErr(`syntax error near unexpected token '${op}'`);
    pipe.push(cur);
    cur = { words: [], redirects: [] };
  };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    if ('word' in t) { cur.words.push(t.word); continue; }
    if (t.op === '2>&1') continue;
    if (t.op === '&') throw new SyntaxErr("background jobs are not supported, open another terminal instead (Alt+Enter)");
    if (t.op === '>' || t.op === '>>' || t.op === '<' || t.op === '2>') {
      const next = tokens[++i];
      if (!next || !('word' in next)) throw new SyntaxErr("syntax error near unexpected token 'newline'");
      cur.redirects.push({ op: t.op, target: next.word });
      continue;
    }
    endSimple(t.op);
    if (t.op === '|') continue;
    steps.push({ join, pipe });
    pipe = [];
    join = t.op as Step['join'];
  }
  if (cur.words.length || cur.redirects.length || pipe.length) {
    endSimple('newline');
    steps.push({ join, pipe });
  } else if (join !== ';') throw new SyntaxErr('syntax error: unexpected end of line');
  return steps;
}
