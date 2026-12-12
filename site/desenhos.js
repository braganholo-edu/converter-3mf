// Desenhos simples de antes e depois. São ilustrativos: mostram a ideia, não a peça do projeto.
const SVG = "http://www.w3.org/2000/svg";
const n = (nome, at) => { const e = document.createElementNS(SVG, nome); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); return e; };
const forma = (d, c, mais = {}) => n("path", { d, class: c, ...mais });
const chao = () => forma("M8 81H142", "d-mesa");
const bolha = (x, y, rx, ry, c = "d-peca") => n("ellipse", { cx: x, cy: y, rx, ry, class: c });
const pilha = (xs, y0, passo, rx, ry, quantas) => Array.from({ length: quantas }, (_, i) => xs.map(x => bolha(x, y0 - i * passo, rx, ry))).flat();
const bico = (x, y, largo) => forma(`M${x - 20} 3H${x + 20}V10L${x + largo} ${y}H${x - largo}L${x - 20} 10Z`, "d-bico");
const postes = (x0, x1, passo, y0, y1, larg = 2.4) => { let d = ""; for (let x = x0; x <= x1 + 0.1; x += passo) d += `M${x} ${y0}V${y1}`; return forma(d, "d-suporte-linha", { "stroke-width": larg }); };
const ondas = (x0, x1, passo, y, queda) => { let d = ""; for (let x = x1; x > x0 + 0.1; x -= passo) d += `Q${x - passo / 2} ${y + queda * 2} ${x - passo} ${y}`; return d; };

const DESENHOS = {
  suporte: {
    antes: ["A parte no ar cai", () => [chao(), forma("M24 16H130V31C124 47 116 36 108 45S92 38 84 43S68 35 54 34V80H24Z", "d-peca"), forma("M122 41q3 11-2 17M104 46q-3 10 2 19M86 44q4 9 0 15M70 40q-2 8 1 12", "d-fio")]],
    depois: ["A parte sai no lugar", () => [chao(), forma("M24 16H130V33H54V80H24Z", "d-peca"), postes(64, 128, 8, 38, 80), forma("M60 37H130", "d-suporte-linha", { "stroke-width": 3.4 })]],
  },
  interface: {
    antes: ["Fundo com ondas", () => [chao(), forma(`M18 12H132V40${ondas(18, 132, 28.5, 40, 5)}Z`, "d-peca"), postes(18, 132, 28.5, 43, 80, 4)]],
    depois: ["Fundo mais reto", () => [chao(), forma(`M18 12H132V40${ondas(18, 132, 9.5, 40, 0.7)}Z`, "d-peca"), postes(18, 132, 28.5, 48, 80, 4), forma("M18 45.5H132", "d-suporte-linha", { "stroke-width": 4.5, "stroke-dasharray": "7 2.5" })]],
  },
  folga: {
    antes: ["Colado, pode marcar", () => [chao(), forma("M18 12H132V40H18Z", "d-peca"), postes(26, 124, 14, 42, 80, 4), forma("M20 40.5l6-4 6 5 7-5 7 5 8-5 7 5 8-5 7 5 8-5 7 5 8-5 7 5 8-5 7 5 8-5 7 4", "d-ruim")]],
    depois: ["Solta com a folga", () => [chao(), forma("M18 12H132V38H18Z", "d-peca"), postes(26, 124, 14, 50, 80, 4), forma("M20 49H130", "d-suporte-linha", { "stroke-width": 4 })]],
  },
  aba: {
    antes: ["Pode soltar da mesa", () => [chao(), forma("M66 10H84V80H66Z", "d-peca", { transform: "rotate(9 84 80)" }), forma("M104 24q9 5 11 15m1-8-1 8-7-4", "d-fio")]],
    depois: ["Base mais larga segura", () => [chao(), forma("M66 10H84V80H66Z", "d-peca"), forma("M38 77.5H65M85 77.5H112", "d-suporte-linha", { "stroke-width": 5 })]],
  },
  bicoMaior: {
    antes: ["Linhas finas e soltas", () => [chao(), bico(75, 27, 13), ...pilha([62, 75, 88], 75, 10.5, 4.6, 4.4, 4)]],
    depois: ["Linhas cheias e unidas", () => [chao(), bico(75, 27, 13), ...pilha([53, 75, 97], 75, 10.5, 11.6, 5.6, 4)]],
  },
  bicoMenor: {
    antes: ["Linhas forçadas", () => [chao(), bico(75, 27, 6), forma("M44 80C33 76 36 70 46 69C34 67 37 59 47 58C36 55 40 47 49 47C40 42 46 37 54 38H98C106 37 108 43 101 47C112 48 113 56 103 58C115 60 114 67 104 69C116 71 115 78 106 80Z", "d-peca")]],
    depois: ["Linhas na medida", () => [chao(), bico(75, 27, 6), ...pilha([48, 61.5, 75, 88.5, 102], 75, 10.5, 7.1, 5.6, 4)]],
  },
  paredes: {
    antes: ["A ponta fica falhada", () => [forma("M14 18L138 45L14 72Z", "d-contorno"), forma("M18 25L76 37.5M18 65L76 52.5", "d-traco", { "stroke-width": 9 }), forma("M20 45H58", "d-traco", { "stroke-width": 9 })]],
    depois: ["A ponta sai completa", () => [forma("M14 18L138 45L14 72Z", "d-contorno"), forma("M15 20L134 45L15 70Z", "d-peca"), forma("M15 32L120 44.3M15 58L120 45.7", "d-divisa")]],
  },
  camadaAlta: {
    antes: ["Quase não encosta", () => [chao(), bico(75, 22, 9), ...pilha([75], 72, 17.5, 23, 8, 3)]],
    depois: ["Camadas bem unidas", () => [chao(), bico(75, 25, 9), ...pilha([75], 75.5, 9.2, 30, 5.6, 5)]],
  },
  camadaBaixa: {
    antes: ["Camada com falhas", () => [chao(), bico(75, 42, 9), ...[78, 73, 68, 63, 58, 53, 48].map((y, i) => forma(`M45 ${y}H${62 + i * 5 % 17}M${72 + i * 5 % 17} ${y}H105`, "d-traco", { "stroke-width": 3.6 }))]],
    depois: ["Camadas contínuas", () => [chao(), bico(75, 33, 9), ...pilha([75], 75.5, 9.2, 30, 5.6, 4)]],
  },
};

// [quadro antes, quadro depois], cada um com { legenda, desenho }, ou null.
export function antesEDepois(qual) {
  const d = DESENHOS[qual];
  return d ? ["antes", "depois"].map(k => {
    const s = n("svg", { viewBox: "0 0 150 88", "aria-hidden": "true" });
    s.append(...d[k][1]());
    return { legenda: d[k][0], desenho: s };
  }) : null;
}

// Desenho de cada jeito de imprimir: a mesma cúpula, com degraus de tamanhos diferentes.
const cupula = (camadas, c = "d-peca") => Array.from({ length: camadas }, (_, i) => {
  const a = 58 / camadas, y = 66 - (i + 1) * a, meio = 46 * Math.sqrt(1 - (i / camadas) ** 2);
  return n("rect", { x: 75 - meio, y: y + 0.4, width: meio * 2, height: a - 0.8, rx: Math.min(a / 2, 4), class: c });
});
const JEITOS = {
  autor: () => cupula(9),
  bonito: () => cupula(20),
  rapido: () => cupula(5),
  resistente: () => [forma("M29 66A46 58 0 0 1 121 66Z", "d-peca"), forma("M42 66A33 44 0 0 1 108 66Z", "d-miolo"),
    forma("M44 58q6-8 12 0t12 0 12 0 12 0 12 0M50 44q6-8 12 0t12 0 12 0 12 0M62 31q6-8 12 0t12 0", "d-onda")],
};
export function desenhoDoJeito(qual) {
  const s = n("svg", { viewBox: "16 2 118 70", "aria-hidden": "true" });
  s.append(...JEITOS[qual](), forma("M20 67.5H130", "d-mesa"));
  return s;
}
