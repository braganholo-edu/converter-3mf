// Vista 3D da mesa com as peças. WebGL 2 puro, sem bibliotecas.
const VS_PECA = `#version 300 es
in vec3 p; uniform mat4 vp, m; out vec3 w;
void main(){ vec4 q = m*vec4(p,1.); w = q.xyz; gl_Position = vp*q; }`;
const FS_PECA = `#version 300 es
precision highp float; in vec3 w; uniform vec3 cor, olho; uniform float erro, alfa; out vec4 o;
void main(){
  vec3 n = normalize(cross(dFdx(w), dFdy(w))), v = normalize(olho - w);
  if (dot(n, v) < 0.) n = -n;
  vec3 c = mix(pow(cor, vec3(2.2)), vec3(.75,.05,.03), erro*.6);
  c = max(c, vec3(.018));
  float chave = max(dot(n, normalize(vec3(-.45,-.6,.9))), 0.);
  float lado = max(dot(n, normalize(vec3(.9,.1,.25))), 0.);
  vec3 luz = vec3(.17,.19,.23) + (n.z*.5+.5)*vec3(.16,.17,.19) + chave*vec3(.98,.93,.86) + lado*vec3(.20,.17,.15);
  vec3 h = normalize(v + normalize(vec3(-.45,-.6,.9)));
  vec3 s = c*luz + pow(max(dot(n,h),0.),38.)*.10 + pow(1.-max(dot(n,v),0.),3.)*vec3(.10,.11,.13);
  o = vec4(pow(s/(s*.22+.9), vec3(1./2.2)), 1.) * alfa;
}`;
const VS_LISA = `#version 300 es
in vec3 p; uniform mat4 vp; void main(){ gl_Position = vp*vec4(p,1.); }`;
const FS_LISA = `#version 300 es
precision mediump float; uniform vec4 cor; out vec4 o; void main(){ o = vec4(cor.rgb*cor.a, cor.a); }`;

const mult = (a, b) => { const r = new Float32Array(16); for (let c = 0; c < 4; c++) for (let l = 0; l < 4; l++) for (let k = 0; k < 4; k++) r[c * 4 + l] += a[k * 4 + l] * b[c * 4 + k]; return r; };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const uni = a => { const n = Math.hypot(...a) || 1; return a.map(x => x / n); };
const cruz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const esc = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

// Vaso torcido que ocupa a mesa enquanto não há projeto.
function vaso() {
  const pos = [], idx = [], N = 120, K = 84;
  const raio = (k, a) => { const u = k / K, g = a * 9 + u * 2.6; return (34 + 15 * Math.sin(u * 4.1 + .35)) * (1 + .085 * Math.abs(Math.sin(g))); };
  for (const dentro of [0, 1]) for (let k = 0; k <= K; k++) for (let i = 0; i < N; i++) {
    const a = i / N * 2 * Math.PI, r = raio(k, a) - dentro * 2.5;
    pos.push(Math.cos(a) * r, Math.sin(a) * r, k / K * 128);
  }
  const V = (d, k, i) => d * (K + 1) * N + k * N + i % N;
  for (const d of [0, 1]) for (let k = 0; k < K; k++) for (let i = 0; i < N; i++) idx.push(V(d, k, i), V(d, k, i + 1), V(d, k + 1, i), V(d, k, i + 1), V(d, k + 1, i + 1), V(d, k + 1, i));
  for (let i = 0; i < N; i++) idx.push(V(0, K, i), V(0, K, i + 1), V(1, K, i), V(0, K, i + 1), V(1, K, i + 1), V(1, K, i));
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx) };
}

export class Cena {
  constructor(tela) {
    const gl = this.gl = tela.getContext("webgl2", { antialias: true, alpha: true, premultipliedAlpha: true });
    if (!gl) throw new Error("sem WebGL 2");
    this.tela = tela; this.cam = { az: -.62, el: .5, d: 900, x: 0, y: 0, z: 0, s: 0 }; this.alvo = { ...this.cam };
    this.itens = []; this.calma = matchMedia("(prefers-reduced-motion: reduce)").matches;
    tela.addEventListener("webglcontextlost", e => { e.preventDefault(); this.morta = true; });
    tela.addEventListener("webglcontextrestored", () => { this.morta = false; this.#preparar(); this.carregar(this.malhas); this.mostrar(this.ultimo); });
    this.#preparar(); this.#gestos();
    new ResizeObserver(() => { this.#enquadrar(); this.pedir(); }).observe(tela);
  }

  #preparar() {
    const gl = this.gl;
    const prog = (v, f) => {
      const p = gl.createProgram();
      for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); gl.attachShader(p, x); }
      gl.bindAttribLocation(p, 0, "p"); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
      return { p, u };
    };
    this.peca = prog(VS_PECA, FS_PECA); this.lisa = prog(VS_LISA, FS_LISA);
    this.buf = new Map(); this.planos = [];
    this.enfeite = this.#enviar(vaso());
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  #enviar({ pos, idx }) {
    const gl = this.gl, vao = gl.createVertexArray(), a = gl.createBuffer(), b = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, a); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    if (idx) { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW); }
    gl.bindVertexArray(null);
    return { vao, n: idx ? idx.length : pos.length / 3, a, b };
  }
  #soltar(m) { const gl = this.gl; gl.deleteVertexArray(m.vao); gl.deleteBuffer(m.a); gl.deleteBuffer(m.b); }

  carregar(malhas) {
    for (const m of this.buf.values()) this.#soltar(m);
    this.buf.clear(); this.malhas = malhas;
    for (const [k, m] of malhas ?? []) this.buf.set(k, this.#enviar(m));
  }

  // { mesa, itens: [{ malha, t, dx, dy, cor, ruim, contorno }], vazio, marcas: [{ pos, x, y, caixa }] }
  mostrar(d) {
    if (!d?.mesa || this.morta) { this.ultimo = d; return; }
    const antes = this.ultimo; this.ultimo = d;
    const gl = this.gl, m = d.mesa;
    for (const p of this.planos) this.#soltar(p.g); this.planos = [];
    const plano = (modo, pts, cor, fundo = false) => pts.length && this.planos.push({ modo, cor, fundo, g: this.#enviar({ pos: new Float32Array(pts) }) });
    const leque = (c, z) => { const r = []; for (let i = 2; i < c.length; i++) r.push(...c[0], z, ...c[i - 1], z, ...c[i], z); return r; };
    let borda = m.pts;
    if (m.retangular) {
      const f = 6, r = 9, [x0, y0, x1, y1] = [m.x0 - f, m.y0 - f, m.x1 + f, m.y1 + f]; borda = [];
      for (const [cx, cy, a0] of [[x1 - r, y1 - r, 0], [x0 + r, y1 - r, 1], [x0 + r, y0 + r, 2], [x1 - r, y0 + r, 3]]) for (let i = 0; i <= 6; i++) { const a = (a0 + i / 6) * Math.PI / 2; borda.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
    }
    const lados = []; borda.forEach((a, i) => { const b = borda[(i + 1) % borda.length]; lados.push(...a, -.1, ...b, -.1, ...a, -6, ...b, -.1, ...b, -6, ...a, -6); });
    const sombra = borda.map(([x, y]) => [(x - (m.x0 + m.x1) / 2) * 1.07 + (m.x0 + m.x1) / 2, (y - (m.y0 + m.y1) / 2) * 1.07 + (m.y0 + m.y1) / 2]);
    plano(gl.TRIANGLES, leque(sombra, -16), [0, 0, 0, .28], true);
    plano(gl.TRIANGLES, lados, [.115, .125, .145, 1]);
    plano(gl.TRIANGLES, leque(borda, -.1), [.225, .245, .28, 1]);
    const fina = [], forte = [], aro = [];
    if (m.retangular) {
      for (let x = Math.ceil(m.x0 / 10) * 10; x <= m.x1; x += 10) (x % 50 ? fina : forte).push(x, m.y0, .05, x, m.y1, .05);
      for (let y = Math.ceil(m.y0 / 10) * 10; y <= m.y1; y += 10) (y % 50 ? fina : forte).push(m.x0, y, .05, m.x1, y, .05);
    }
    m.pts.forEach((a, i) => { const b = m.pts[(i + 1) % m.pts.length]; aro.push(...a, .06, ...b, .06); });
    plano(gl.LINES, fina, [1, 1, 1, .05]); plano(gl.LINES, forte, [1, 1, 1, .15]); plano(gl.LINES, aro, [1, 1, 1, .42]);
    if (m.zona) plano(gl.TRIANGLES, leque(m.zona, .08), [1, .3, .22, .5]);
    const caixa = [], k = [[m.x0, m.y0], [m.x1, m.y0], [m.x1, m.y1], [m.x0, m.y1]];
    k.forEach((a, i) => { const b = k[(i + 1) % 4]; caixa.push(...a, 0, ...a, m.a, ...a, m.a, ...b, m.a); });
    if (!d.vazio) plano(gl.LINES, caixa, d.itens.some(i => i.alta) ? [1, .4, .3, .7] : [1, 1, 1, .13]);
    for (const it of d.itens) if (it.contorno.length > 2) {
      const c = it.contorno.map(([x, y]) => [x + it.dx, y + it.dy]), mx = c.reduce((s, p) => s + p[0], 0) / c.length, my = c.reduce((s, p) => s + p[1], 0) / c.length;
      const maior = e => c.map(([x, y]) => { const h = Math.hypot(x - mx, y - my) || 1; return [x + (x - mx) / h * e, y + (y - my) / h * e]; });
      if (it.ruim) plano(gl.TRIANGLES, leque(maior(5), .12), [1, .28, .2, .55]);
      else { plano(gl.TRIANGLES, leque(maior(7), .10), [0, 0, 0, .13]); plano(gl.TRIANGLES, leque(maior(3), .12), [0, 0, 0, .2]); }
    }
    this.itens = d.itens;
    for (const x of this.marcas ?? []) this.#soltar(x.g);
    this.marcas = (d.marcas ?? []).map(x => ({ ...x, g: this.#enviar({ pos: x.pos }) }));
    const via = Boolean(antes?.marcas?.length), ve = this.marcas.length > 0;
    if (via !== ve) this.alvo.el = ve ? .3 : .62;
    this.alto = d.vazio ? 110 : Math.max(20, ...d.itens.map(i => i.topo));
    if (antes?.mesa && Boolean(antes.vazio) !== Boolean(d.vazio)) Object.assign(this.alvo, { az: -.62, el: d.vazio ? .42 : .62 });
    this.#enquadrar();
    if (!antes?.mesa || this.calma) Object.assign(this.cam, this.alvo, this.calma ? {} : { az: this.alvo.az - .7, d: this.alvo.d * 1.25 });
    this.pedir();
  }

  #enquadrar() {
    const d = this.ultimo; if (!d?.mesa) return;
    const m = d.mesa, w = this.tela.clientWidth || 1, h = this.tela.clientHeight || 1, asp = w / h;
    if (this.marcas?.length) { // chega perto das peças marcadas
      const c = [Infinity, Infinity, -Infinity, -Infinity, 0];
      for (const { x, y, caixa: k } of this.marcas) { c[0] = Math.min(c[0], x); c[1] = Math.min(c[1], y); c[2] = Math.max(c[2], x + k[3] - k[0]); c[3] = Math.max(c[3], y + k[4] - k[1]); c[4] = Math.max(c[4], k[5]); }
      const raio = Math.max(Math.hypot(c[2] - c[0], c[3] - c[1], c[4]) / 2, 12);
      return void Object.assign(this.alvo, { x: (c[0] + c[2]) / 2, y: (c[1] + c[3]) / 2, z: c[4] / 2, d: raio / Math.tan(.26) / Math.min(asp, .62) * 1.05, s: .14 });
    }
    const raio = Math.hypot(m.l, m.p) / 2, baixa = d.vazio ? .6 : .72;
    const porLargura = raio / (Math.tan(.26) * asp) , porAltura = (raio * Math.sin(Math.max(this.alvo.el, .5)) + Math.min(this.alto, 260) * .5) / Math.tan(.26) / baixa;
    Object.assign(this.alvo, { x: (m.x0 + m.x1) / 2, y: (m.y0 + m.y1) / 2, z: Math.min(this.alto, 260) * .32, d: Math.max(porLargura, porAltura) * 1.04 + raio * .25, s: d.vazio ? (asp > 1.1 ? -.2 : -.34) : .1 });
  }

  #gestos() {
    let de = null; const t = this.tela;
    t.addEventListener("pointerdown", e => { if (e.button) return; de = [e.clientX, e.clientY]; t.setPointerCapture(e.pointerId); });
    t.addEventListener("pointermove", e => {
      if (!de) return;
      this.alvo.az -= (e.clientX - de[0]) * .008; this.alvo.el = Math.min(1.5, Math.max(.06, this.alvo.el + (e.clientY - de[1]) * .006));
      de = [e.clientX, e.clientY]; this.pedir();
    });
    for (const f of ["pointerup", "pointercancel"]) t.addEventListener(f, () => de = null);
    t.addEventListener("keydown", e => {
      const p = { ArrowLeft: [.15, 0], ArrowRight: [-.15, 0], ArrowUp: [0, .1], ArrowDown: [0, -.1] }[e.key];
      if (!p) return;
      e.preventDefault(); this.alvo.az += p[0]; this.alvo.el = Math.min(1.5, Math.max(.06, this.alvo.el + p[1])); this.pedir();
    });
  }

  pedir() { this.quadro ??= requestAnimationFrame(() => { this.quadro = null; this.#desenhar(); }); }

  #desenhar() {
    const { gl, tela, cam, alvo } = this; if (this.morta || !this.ultimo?.mesa) return;
    let anda = false;
    for (const k in alvo) { const f = alvo[k] - cam[k]; if (Math.abs(f) > (k === "az" || k === "el" || k === "s" ? .0006 : .15)) { cam[k] += f * (this.calma ? 1 : .13); anda = true; } else cam[k] = alvo[k]; }
    const dpr = Math.min(devicePixelRatio || 1, 2), w = Math.round(tela.clientWidth * dpr), h = Math.round(tela.clientHeight * dpr);
    if (!w || !h) return;
    if (tela.width !== w || tela.height !== h) { tela.width = w; tela.height = h; }
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const olho = [cam.x + Math.sin(cam.az) * Math.cos(cam.el) * cam.d, cam.y - Math.cos(cam.az) * Math.cos(cam.el) * cam.d, cam.z + Math.sin(cam.el) * cam.d];
    const f = uni(sub([cam.x, cam.y, cam.z], olho)), r = uni(cruz(f, [0, 0, 1])), u = cruz(r, f);
    const v = new Float32Array([r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -esc(r, olho), -esc(u, olho), esc(f, olho), 1]);
    const c = 1 / Math.tan(.26), n = cam.d * .08, l = cam.d * 4;
    const vp = mult(new Float32Array([c * h / w, 0, 0, 0, 0, c, 0, 0, 0, -cam.s, (l + n) / (n - l), -1, 0, 0, 2 * l * n / (n - l), 0]), v);

    gl.useProgram(this.lisa.p); gl.uniformMatrix4fv(this.lisa.u.vp, false, vp);
    for (const p of this.planos) {
      gl.depthMask(p.cor[3] === 1); gl.uniform4fv(this.lisa.u.cor, p.cor);
      gl.bindVertexArray(p.g.vao); gl.drawArrays(p.modo, 0, p.g.n);
    }
    gl.depthMask(true);
    gl.useProgram(this.peca.p); gl.uniformMatrix4fv(this.peca.u.vp, false, vp); gl.uniform3fv(this.peca.u.olho, olho);
    gl.uniform1f(this.peca.u.alfa, 1);
    const peca = (g, m, cor, erro) => { gl.uniformMatrix4fv(this.peca.u.m, false, m); gl.uniform3fv(this.peca.u.cor, cor); gl.uniform1f(this.peca.u.erro, erro); gl.bindVertexArray(g.vao); gl.drawElements(gl.TRIANGLES, g.n, gl.UNSIGNED_INT, 0); };
    if (this.ultimo.vazio) peca(this.enfeite, new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, alvo.x, alvo.y, 0, 1]), [1, .42, .16], 0);
    const todas = clara => { for (const it of this.itens) {
      const g = this.buf.get(it.malha), t = it.t; if (!g) continue;
      peca(g, new Float32Array([t[0], t[1], t[2], 0, t[3], t[4], t[5], 0, t[6], t[7], t[8], 0, t[9] + it.dx, t[10] + it.dy, t[11], 1]), clara ?? rgb(it.cor), it.ruim ? 1 : 0);
    } };
    if (!this.marcas?.length) todas();
    else {
      // Só a casca da frente, translúcida. Depois as partes marcadas, vistas através dela.
      gl.colorMask(false, false, false, false); todas();
      gl.colorMask(true, true, true, true); gl.depthFunc(gl.LEQUAL); gl.uniform1f(this.peca.u.alfa, .3); todas([.78, .82, .88]);
      gl.depthFunc(gl.LESS); gl.clear(gl.DEPTH_BUFFER_BIT); gl.uniform1f(this.peca.u.alfa, .95);
      gl.uniform3fv(this.peca.u.cor, [1, .72, .1]); gl.uniform1f(this.peca.u.erro, 0);
      for (const { g, x, y } of this.marcas) { gl.uniformMatrix4fv(this.peca.u.m, false, new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, 0, 1])); gl.bindVertexArray(g.vao); gl.drawArrays(gl.TRIANGLES, 0, g.n); }
    }
    gl.bindVertexArray(null);
    if (anda) this.pedir();
  }
}
