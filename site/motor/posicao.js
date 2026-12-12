// Distribui as peças na mesa de destino. Usado pela tela (prévia) e pela conversão,
// para que o que aparece no desenho seja o que sai no arquivo.
const FOLGA = 0.02;
const DIST = 1.2; // passo entre placas no Orca, em larguras de mesa

export function poligono(lista) {
  return (Array.isArray(lista) ? lista : []).map(p => String(p).split("x").map(Number)).filter(p => p.length === 2 && p.every(Number.isFinite));
}

export function mesa(maquina) {
  const pts = poligono(maquina.printable_area);
  if (pts.length < 3) return null;
  const x = pts.map(p => p[0]), y = pts.map(p => p[1]);
  const m = { x0: Math.min(...x), y0: Math.min(...y), x1: Math.max(...x), y1: Math.max(...y), pts };
  m.l = m.x1 - m.x0; m.p = m.y1 - m.y0; m.a = Number(maquina.printable_height) || 0;
  m.retangular = pts.length === 4 && pts.every(([px, py]) => (px === m.x0 || px === m.x1) && (py === m.y0 || py === m.y1));
  const zona = poligono(maquina.bed_exclude_area);
  m.zona = zona.length > 2 ? zona : null;
  return m;
}

function tocam(a, b) { // convexos, teste dos eixos separadores
  for (const [p, q] of [[a, b], [b, a]]) {
    for (let i = 0; i < p.length; i++) {
      const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length];
      const nx = y2 - y1, ny = x1 - x2;
      if (!nx && !ny) continue;
      let p0 = Infinity, p1 = -Infinity, q0 = Infinity, q1 = -Infinity;
      for (const [x, y] of p) { const v = x * nx + y * ny; p0 = Math.min(p0, v); p1 = Math.max(p1, v); }
      for (const [x, y] of q) { const v = x * nx + y * ny; q0 = Math.min(q0, v); q1 = Math.max(q1, v); }
      const tol = FOLGA * Math.hypot(nx, ny);
      if (p1 <= q0 + tol || q1 <= p0 + tol) return false;
    }
  }
  return true;
}

const uniao = pecas => pecas.reduce((u, p) => [Math.min(u[0], p.limites[0]), Math.min(u[1], p.limites[1]), Math.max(u[2], p.limites[3]), Math.max(u[3], p.limites[4])], [Infinity, Infinity, -Infinity, -Infinity]);

// projeto.placas: [{ pecas: [{ nome, limites, formas }] }] em coordenadas da própria placa.
export function posicionar(projeto, destino, centralizar) {
  const de = projeto.mesa, para = destino;
  const placas = projeto.placas.map(placa => {
    const pecas = placa.pecas.filter(p => p.imprimivel && p.formas.length);
    let dx = 0, dy = 0;
    const bate = (x, y) => para.zona && pecas.some(p => p.formas.some(f => f.contorno.length > 2 && tocam(f.contorno.map(([a, b]) => [a + x, b + y]), para.zona)));
    if (centralizar && pecas.length) {
      const u = uniao(pecas);
      const eixo = (u0, u1, o0, o1, n0, n1) => {
        const livre = n1 - n0 - (u1 - u0);
        if (livre < 0) return (n0 + n1 - u0 - u1) / 2;
        const borda = Math.min(1, livre / 2);
        return Math.min(Math.max((n0 + n1 - o0 - o1) / 2, n0 + borda - u0), n1 - borda - u1);
      };
      dx = eixo(u[0], u[2], de.x0, de.x1, para.x0, para.x1);
      dy = eixo(u[1], u[3], de.y0, de.y1, para.y0, para.y1);
      if (bate(dx, dy)) { // desvia da área proibida se houver espaço
        const zx = Math.max(...para.zona.map(p => p[0])), zy = Math.max(...para.zona.map(p => p[1]));
        const wx = Math.min(...para.zona.map(p => p[0])), wy = Math.min(...para.zona.map(p => p[1]));
        const opcoes = [[zx + 1 - u[0], dy], [wx - 1 - u[2], dy], [dx, zy + 1 - u[1]], [dx, wy - 1 - u[3]]]
          .filter(([x, y]) => u[0] + x >= para.x0 && u[2] + x <= para.x1 && u[1] + y >= para.y0 && u[3] + y <= para.y1 && !bate(x, y))
          .sort((a, b) => Math.hypot(a[0] - dx, a[1] - dy) - Math.hypot(b[0] - dx, b[1] - dy));
        if (opcoes.length) [dx, dy] = opcoes[0];
      }
      if (Math.abs(dx) < 1e-6) dx = 0;
      if (Math.abs(dy) < 1e-6) dy = 0;
    }
    const situacao = pecas.map(p => {
      const [x0, y0, , x1, y1, z1] = p.limites, l = x1 - x0, c = y1 - y0;
      const cabe = (a, b) => a <= para.l + FOLGA && b <= para.p + FOLGA;
      let s = "ok";
      if (z1 > para.a + FOLGA) s = "alta";
      else if (!cabe(l, c)) s = cabe(c, l) ? "girar" : "grande";
      else if (x0 + dx < para.x0 - FOLGA || x1 + dx > para.x1 + FOLGA || y0 + dy < para.y0 - FOLGA || y1 + dy > para.y1 + FOLGA) s = "fora";
      else if (para.zona && p.formas.some(f => f.contorno.length > 2 && tocam(f.contorno.map(([a, b]) => [a + dx, b + dy]), para.zona))) s = "zona";
      const rente = s === "ok" && Math.min(x0 + dx - para.x0, para.x1 - x1 - dx, y0 + dy - para.y0, para.y1 - y1 - dy) < 2;
      return { peca: p, s, rente };
    });
    return { dx, dy, situacao };
  });
  const tudo = placas.flatMap((p, i) => p.situacao.map(x => ({ ...x, placa: i })));
  const tem = s => tudo.some(x => x.s === s);
  const geral = tem("grande") || tem("alta") ? "nao" : tem("girar") || tem("fora") || tem("zona") ? "ajustar" : "cabe";
  return { placas, tudo, geral, rente: tudo.some(x => x.rente), movida: placas.some(p => p.dx || p.dy) };
}

// Deslocamento total no arquivo: a grade de placas cresce com a mesa.
export function deslocamento(projeto, destino, placa, pos) {
  const col = placa % projeto.colunas, lin = Math.floor(placa / projeto.colunas);
  return [col * DIST * (destino.l - projeto.mesa.l) + pos.dx, -lin * DIST * (destino.p - projeto.mesa.p) + pos.dy];
}

export const origem = (projeto, placa) => [(placa % projeto.colunas) * DIST * projeto.mesa.l, -Math.floor(placa / projeto.colunas) * DIST * projeto.mesa.p];
