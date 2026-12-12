// Leitor mínimo de marcas XML que informa a posição de cada uma, para editar
// só o trecho necessário e manter o resto do documento byte a byte.
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export function decodificar(s) {
  return s.includes("&") ? s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (t, h, d, n) =>
    h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(+d) : ENT[n] ?? t) : s;
}

export function codificar(s) {
  return String(s).replace(/[&<>"\n\r\t]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? `&#${c.charCodeAt(0)};`);
}

export function atributos(marca) {
  const a = {};
  for (const m of marca.matchAll(/([^\s=<>"'/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) a[m[1]] = decodificar(m[2] ?? m[3]);
  return a;
}

export const local = nome => nome.slice(nome.indexOf(":") + 1);

const MARCA = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<(\/?)([^\s\/>]+)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;

// Árvore com posições: { nome, at, ini, fim, filhos, abre: [ini, fim] }
export function arvore(xml) {
  const raiz = { nome: "", at: {}, filhos: [], ini: 0, fim: xml.length };
  const pilha = [raiz];
  for (const m of xml.matchAll(MARCA)) {
    if (!m[2]) continue;
    const fim = m.index + m[0].length;
    if (m[1]) {
      if (pilha.length < 2) throw new SyntaxError("XML inválido");
      const no = pilha.pop();
      if (no.marca !== m[2]) throw new SyntaxError("XML inválido");
      no.fim = fim;
      continue;
    }
    const no = { nome: local(m[2]), marca: m[2], at: atributos(m[3]), ini: m.index, fim, abre: [m.index, fim], filhos: [] };
    pilha.at(-1).filhos.push(no);
    if (!m[3].endsWith("/")) pilha.push(no);
  }
  if (pilha.length !== 1 || !raiz.filhos.length) throw new SyntaxError("XML inválido");
  return raiz.filhos[0];
}

export function* todos(no) {
  yield no;
  for (const f of no.filhos) yield* todos(f);
}

export const filhos = (no, nome) => no.filhos.filter(f => f.nome === nome);

export function metadados(no) {
  const m = {};
  for (const f of filhos(no, "metadata")) if (f.at.key !== undefined) m[f.at.key] = f.at.value;
  return m;
}

export function comAtributo(marca, nome, valor) {
  const novo = `${nome}="${codificar(valor)}"`;
  const re = new RegExp(`(\\s)${nome}\\s*=\\s*(?:"[^"]*"|'[^']*')`);
  return re.test(marca) ? marca.replace(re, (_, e) => e + novo) : marca.replace(/\s*(\/?)>$/, (_, f) => ` ${novo}${f}>`);
}

// edicoes: [ini, fim, texto]
export function editar(xml, edicoes) {
  let saida = "", p = 0;
  for (const [ini, fim, novo] of edicoes.sort((a, b) => a[0] - b[0])) {
    if (ini < p) continue;
    saida += xml.slice(p, ini) + novo;
    p = fim;
  }
  return saida + xml.slice(p);
}
