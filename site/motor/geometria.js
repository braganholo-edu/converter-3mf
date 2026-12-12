// Lê as malhas em fluxo e calcula o contorno real de cada peça vista de cima.
import { ErroDeProjeto } from "./zip.js";
import { atributos, decodificar, local } from "./xml.js";

export const RAIZ = "3D/3dmodel.model";
const IDENTIDADE = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
// Peças auxiliares não são impressas e não contam para o tamanho.
const AUXILIARES = new Set(["modifier_part", "negative_part", "support_blocker", "support_enforcer"]);
const utf8 = new TextDecoder();

function matriz(v) {
  if (!v) return IDENTIDADE;
  const m = v.trim().split(/\s+/).map(Number);
  if (m.length !== 12 || !m.every(Number.isFinite)) throw new ErroDeProjeto("Uma peça do projeto tem posição inválida.");
  return m;
}

// Vetores-linha: primeiro a, depois b.
function compor(a, b) {
  const r = new Array(12);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
    r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j] + (i === 3 ? b[9 + j] : 0);
  }
  return r;
}

class Pontos {
  constructor() { this.d = new Float32Array(3072); this.n = 0; }
  somar(x, y, z) {
    if (this.n + 3 > this.d.length) { const d = new Float32Array(this.d.length * 2); d.set(this.d); this.d = d; }
    this.d[this.n++] = x; this.d[this.n++] = y; this.d[this.n++] = z;
  }
}

// Malha para a vista 3D. Peças muito densas são simplificadas enquanto o arquivo
// é lido: vértices próximos viram um só e os triângulos que somem são descartados.
let grade = null;
class Malha {
  constructor(pontos, detalhe) {
    const n = pontos.n / 3, d = pontos.d;
    this.idx = new Uint32Array(3072); this.n = 0; this.mapa = null;
    if (n <= 40000) { this.pos = d.slice(0, pontos.n); this.limite = n; return; }
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pontos.n; i++) { const e = i % 3, v = d[i]; if (v < min[e]) min[e] = v; if (v > max[e]) max[e] = v; }
    const R = detalhe, passo = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / (R - 1) || 1;
    if (grade?.length !== R ** 3) grade = new Int32Array(R ** 3);
    grade.fill(0);
    const mapa = new Uint32Array(n), soma = [], conta = [];
    for (let v = 0, i = 0; v < n; v++, i += 3) {
      const c = Math.round((d[i] - min[0]) / passo) + R * (Math.round((d[i + 1] - min[1]) / passo) + R * Math.round((d[i + 2] - min[2]) / passo));
      let k = grade[c];
      if (!k) { conta.push(0); soma.push(0, 0, 0); k = grade[c] = conta.length; }
      k--; mapa[v] = k; conta[k]++;
      soma[k * 3] += d[i]; soma[k * 3 + 1] += d[i + 1]; soma[k * 3 + 2] += d[i + 2];
    }
    this.pos = Float32Array.from(soma, (s, i) => s / conta[(i / 3) | 0]);
    this.mapa = mapa; this.limite = n; this.passo = passo;
  }
  somar(a, b, c) {
    if (a >= this.limite || b >= this.limite || c >= this.limite) return;
    if (this.mapa) { a = this.mapa[a]; b = this.mapa[b]; c = this.mapa[c]; }
    if (a === b || b === c || a === c) return;
    if (this.n + 3 > this.idx.length) { const i = new Uint32Array(this.idx.length * 2); i.set(this.idx); this.idx = i; }
    this.idx[this.n++] = a; this.idx[this.n++] = b; this.idx[this.n++] = c;
  }
}

let cursor = 0;
function numero(b, p) {
  let neg = false, v = 0, casas = 0, c = b[p];
  if (c === 45) { neg = true; c = b[++p]; } else if (c === 43) c = b[++p];
  while (c >= 48 && c <= 57) { v = v * 10 + c - 48; c = b[++p]; }
  if (c === 46) { c = b[++p]; while (c >= 48 && c <= 57) { if (casas < 17) { v = v * 10 + c - 48; casas++; } c = b[++p]; } }
  let exp = 0;
  if (c === 101 || c === 69) {
    let en = false; c = b[++p];
    if (c === 45) { en = true; c = b[++p]; } else if (c === 43) c = b[++p];
    while (c >= 48 && c <= 57) { exp = exp * 10 + c - 48; c = b[++p]; }
    if (en) exp = -exp;
  }
  cursor = p;
  exp -= casas;
  if (exp) v = exp < 0 ? v / 10 ** -exp : v * 10 ** exp;
  return neg ? -v : v;
}

// Percorre as marcas do fluxo. Vértices têm caminho rápido, sem criar textos.
async function varrer(fluxo, { vertice, triangulo, marca, texto }) {
  const leitor = fluxo.getReader();
  let b = new Uint8Array(0), base = 0;
  const xyz = [0, 0, 0];
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    if (b.length) { const j = new Uint8Array(b.length + value.length); j.set(b); j.set(value, b.length); b = j; } else b = value;
    const n = b.length;
    let i = 0, usado = 0;
    for (;;) {
      while (i < n && b[i] !== 60) i++;
      if (i >= n) { usado = texto.ativo() ? usado : n; break; }
      let f = i + 1;
      const c = b[f];
      if (c === 33 && (f + 2 >= n || (b[f + 1] === 45 && b[f + 2] === 45))) { // comentário
        while (f + 2 < n && !(b[f] === 45 && b[f + 1] === 45 && b[f + 2] === 62 && f > i + 3)) f++;
        if (f + 2 >= n) { if (!texto.ativo()) usado = i; break; }
        i = usado = f + 3; continue;
      }
      let aspas = 0;
      while (f < n) {
        const k = b[f];
        if (aspas) { if (k === aspas) aspas = 0; } else if (k === 62) break; else if (k === 34 || k === 39) aspas = k;
        f++;
      }
      if (f >= n) { if (!texto.ativo()) usado = i; break; }
      if (c === 118 && b[i + 6] === 120 && b[i + 7] <= 32) { // <vertex
        let achou = 0;
        for (let p = i + 7; p < f;) {
          const k = b[p];
          if (k >= 120 && k <= 122 && b[p + 1] === 61 && b[p - 1] <= 32) { xyz[k - 120] = numero(b, p + 3); if (cursor > p + 3 && (b[cursor] === 34 || b[cursor] === 39)) achou++; p = cursor + 1; } else p++;
        }
        if (achou !== 3) throw new ErroDeProjeto("A geometria do projeto está danificada.");
        vertice(xyz[0], xyz[1], xyz[2]);
      } else if (c === 116 && b[i + 9] <= 32) { // <triangle v1= v2= v3=
        let v1 = -1, v2 = -1, v3 = -1, p = i + 10;
        for (let achou = 0; p < f && achou < 3;) {
          if (b[p] === 118 && b[p + 2] === 61 && b[p - 1] <= 32) {
            const q = b[p + 1]; let v = 0, k = p + 4;
            while (b[k] >= 48 && b[k] <= 57) v = v * 10 + b[k++] - 48;
            if (q === 49) v1 = v; else if (q === 50) v2 = v; else if (q === 51) v3 = v;
            achou++; p = k + 1;
          } else p++;
        }
        // Pintura de cor: paint_color no Bambu e no Orca, mmu_segmentation no Prusa.
        let cor = false;
        for (; p + 7 < f && !cor; p++) cor = (b[p] === 112 && b[p + 4] === 116 && b[p + 5] === 95 && b[p + 6] === 99) || (b[p] === 109 && b[p + 1] === 109 && b[p + 2] === 117 && b[p + 3] === 95);
        if (v1 >= 0 && v2 >= 0 && v3 >= 0) triangulo(v1, v2, v3, cor);
      } else {
        if (c !== 63 && c !== 33) marca(utf8.decode(b.subarray(i, f + 1)), base + i, f + 1 - i, () => utf8.decode(b.subarray(usado, i)));
      }
      i = usado = f + 1;
    }
    b = b.slice(usado);
    base += usado;
  }
}

async function lerModelo(zip, caminho, m, detalhe) {
  let objeto = null, campo = null;
  await varrer(await zip.fluxo(caminho), {
    texto: { ativo: () => campo !== null },
    vertice(x, y, z) { objeto?.pontos.somar(x, y, z); },
    triangulo(a, b, c, cor) { if (cor && objeto) objeto.pintado = true; if (objeto) (objeto.malha ??= new Malha(objeto.pontos, detalhe)).somar(a, b, c); },
    marca(t, pos, tam, antes) {
      const fecha = t[1] === "/";
      const nome = local(t.slice(fecha ? 2 : 1).match(/^[^\s\/>]+/)[0]);
      if (fecha) {
        if (nome === "object") { if (objeto?.malha) objeto.malha.mapa = null; objeto = null; }
        if (nome === "metadata" && campo) { m.info[campo] = decodificar(antes()).trim(); campo = null; }
        return;
      }
      if (nome === "object") {
        objeto = { pontos: new Pontos(), componentes: [] };
        m.objetos.set(caminho + "#" + atributos(t).id, objeto);
        if (t.endsWith("/>")) objeto = null;
      } else if (nome === "component" && objeto) {
        const a = atributos(t);
        const ref = Object.entries(a).find(([k]) => local(k) === "path")?.[1];
        const outro = ref ? new URL(ref, "file:///" + caminho.replaceAll("%", "%25")).pathname.slice(1) : caminho;
        const alvo = ref ? decodeURIComponent(outro) : caminho;
        objeto.componentes.push({ chave: alvo + "#" + a.objectid, id: a.objectid, t: matriz(a.transform) });
        m.pendentes.add(alvo);
      } else if (nome === "item" && caminho === RAIZ) {
        const a = atributos(t), vez = m.vezes.get(a.objectid) ?? 0;
        m.vezes.set(a.objectid, vez + 1);
        m.itens.push({ objeto: a.objectid, vez, pos, tam, marca: t, t: matriz(a.transform), imprimivel: a.printable !== "0" });
      } else if (nome === "model") {
        if ((atributos(t).unit ?? "millimeter") !== "millimeter") throw new ErroDeProjeto("O conversor aceita projetos em milímetros.");
      } else if (nome === "metadata" && caminho === RAIZ && !t.endsWith("/>")) {
        const k = atributos(t).name;
        if (k === "Title" || k === "Designer") campo = k;
      }
    },
  });
}

// Contorno convexo: por faixa de X basta guardar os extremos em Y.
function projetar(p, t) {
  const n = p.n, d = p.d;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i += 3) {
    const a = d[i], b = d[i + 1], c = d[i + 2];
    const x = a * t[0] + b * t[3] + c * t[6], y = a * t[1] + b * t[4] + c * t[7], z = a * t[2] + b * t[5] + c * t[8];
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  const F = 96, passo = (x1 - x0) / F || 1;
  const bx = new Float64Array(F + 1), by = new Float64Array(F + 1).fill(Infinity);
  const cx = new Float64Array(F + 1), cy = new Float64Array(F + 1).fill(-Infinity);
  for (let i = 0; i < n; i += 3) {
    const a = d[i], b = d[i + 1], c = d[i + 2];
    const x = a * t[0] + b * t[3] + c * t[6], y = a * t[1] + b * t[4] + c * t[7];
    const f = ((x - x0) / passo) | 0;
    if (y < by[f]) { by[f] = y; bx[f] = x; }
    if (y > cy[f]) { cy[f] = y; cx[f] = x; }
  }
  const pts = [];
  for (let f = 0; f <= F; f++) if (by[f] !== Infinity) pts.push([bx[f], by[f]], [cx[f], cy[f]]);
  return { limites: [x0, y0, z0, x1, y1, z1], contorno: convexo(pts) };
}

export function convexo(pts) {
  pts = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const lado = lista => {
    const h = [];
    for (const p of lista) {
      while (h.length > 1) {
        const [a, b] = [h.at(-2), h.at(-1)];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        h.pop();
      }
      h.push(p);
    }
    h.pop();
    return h;
  };
  return [...lado(pts), ...lado(pts.reverse())];
}

// ajustes: Map(objeto → { nome, extrusor, partes: Map(id → { tipo, extrusor }) })
export async function lerGeometria(zip, ajustes, aviso = () => {}, detalhe = 128) {
  const m = { objetos: new Map(), itens: [], vezes: new Map(), pendentes: new Set([RAIZ]), info: {} };
  const lidos = new Set();
  for (;;) {
    const proximo = [...m.pendentes].find(c => !lidos.has(c));
    if (!proximo) break;
    lidos.add(proximo);
    await lerModelo(zip, proximo, m, detalhe);
    aviso(lidos.size, m.pendentes.size);
  }
  const memoria = new Map(), malhas = new Map();
  for (const item of m.itens) {
    const ajuste = ajustes.get(item.objeto);
    item.formas = [];
    const visitar = (chave, t, parte, pilha) => {
      if (pilha.includes(chave) || pilha.length > 64) throw new ErroDeProjeto("A montagem das peças está inválida.");
      const o = m.objetos.get(chave);
      if (!o) throw new ErroDeProjeto("O projeto referencia uma peça que não está no arquivo.");
      if (o.pontos.n) {
        const k = chave + "|" + t.slice(0, 9).join(" ");
        if (!memoria.has(k)) memoria.set(k, projetar(o.pontos, t));
        const { limites: l, contorno } = memoria.get(k), [dx, dy, dz] = t.slice(9);
        if (o.malha?.n && !malhas.has(chave)) malhas.set(chave, { pos: o.malha.pos, idx: o.malha.idx.slice(0, o.malha.n), passo: o.malha.passo ?? 0 });
        item.formas.push({
          malha: chave, t, pintada: Boolean(o.pintado),
          extrusor: Number(parte?.extrusor) || Number(ajuste?.extrusor) || 1,
          limites: [l[0] + dx, l[1] + dy, l[2] + dz, l[3] + dx, l[4] + dy, l[5] + dz],
          contorno: contorno.map(([x, y]) => [x + dx, y + dy]),
        });
      }
      for (const c of o.componentes) {
        const p = pilha.length ? parte : ajuste?.partes.get(c.id);
        if (AUXILIARES.has(p?.tipo)) continue;
        visitar(c.chave, compor(c.t, t), p, [...pilha, chave]);
      }
    };
    visitar(RAIZ + "#" + item.objeto, item.t, null, []);
    item.formas.sort((a, b) => a.limites[5] - b.limites[5]);
  }
  return { itens: m.itens, info: m.info, malhas };
}
