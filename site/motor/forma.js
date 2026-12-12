// Mede a forma da peça: onde há curva, quanto há de superfície e volume, e relevos baixos.
const CLASSES = [0.25, 0.4, 0.6, 0.8, 0.985]; // |nz|: de parede reta até quase deitada
const MEIO = [0, 0.32, 0.5, 0.7, 0.9];
const N = CLASSES.length;
const DZ = 0.5; // mm de altura de cada faixa

// folhas: [{ w, idx, lado }] com vértices já na posição de impressão.
export function medirForma(folhas, chao, altura, simplificada) {
  const faixas = Math.max(1, Math.ceil(altura / DZ - 1e-6)), dz = DZ, hist = new Float64Array(faixas * N);
  const topos = new Map(), degraus = new Map();
  let volume = 0, lateral = 0, deitada = 0, curva = 0;
  for (const { w, idx, lado } of folhas) for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3, za = w[a + 2] - chao, zb = w[b + 2] - chao, zc = w[c + 2] - chao;
    const ux = w[b] - w[a], uy = w[b + 1] - w[a + 1], uz = zb - za, vx = w[c] - w[a], vy = w[c + 1] - w[a + 1], vz = zc - za;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, tam = Math.hypot(nx, ny, nz);
    if (!tam) continue;
    const area = tam / 2, k = Math.abs(nz) / tam;
    volume += lado * nz / 2 * (za + zb + zc) / 3; // prismas até o chão
    lateral += area * Math.sqrt(1 - k * k); deitada += area * k;
    if (k > CLASSES[N - 1]) {
      if (!simplificada && nz * lado > 0 && k > 0.9999) { const z = Math.round(za * 50); topos.set(z, (topos.get(z) ?? 0) + area); }
      continue;
    }
    let classe = 0; while (k > CLASSES[classe]) classe++;
    if (classe) curva += area;
    else if (!simplificada && k < 0.05) { // parede baixa, que pode ser a lateral de uma letra
      const z0 = Math.min(za, zb, zc), d = Math.max(za, zb, zc) - z0;
      if (d >= 0.2 && d <= 1.2) { const q = Math.round(z0 * 50) + "|" + Math.round((z0 + d) * 50); degraus.set(q, (degraus.get(q) ?? 0) + area / d); }
    }
    const f0 = Math.max(0, Math.min(faixas - 1, Math.floor(Math.min(za, zb, zc) / dz))), f1 = Math.max(f0, Math.min(faixas - 1, Math.floor(Math.max(za, zb, zc) / dz - 1e-9)));
    for (let f = f0; f <= f1; f++) hist[f * N + classe] += area / (f1 - f0 + 1);
  }
  let total = 0; for (const x of hist) total += x;
  // Relevo: parede baixa que liga dois topos planos, com contorno comprido, como em letras e logotipos.
  let relevo = null;
  for (const [q, contorno] of degraus) {
    const [z0, z1] = q.split("|").map(Number), d = (z1 - z0) / 50;
    if (contorno >= 30 && (topos.get(z0) ?? 0) >= 3 && (topos.get(z1) ?? 0) >= 3 && (relevo === null || d < relevo)) relevo = +d.toFixed(2);
  }
  return { altura, faixas, dz, hist, volume: Math.abs(volume), lateral, deitada, curva: total ? curva / total : 0, relevo };
}

// Altura de camada ao longo da altura, a mesma para todas as peças da placa. Se cada peça tivesse
// a sua, as camadas cairiam em alturas diferentes e o bico passaria o tempo indo de uma para outra.
// Só afina onde boa parte da superfície de alguma peça é inclinada.
export function camadasPorAltura(formas, { camada, fina }) {
  const n = Math.max(...formas.map(m => m.faixas)), alvo = new Array(n).fill(camada), degrau = camada * 0.25;
  for (const { faixas, hist } of formas) for (let f = 0; f < faixas; f++) {
    let soma = 0, junto = 0; for (let c = 0; c < N; c++) soma += hist[f * N + c];
    if (soma > 0) for (let c = N - 1; c > 0; c--) { junto += hist[f * N + c]; if (junto >= soma * 0.2) { alvo[f] = Math.min(alvo[f], Math.max(fina, degrau / MEIO[c])); break; } }
  }
  // Alarga os trechos finos e suaviza a passagem, para não deixar marca onde a camada muda.
  const r = 2, perto = (l, f) => l.slice(Math.max(0, f - r), f + r + 1), menor = alvo.map((_, f) => Math.min(...perto(alvo, f)));
  return menor.map((_, f) => { const v = perto(menor, f); return v.reduce((s, x) => s + x, 0) / v.length; });
}

// O que essas camadas significam para uma peça: pontos para o Orca e quantas camadas a mais ela terá.
export function aplicarCamadas(m, alturas, { camada, primeira }) {
  let camadas = 0;
  const pontos = [0, primeira, primeira, primeira];
  for (let f = 0; f < m.faixas; f++) {
    camadas += Math.min(DZ, m.altura - f * DZ) / alturas[f];
    const z = (f + 0.5) * DZ; if (z > primeira + 0.05 && z < m.altura - 0.05) pontos.push(z, alturas[f]);
  }
  pontos.push(m.altura, alturas[m.faixas - 1]);
  return { pontos, razao: camadas * camada / m.altura, afina: alturas.slice(0, m.faixas).some(h => h < camada * 0.97) };
}

// Plástico da peça em mm³. Aproxima a casca pela superfície e preenche o resto.
export function plastico(m, { parede, casca, densidade }) {
  const x = Math.min((m.lateral * parede + m.deitada * casca) / (m.volume || 1), 3), cheia = 1 - (1 - x / 3) ** 3;
  return m.volume * (cheia + (1 - cheia) * densidade);
}
