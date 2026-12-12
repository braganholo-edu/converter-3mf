// Mede o que importa para suporte e aderência: partes no ar, apoio na mesa e altura.
import { convexo } from "./geometria.js";
import { medirForma } from "./forma.js";

const SUSPENSO = -Math.cos(30 * Math.PI / 180); // o mesmo limite de 30° que o Orca usa por padrão
const PLANO = -0.985;
const REGIAO_MINIMA = 40; // mm² vistos de baixo; menos que isso costuma sair sem suporte
const PONTE = 25; // mm; vão apoiado dos dois lados até aqui costuma sair sem suporte

const areaDe = h => Math.abs(h.reduce((s, [x, y], i) => { const [a, b] = h[(i + 1) % h.length]; return s + x * b - a * y; }, 0)) / 2;

function larguraMinima(h) {
  if (h.length < 3) return 0;
  let menor = Infinity;
  for (let i = 0; i < h.length; i++) {
    const [x1, y1] = h[i], [x2, y2] = h[(i + 1) % h.length], c = Math.hypot(x2 - x1, y2 - y1);
    if (c < 1e-6) continue;
    let d = 0;
    for (const [x, y] of h) d = Math.max(d, Math.abs((x2 - x1) * (y - y1) - (y2 - y1) * (x - x1)) / c);
    menor = Math.min(menor, d);
  }
  return Number.isFinite(menor) ? menor : 0;
}

// Faixa em volta do apoio, onde ficaria a aba. Serve só para mostrar na tela.
function faixa(h, z, larga) {
  if (h.length < 3) return new Float32Array();
  const cx = h.reduce((s, p) => s + p[0], 0) / h.length, cy = h.reduce((s, p) => s + p[1], 0) / h.length, r = [];
  const fora = h.map(([x, y]) => { const d = Math.hypot(x - cx, y - cy) || 1; return [x + (x - cx) / d * larga, y + (y - cy) / d * larga]; });
  h.forEach((a, i) => { const j = (i + 1) % h.length, b = h[j], A = fora[i], B = fora[j]; r.push(...a, z, ...A, z, ...b, z, ...A, z, ...B, z, ...b, z); });
  return new Float32Array(r);
}

// peca: { formas: [{ malha, t }], limites }. Devolve áreas em mm² e, em marcas, os triângulos de cada parte
// para pintar na vista 3D, contados a partir do canto da peça.
export function analisarPeca(peca, malhas) {
  const chao = peca.limites[2], altura = peca.limites[5] - chao;
  const regioes = [], solo = [], folhas = [];
  let apoio = 0;
  for (const f of peca.formas) {
    const m = malhas.get(f.malha);
    if (!m) continue;
    const { pos, idx } = m, t = f.t, n = pos.length / 3, w = new Float32Array(pos.length);
    for (let i = 0; i < pos.length; i += 3) {
      const a = pos[i], b = pos[i + 1], c = pos[i + 2];
      w[i] = a * t[0] + b * t[3] + c * t[6] + t[9];
      w[i + 1] = a * t[1] + b * t[4] + c * t[7] + t[10];
      w[i + 2] = a * t[2] + b * t[5] + c * t[8] + t[11];
    }
    const det = t[0] * (t[4] * t[8] - t[5] * t[7]) - t[1] * (t[3] * t[8] - t[5] * t[6]) + t[2] * (t[3] * t[7] - t[4] * t[6]);
    const lado = det < 0 ? -1 : 1, perto = chao + 0.15 + (m.passo ?? 0) * Math.max(Math.hypot(t[2], t[5], t[8]), 1e-6) * 0.75;
    folhas.push({ w, idx, lado });
    const pai = new Int32Array(n).fill(-1);
    const achar = v => { while (pai[v] !== v) { pai[v] = pai[pai[v]]; v = pai[v]; } return v; };
    const faces = [];
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i], b = idx[i + 1], c = idx[i + 2];
      const ax = w[a * 3], ay = w[a * 3 + 1], az = w[a * 3 + 2];
      const ux = w[b * 3] - ax, uy = w[b * 3 + 1] - ay, uz = w[b * 3 + 2] - az, vx = w[c * 3] - ax, vy = w[c * 3 + 1] - ay, vz = w[c * 3 + 2] - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = (ux * vy - uy * vx) * lado, tam = Math.hypot(nx, ny, nz);
      if (!tam || nz >= 0) continue;
      const sombra = -nz / 2, zb = w[b * 3 + 2], zc = w[c * 3 + 2];
      if (Math.max(az, zb, zc) <= perto) {
        if (nz / tam < -0.5) { apoio += sombra; solo.push([ax, ay], [w[b * 3], w[b * 3 + 1]], [w[c * 3], w[c * 3 + 1]]); }
        continue;
      }
      if (nz / tam > SUSPENSO || (az + zb + zc) / 3 <= perto) continue;
      for (const v of [a, b, c]) if (pai[v] < 0) pai[v] = v;
      const r = achar(a); pai[achar(b)] = r; pai[achar(c)] = achar(a);
      faces.push(i, sombra, nz / tam < PLANO ? sombra : 0);
    }
    const grupos = new Map();
    for (let i = 0; i < faces.length; i += 3) {
      const r = achar(idx[faces[i]]);
      let g = grupos.get(r);
      if (!g) grupos.set(r, g = { area: 0, plana: 0, faces: [], planas: [] });
      g.area += faces[i + 1]; g.plana += faces[i + 2]; g.faces.push(faces[i], faces[i + 1]); if (faces[i + 2]) g.planas.push(faces[i]);
    }
    // Beiradas onde a peça continua para baixo seguram a região. Se cercam tudo, é ponte ou topo de furo.
    const marcada = new Uint8Array(idx.length / 3);
    for (let i = 0; i < faces.length; i += 3) marcada[faces[i] / 3] = 1;
    if (faces.length) for (let i = 0; i < idx.length; i += 3) {
      if (marcada[i / 3]) continue;
      for (let e = 0; e < 3; e++) {
        const a = idx[i + e], b = idx[i + (e + 1) % 3], c = idx[i + (e + 2) % 3];
        if (pai[a] < 0 || pai[b] < 0 || achar(a) !== achar(b) || w[c * 3 + 2] > Math.min(w[a * 3 + 2], w[b * 3 + 2]) - 0.05) continue;
        const g = grupos.get(achar(a));
        if (g?.area >= REGIAO_MINIMA) (g.presas ??= []).push([w[a * 3], w[a * 3 + 1]], [w[b * 3], w[b * 3 + 1]]);
      }
    }
    for (const g of grupos.values()) if (g.area >= REGIAO_MINIMA) {
      const v = [];
      for (let j = 0; j < g.faces.length; j += 2) for (let e = 0; e < 3; e++) { const k = idx[g.faces[j] + e] * 3; v.push([w[k], w[k + 1]]); }
      const h = convexo(v);
      g.ponte = Boolean(g.presas) && areaDe(convexo(g.presas)) >= 0.85 * areaDe(h) && larguraMinima(h) <= PONTE;
      regioes.push({ ...g, w, idx });
    }
  }
  // Uma peça montada em partes tem fundos que já descansam em outra parte. Esses não contam.
  const pontos = [];
  for (const g of regioes) {
    const passo = Math.max(1, Math.floor(g.faces.length / 2 / 24)) * 2;
    g.livres = 0; g.total = 0;
    for (let j = 0; j < g.faces.length; j += passo) {
      const i = g.faces[j], v = [0, 1, 2].map(k => g.idx[i + k] * 3), q = e => (g.w[v[0] + e] + g.w[v[1] + e] + g.w[v[2] + e]) / 3;
      pontos.push({ g, x: q(0) + 1e-4, y: q(1) + 2e-4, z: q(2) - 0.02, dentro: 0, topo: -Infinity, peso: g.faces[j + 1] });
    }
  }
  pontos.sort((a, b) => a.x - b.x);
  const xs = Float64Array.from(pontos, p => p.x);
  if (pontos.length) for (const { w, idx, lado } of folhas) for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const x1 = w[a], x2 = w[b], x3 = w[c], x0 = Math.min(x1, x2, x3), x9 = Math.max(x1, x2, x3);
    let lo = 0, hi = xs.length;
    while (lo < hi) { const k = (lo + hi) >> 1; xs[k] < x0 ? lo = k + 1 : hi = k; }
    if (lo >= xs.length || xs[lo] > x9) continue;
    const y1 = w[a + 1], y2 = w[b + 1], y3 = w[c + 1], d = (x2 - x1) * (y3 - y1) - (x3 - x1) * (y2 - y1);
    if (Math.abs(d) < 1e-9) continue;
    for (; lo < xs.length && xs[lo] <= x9; lo++) {
      const p = pontos[lo], s = ((p.x - x1) * (y3 - y1) - (x3 - x1) * (p.y - y1)) / d, u = ((x2 - x1) * (p.y - y1) - (p.x - x1) * (y2 - y1)) / d;
      if (s < 0 || u < 0 || s + u > 1) continue;
      const z = w[a + 2] + s * (w[b + 2] - w[a + 2]) + u * (w[c + 2] - w[a + 2]);
      if (z >= p.z) continue;
      if (d * lado < 0) p.dentro++; else { p.dentro--; p.topo = Math.max(p.topo, z); }
    }
  }
  for (const p of pontos) { p.g.total += p.peso; if (p.dentro <= 0 && p.z - p.topo > 0.3) p.g.livres += p.peso; }
  let suspensa = 0, plana = 0, solta = 0;
  const m = { solta: [], suspensa: [], plana: [], curva: [] }, [x0, y0] = peca.limites;
  const pintar = (nome, g, i) => { for (let e = 0; e < 3; e++) { const k = g.idx[i + e] * 3; m[nome].push(g.w[k] - x0, g.w[k + 1] - y0, g.w[k + 2]); } };
  for (const g of regioes) {
    const k = g.total ? g.livres / g.total : 0, a = g.area * k;
    if (a < REGIAO_MINIMA) continue;
    suspensa += a; plana += g.plana * k; if (!g.ponte) solta += a;
    for (let j = 0; j < g.faces.length; j += 2) { pintar("suspensa", g, g.faces[j]); if (!g.ponte) pintar("solta", g, g.faces[j]); }
    for (const i of g.planas) pintar("plana", g, i);
  }
  for (const { w, idx } of folhas) for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3, ux = w[b] - w[a], uy = w[b + 1] - w[a + 1], uz = w[b + 2] - w[a + 2], vx = w[c] - w[a], vy = w[c + 1] - w[a + 1], vz = w[c + 2] - w[a + 2];
    const nz = ux * vy - uy * vx, k = Math.abs(nz) / (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, nz) || 1);
    if (k > 0.25 && k <= 0.985) for (const v of [a, b, c]) m.curva.push(w[v] - x0, w[v + 1] - y0, w[v + 2]);
  }
  const base = convexo(solo), marcas = { aba: faixa(base.map(([x, y]) => [x - x0, y - y0]), chao + 0.3, 5) };
  for (const [k, v] of Object.entries(m)) marcas[k] = new Float32Array(v);
  return { altura, apoio, larguraApoio: larguraMinima(base), suspensa, plana, solta, marcas, forma: medirForma(folhas, chao, altura, peca.formas.some(f => malhas.get(f.malha)?.passo)) };
}
