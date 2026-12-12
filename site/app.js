import { mesa, posicionar } from "./motor/posicao.js";
import { interessa } from "./motor/perfis.js";
import { Cena } from "./cena.js";
import { antesEDepois, desenhoDoJeito } from "./desenhos.js";

const $ = id => document.getElementById(id);
const SVG = "http://www.w3.org/2000/svg";
const E = {
  impressoras: [], marcadas: new Set(guardado("marcadas") ?? []),
  arquivo: null, resumo: null, geo: null, placa: 0, resultados: new Map(), zip: null, gerando: null, erro: null, malhas: null,
  foco: guardado("foco"), sugestoes: null, aceitas: new Set(), mostrando: null, objetivo: null,
};
let urls = [], imagens = [], motor = null, cena = null;
try { cena = new Cena($("cena")); } catch (e) { console.warn("Sem vista 3D:", e.message); $("cena").hidden = true; }

/* ---------- utilidades ---------- */
function guardado(k) { try { return JSON.parse(localStorage.getItem("c3mf." + k)); } catch { return null; } }
function guardar(k, v) { try { v === null ? localStorage.removeItem("c3mf." + k) : localStorage.setItem("c3mf." + k, JSON.stringify(v)); return true; } catch { return false; } }
function el(nome, props = {}, ...filhos) {
  const n = document.createElement(nome);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k in n && k !== "list") n[k] = v; else n.setAttribute(k, v);
  }
  n.append(...filhos.flat().filter(x => x != null && x !== false));
  return n;
}
function svg(nome, at, ...filhos) {
  const n = document.createElementNS(SVG, nome);
  for (const [k, v] of Object.entries(at)) n.setAttribute(k, v);
  n.append(...filhos);
  return n;
}
const icone = d => svg("svg", { viewBox: "0 0 20 20", width: 19, height: 19, "aria-hidden": "true" },
  svg("path", { d, fill: "none", stroke: "currentColor", "stroke-width": 2.2, "stroke-linecap": "round", "stroke-linejoin": "round" }));
const VISTO = "m4.500 10.500 3.700 3.700 7.300-8", ALERTA = "M10 6v5M10 14.200v.1M10 2 18.500 17h-17z", BAIXAR = "M10 3v9.500M5.800 8.800 10 13l4.200-4.200M4 17h12";
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const br = v => String(v).replace(/(\d)\.(\d)/g, "$1,$2");
const corDe = c => /^#?[0-9a-f]{6}([0-9a-f]{2})?$/i.test(c) ? "#" + c.replace("#", "").slice(0, 6) : "#8a929b";
const nomeBase = n => n.replace(/\.3mf$/i, "");

/* ---------- motor ---------- */
function ligarMotor() {
  motor?.w.terminate();
  const w = new Worker(new URL("./motor/trabalhador.js", import.meta.url), { type: "module" });
  const espera = new Map();
  let n = 0;
  w.onmessage = ({ data }) => {
    const p = espera.get(data.id);
    if (!p) return;
    if ("aviso" in data) return p.avisar?.(data.aviso);
    espera.delete(data.id);
    data.erro ? p.nao(new Error(data.erro)) : p.sim(data.fim);
  };
  w.onerror = () => {
    for (const p of espera.values()) p.nao(new Error("O conversor parou de responder. Recarregue a página e tente de novo."));
    espera.clear();
  };
  motor = { w, pedir: (acao, dados, avisar) => new Promise((sim, nao) => { espera.set(++n, { sim, nao, avisar }); w.postMessage({ id: n, acao, ...dados }); }) };
  return motor;
}

/* ---------- impressoras ---------- */
const valida = r => r && !r.error && typeof r.name === "string" && r.fields && Array.isArray(r.overrides);
const PADRAO = { printable_area: ["0x0", "200x0", "200x200", "0x200"], printable_height: "100", nozzle_diameter: ["0.4"], bed_exclude_area: ["0x0"] };
function detalhes(r) {
  const c = { ...PADRAO, ...r.fields }, m = mesa(c);
  return { mesa: m, modelo: c.printer_model || "", bico: [c.nozzle_diameter].flat().map(br).join(" / "), aberta: c.printer_structure === "i3" };
}
async function buscarImpressoras() {
  const local = guardado("impressoras");
  if (local) return local;
  try { const r = await fetch("api/catalogo", { cache: "no-store" }); if (r.ok) return (await r.json()).profiles; } catch {}
  return null;
}
async function carregarImpressoras() { aplicarImpressoras(await buscarImpressoras()); }
function aplicarImpressoras(lista) {
  E.impressoras = (lista ?? []).filter(valida).map(r => ({ ...r, ...detalhes(r) })).filter(r => r.mesa);
  const nomes = new Set(E.impressoras.map(r => r.name));
  if (nomes.size) E.marcadas = new Set([...E.marcadas].filter(n => nomes.has(n)));
  desenharTudo();
  buscarSugestoes();
}
async function salvarImpressoras(profiles) {
  try {
    const r = await fetch("api/catalogo", { method: "PUT", headers: { "Content-Type": "application/json", "X-Conversor": "1" }, body: JSON.stringify({ version: 3, profiles }) });
    if (!r.ok) throw 0;
    guardar("impressoras", null);
    return "Impressoras salvas. Elas aparecem em todos os aparelhos da casa.";
  } catch {
    if (!guardar("impressoras", profiles)) throw new Error("Não consegui salvar. O armazenamento do navegador está cheio ou bloqueado.");
    return "O servidor não aceitou salvar. As impressoras ficaram guardadas só neste navegador.";
  }
}

/* ---------- projeto ---------- */
function limparResultados() {
  urls.forEach(URL.revokeObjectURL); urls = [];
  E.resultados.clear(); E.zip = null;
}
async function abrir(arquivo) {
  if (!arquivo || E.gerando) return;
  limparResultados();
  imagens.forEach(u => u && URL.revokeObjectURL(u)); imagens = [];
  Object.assign(E, { arquivo, resumo: null, geo: null, placa: 0, erro: null, leitura: null, malhas: null, sugestoes: null, mostrando: null, objetivo: null });
  E.aceitas.clear();
  cena?.carregar(null);
  if (!/\.3mf$/i.test(arquivo.name)) {
    Object.assign(E, { arquivo: null, erro: `“${arquivo.name}” não é um arquivo .3mf.` });
    return desenharTudo();
  }
  desenharTudo();
  const vez = ligarMotor();
  try {
    const geo = await vez.pedir("abrir", { arquivo, detalhe: innerWidth < 900 ? 80 : 128 }, a => {
      if (vez !== motor) return;
      if (a.malhas) { E.malhas = a.malhas; return; }
      if (a.resumo) {
        E.resumo = a.resumo;
        imagens = a.resumo.miniaturas.map(b => b && URL.createObjectURL(b));
        if (a.resumo.capa) imagens.push(E.capa = URL.createObjectURL(a.resumo.capa)); else E.capa = null;
        desenharTudo();
      } else { E.leitura = a; desenharProjeto(); }
    });
    if (vez !== motor) return;
    E.geo = geo;
    cena?.carregar(E.malhas); E.malhas = null;
    E.placa = Math.max(0, geo.placas.findIndex(p => p.pecas.length));
  } catch (e) {
    if (vez !== motor) return;
    Object.assign(E, { arquivo: null, resumo: null, geo: null, erro: e.message });
  }
  desenharTudo();
  buscarSugestoes();
}
const paraMotor = l => l.map(({ name, parent, fields, overrides }) => ({ name, parent, fields, overrides }));
async function buscarSugestoes() {
  if (!E.geo || !E.impressoras.length) return;
  const vez = motor, geo = E.geo, pedido = E.pedido = (E.pedido ?? 0) + 1;
  let s = null;
  try { s = new Map(await vez.pedir("sugerir", { impressoras: paraMotor(E.impressoras), aceitas: [...E.aceitas] })); } catch (e) { console.error(e); }
  if (vez !== motor || geo !== E.geo || pedido !== E.pedido) return;
  E.sugestoes = s;
  desenharSugestoes(); desenharBarra();
}
// Junta o que é igual em mais de uma impressora marcada.
function sugestoesVisiveis() {
  const juntas = new Map(), marcadas = E.impressoras.filter(r => E.marcadas.has(r.name)).map(r => r.name);
  for (const nome of marcadas) for (const s of E.sugestoes?.get(nome)?.sugestoes ?? []) {
    const k = s.id + JSON.stringify(s.linhas);
    if (!juntas.has(k)) juntas.set(k, { ...s, para: [] });
    juntas.get(k).para.push(nome);
  }
  return { lista: [...juntas.values()].sort((a, b) => (a.grau === "opcional") - (b.grau === "opcional")), marcadas };
}
// Cada jeito de imprimir, com as impressoras marcadas em que a mudança é a mesma.
function jeitosVisiveis() {
  const jeitos = new Map();
  for (const nome of E.impressoras.filter(r => E.marcadas.has(r.name)).map(r => r.name)) for (const j of E.sugestoes?.get(nome)?.jeitos ?? []) {
    if (!jeitos.has(j.id)) jeitos.set(j.id, []);
    const g = jeitos.get(j.id), igual = g.find(x => JSON.stringify(x.linhas) === JSON.stringify(j.linhas));
    igual ? igual.para.push(nome) : g.push({ ...j, para: [nome] });
  }
  return jeitos;
}
async function converter() {
  const escolhidas = E.impressoras.filter(r => E.marcadas.has(r.name));
  if (!E.geo || !escolhidas.length || E.gerando) return;
  limparResultados();
  E.gerando = escolhidas[0].name;
  desenharTudo();
  try {
    const zip = await motor.pedir("converter", {
      centralizar: $("centralizar").checked,
      impressoras: paraMotor(escolhidas), aceitas: [...E.aceitas], objetivo: E.objetivo,
    }, a => {
      if (a.gerando) E.gerando = a.gerando;
      else { if (a.blob) { a.url = URL.createObjectURL(a.blob); urls.push(a.url); } E.resultados.set(a.pronto, a); }
      desenharImpressoras(); desenharResultados(); desenharBarra();
    });
    if (zip) { const url = URL.createObjectURL(zip); urls.push(url); E.zip = { url, nome: nomeBase(E.arquivo.name) + " — impressoras.zip" }; }
    baixarTudo();
  } catch (e) { E.erro = e.message; }
  E.gerando = null;
  desenharTudo();
}
function baixarTudo() {
  const unico = [...E.resultados.values()].find(r => r.url);
  const alvo = E.zip ?? unico;
  if (!alvo) return;
  const a = el("a", { href: alvo.url, download: alvo.nome });
  document.body.append(a); a.click(); a.remove();
}

/* ---------- telas ---------- */
function desenharTudo() { desenharProjeto(); desenharPlacas(); desenharImpressoras(); desenharCena(); desenharSugestoes(); desenharResultados(); desenharBarra(); }

const emFoco = () => E.impressoras.find(r => r.name === E.foco) ?? E.impressoras.find(r => E.marcadas.has(r.name)) ?? E.impressoras[0];
const encaixe = r => E.geo && posicionar(E.geo, r.mesa, $("centralizar").checked);

function desenharCena() {
  const r = emFoco(), pos = r && encaixe(r);
  const imagem = imagens[E.placa] ?? E.capa ?? imagens.find(Boolean);
  // Enquanto mede as peças, ou sem WebGL, vale a foto que veio no projeto.
  const usarFoto = Boolean(E.arquivo && imagem && (!cena || !E.geo));
  $("foto").hidden = !usarFoto; if (usarFoto) $("foto").src = imagem;
  if (!cena) return;
  $("cena").classList.toggle("apagada", usarFoto || Boolean(E.arquivo && !E.geo));
  if (E.arquivo && !E.geo) return;
  const placa = pos?.placas[E.placa], itens = [];
  for (const { peca, s } of placa?.situacao ?? []) for (const f of peca.formas) itens.push({
    malha: f.malha, t: f.t, dx: placa.dx, dy: placa.dy, contorno: f.contorno, topo: f.limites[5],
    cor: corDe(E.resumo.filamentos[f.extrusor - 1]?.cor ?? ""), ruim: s !== "ok", alta: s === "alta",
  });
  // A sugestão em exibição pinta a parte afetada e deixa o resto translúcido.
  const s = E.mostrando && [...sugestoesVisiveis().lista, ...(jeitosVisiveis().get(E.objetivo) ?? [])].find(x => x.id === E.mostrando && x.mostra), marcas = [];
  if (!s) E.mostrando = null;
  else for (const [i, j] of s.mostra.quais) {
    const peca = i === E.placa && E.geo.placas[i].pecas[j];
    if (peca && placa) marcas.push({ pos: peca.medidas.marcas[s.mostra.parte], x: peca.limites[0] + placa.dx, y: peca.limites[1] + placa.dy, caixa: peca.limites });
  }
  $("legenda").hidden = !marcas.length;
  if (marcas.length) $("textoLegenda").textContent = s.mostra.legenda;
  cena.mostrar({ mesa: r?.mesa ?? mesa(PADRAO), itens, vazio: !E.geo, marcas });
}

function desenharProjeto() {
  $("erro").hidden = !E.erro; $("erro").textContent = E.erro ?? "";
  $("solte").hidden = Boolean(E.arquivo); $("ficha").hidden = !E.arquivo; $("topoPalco").hidden = !E.geo;
  $("trocar").disabled = Boolean(E.gerando);
  const lendo = E.arquivo && !E.geo;
  $("lendo").hidden = !lendo;
  if (lendo) $("lendoTexto").textContent = E.leitura?.total > 2 ? `Medindo as peças: ${E.leitura.feitos} de ${E.leitura.total}` : "Abrindo o projeto";
  if (!E.arquivo) return;
  const r = E.resumo, g = E.geo, nome = nomeBase(E.arquivo.name), titulo = g?.info.Title || nome;
  const pecas = g?.placas.reduce((s, p) => s + p.pecas.length, 0);
  const dados = r ? [
    ["Feito para", r.maquina || "Não informado"],
    r.bicos.length && ["Bico", [...new Set(r.bicos)].map(br).join(" / ") + " mm"],
    r.camada && ["Camada", `${br(r.camada)} mm`],
    r.paredes && ["Paredes", r.paredes],
    r.preenchimento && ["Preenchimento", br(r.preenchimento)],
    ["Suportes", r.suportes ? "Sim" : "Não"],
    g && ["Peças", String(pecas)],
  ].filter(Boolean) : [];
  $("ficha").replaceChildren(
    el("div", { className: "titulo" },
      el("h1", { title: titulo }, titulo),
      el("p", {}, [g?.info.Designer && `por ${g.info.Designer}`, titulo !== nome && E.arquivo.name, tamanho(E.arquivo.size)].filter(Boolean).join(" · "))),
    r ? el("ul", { className: "filamentos", "aria-label": "Filamentos" }, r.filamentos.map(f => {
      const c = el("span", { className: "cor" }); c.style.background = corDe(f.cor);
      return el("li", {}, c, f.tipo || "Sem tipo");
    })) : "",
    el("dl", {}, dados.map(([a, b]) => el("div", {}, el("dt", {}, a), el("dd", {}, b)))));
}
const tamanho = b => b < 1e5 ? `${Math.max(1, Math.round(b / 1e3))} KB` : `${(b / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;

function desenharPlacas() {
  const n = E.geo?.placas.length ?? 0;
  $("placas").replaceChildren(...(n < 2 ? [] : E.geo.placas.map((p, i) => el("button", {
    type: "button", ariaPressed: String(i === E.placa), title: p.nome || null, "aria-label": `Placa ${i + 1}`,
    onclick: () => { E.placa = i; desenharPlacas(); desenharCena(); $("placas").children[i].focus(); },
  }, imagens[i] ? el("img", { src: imagens[i], alt: "" }) : "", el("span", {}, i + 1)))));
}

function veredito(pos) {
  if (!pos) return null;
  const ruins = pos.tudo.filter(x => x.s !== "ok");
  if (!ruins.length) return pos.rente ? ["ajustar", "Cabe rente à borda"] : ["cabe", "Cabe"];
  const conta = s => ruins.filter(x => x.s === s).length;
  const grandes = conta("grande") + conta("alta");
  const tipos = grandes ? ["grande", "alta"] : [["girar", "fora", "zona"].find(conta)];
  const placas = [...new Set(ruins.filter(x => tipos.includes(x.s)).map(x => x.placa + 1))];
  const onde = E.geo.placas.length > 1 ? ` (${placas.length > 1 ? "placas" : "placa"} ${new Intl.ListFormat("pt-BR").format(placas.map(String))})` : "";
  const frase = grandes ? plural(grandes, "peça não cabe", "peças não cabem")
    : conta("girar") ? `${plural(conta("girar"), "peça precisa", "peças precisam")} girar 90°`
    : conta("fora") ? `${plural(conta("fora"), "peça fica", "peças ficam")} fora da mesa`
    : `${plural(conta("zona"), "peça encosta", "peças encostam")} na área proibida`;
  return [pos.geral, frase + onde];
}

// Desenho simples para modelos sem foto no Orca.
function silhueta(aberta) {
  const p = (d, c) => svg("path", { d, fill: c });
  return svg("svg", { viewBox: "0 0 100 100", class: "retrato", "aria-hidden": "true" }, ...(aberta
    ? [p("M10 80h80v9H10z", "#7d8794"), p("M22 12h7v68h-7zM71 12h7v68h-7z", "#a5aeb9"), p("M22 12h56v6H22zM18 42h64v6H18z", "#8c96a3"), p("M42 36h16v20l-6 6h-4l-6-6z", "#49525e"), p("M20 73h60v4H20z", "#343b45")]
    : [p("M14 8h72a4 4 0 0 1 4 4v78a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4z", "#98a2ae"), p("M19 24h62v60H19z", "#2b323b"), p("M24 34h52v3H24z", "#6f7a87"), p("M43 31h14v13l-5 5h-4l-5-5z", "#aab3be"), p("M26 70h48v4H26z", "#59636f"), p("M40 12h20v8H40z", "#20262d")]));
}

function desenharImpressoras() {
  const grade = $("impressoras"), foco = document.activeElement?.value;
  if (!E.impressoras.length) {
    return grade.replaceChildren(el("div", { className: "vazio" }, silhueta(false), el("h3", {}, "Nenhuma impressora ainda"),
      el("p", {}, "Traga as que você já configurou no OrcaSlicer."),
      el("button", { type: "button", className: "primario", onclick: abrirDialogo }, "Trazer do OrcaSlicer")));
  }
  const atual = emFoco()?.name;
  grade.replaceChildren(...E.impressoras.map(r => {
    const v = veredito(encaixe(r)), res = E.resultados.get(r.name);
    const caixa = el("input", { type: "checkbox", value: r.name, checked: E.marcadas.has(r.name), disabled: Boolean(E.gerando), onchange: e => {
      e.target.checked ? E.marcadas.add(r.name) : E.marcadas.delete(r.name);
      E.foco = r.name; guardar("foco", r.name); guardar("marcadas", [...E.marcadas]);
      desenharImpressoras(); desenharCena(); desenharSugestoes(); desenharBarra();
    } });
    return el("label", { className: "maq" + (r.name === atual && E.geo ? " atual" : "") }, caixa,
      el("span", { className: "visto" }, icone(VISTO)),
      el("span", { className: "vitrine" }, r.image ? el("img", { className: "retrato", src: r.image, alt: "", draggable: false }) : silhueta(r.aberta)),
      el("strong", {}, r.name),
      el("small", {}, el("span", {}, `${br(r.mesa.l)} × ${br(r.mesa.p)} × ${br(r.mesa.a)} mm`), " ", el("span", {}, `Bico ${r.bico}`)),
      E.gerando === r.name ? el("span", { className: "veredito" }, el("span", { className: "girando" }), "Convertendo")
        : res ? el("span", { className: "veredito " + (res.erro ? "nao" : "cabe") }, icone(res.erro ? ALERTA : VISTO), res.erro ? "Falhou" : "Pronta")
        : v && el("span", { className: "veredito " + v[0] }, icone(v[0] === "cabe" ? VISTO : ALERTA), v[1]));
  }));
  if (foco) [...grade.querySelectorAll("input")].find(i => i.value === foco)?.focus({ preventScroll: true });
}

function mostrarNaPeca(s) {
  E.mostrando = s && E.mostrando !== s.id ? s.id : null;
  if (E.mostrando && !s.mostra.quais.some(([i]) => i === E.placa)) { E.placa = s.mostra.quais[0][0]; desenharPlacas(); }
  desenharCena(); desenharSugestoes();
  // No celular a peça fica acima da lista.
  if (E.mostrando && innerWidth <= 900) $("cena").scrollIntoView({ block: "start", behavior: suave() });
}
const suave = () => matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth";

function botaoVer(s) {
  if (!cena || !s.mostra?.quais.length) return null;
  const vendo = E.mostrando === s.id, b = el("button", { type: "button", className: "ver", "aria-pressed": String(vendo), onclick: () => mostrarNaPeca(s) }, vendo ? "Parar de mostrar" : "Mostrar na peça");
  b.dataset.foco = "ver " + s.id;
  return b;
}

function cartao(s, marcadas, aberto) {
  const chave = s.id + s.para.join(), quadros = antesEDepois(s.desenho);
  const selo = [s.grau === "opcional" ? "Opcional" : "Recomendada", s.para.length < marcadas.length && `só para ${nomesDe(s.para)}`].filter(Boolean).join(", ");
  const d = el("details", { open: aberto(chave) }, el("summary", {}, "Ver os ajustes no Orca"),
    el("ul", { className: "mudancas" }, s.linhas.map(linhaDeMudanca)),
    s.proprias > 0 && el("p", {}, notaDoAutor(s.proprias)));
  d.dataset.id = chave;
  const caixa = el("input", { type: "checkbox", value: s.id, checked: E.aceitas.has(s.id), disabled: Boolean(E.gerando), onchange: e => {
    e.target.checked ? E.aceitas.add(s.id) : E.aceitas.delete(s.id);
    limparResultados(); desenharImpressoras(); desenharSugestoes(); desenharResultados(); desenharBarra();
    buscarSugestoes(); // o jeito de imprimir parte das sugestões aceitas
  } });
  caixa.dataset.foco = "marcar " + s.id;
  const ver = botaoVer(s);
  return el("li", {}, el("label", {}, caixa, el("span", {}, el("strong", {}, s.titulo), el("small", {}, selo))),
    el("p", { className: "ganho" }, s.ganho),
    quadros && el("div", { className: "quadros" }, quadros.map((q, i) => el("figure", {}, q.desenho, el("figcaption", {}, el("span", {}, i ? "Com a sugestão" : "Como veio"), el("b", {}, q.legenda))))),
    el("dl", {}, el("dt", {}, "Em troca"), el("dd", {}, s.custo), el("dt", {}, "Por que apareceu"), el("dd", {}, s.motivo)), ver, d);
}

const nomesDe = l => new Intl.ListFormat("pt-BR").format(l);
function seletorDeJeito(aberto) {
  const jeitos = jeitosVisiveis();
  if (!jeitos.size) return [];
  const util = id => jeitos.get(id)?.filter(j => j.linhas.length) ?? [];
  if (E.objetivo && !util(E.objetivo).length) E.objetivo = null;
  const opcao = (id, titulo, sub, desligado) => {
    const i = el("input", { type: "radio", name: "jeito", value: id ?? "", checked: E.objetivo === id, disabled: desligado || Boolean(E.gerando), onchange: () => {
      const pintado = Boolean(E.mostrando); E.objetivo = id; E.mostrando = null; limparResultados(); desenharImpressoras(); if (pintado) desenharCena(); desenharSugestoes(); desenharResultados(); desenharBarra();
    } });
    i.dataset.foco = "jeito " + id;
    return el("label", { className: "jeito" + (desligado ? " desligado" : "") }, i, desenhoDoJeito(id ?? "autor"), el("strong", {}, titulo), el("small", {}, sub));
  };
  const escolhido = E.objetivo ? jeitos.get(E.objetivo) : [];
  return [el("h3", {}, "Como você quer imprimir?"),
    el("div", { className: "jeitos", role: "radiogroup", "aria-label": "Como você quer imprimir?" }, opcao(null, "Como o autor fez", "Sem mudanças", false),
      [...jeitos].map(([id, g]) => { const u = util(id), tempos = [...new Set(u.map(j => j.tempo))]; return opcao(id, g[0].titulo, !u.length ? g[0].nada : tempos.length > 1 ? "O tempo varia por impressora" : tempos[0], !u.length); })),
    ...escolhido.map((j, i) => {
      const onde = escolhido.length > 1 && el("p", { className: "onde" }, nomesDe(j.para));
      if (!j.linhas.length) return el("div", { className: "resumo" }, onde, el("p", {}, `Nada muda. ${j.nada}`));
      const chave = "jeito" + j.id + j.para.join(), d = el("details", { open: aberto(chave) }, el("summary", {}, "Ver os ajustes no Orca"),
        el("ul", { className: "mudancas" }, j.linhas.map(linhaDeMudanca)), j.proprias > 0 && el("p", {}, notaDoAutor(j.proprias)));
      d.dataset.id = chave;
      return el("div", { className: "resumo" }, onde, el("p", { className: "ganho" }, j.resumo),
        el("ul", { className: "placar" }, Object.entries(j.efeito).map(([n, [v, s]]) => el("li", { className: s > 0 ? "bom" : s < 0 ? "custo" : "" }, el("span", {}, n), el("b", {}, v)))),
        el("h4", {}, "O que muda"), el("ul", { className: "pontos" }, j.ganhos.map(x => el("li", {}, x))),
        el("h4", {}, "Em troca"), el("ul", { className: "pontos" }, j.custos.map(x => el("li", {}, x))),
        el("p", { className: "explica" }, `${j.quando} O tempo e o peso são estimativas para esta peça. O valor exato aparece no Orca depois de fatiar.`), !i && botaoVer(j), d);
    })];
}
const linhaDeMudanca = ([n, a, b]) => el("li", {}, el("span", {}, n), el("span", {}, el("s", {}, a), el("span", { className: "some" }, " muda para "), el("b", {}, b)));
const notaDoAutor = n => `${plural(n, "peça tem", "peças têm")} ajuste próprio do autor, que continua valendo.`;

function desenharSugestoes() {
  const caixa = $("sugestoes"), { lista, marcadas } = sugestoesVisiveis();
  caixa.hidden = !E.geo || !E.sugestoes || !marcadas.length;
  if (caixa.hidden) return caixa.replaceChildren();
  const foco = caixa.contains(document.activeElement) ? document.activeElement.dataset.foco : null;
  const abertos = new Set([...caixa.querySelectorAll("details[open]")].map(d => d.dataset.id));
  const aberto = c => abertos.has(c);
  caixa.replaceChildren(...seletorDeJeito(aberto), el("h3", { id: "tSugestoes" }, "Sugestões para este projeto"), ...(lista.length ? [
    el("p", { className: "explica" }, "Marque só o que quiser. Os desenhos são ilustrativos."),
    el("ul", {}, lista.map(s => cartao(s, marcadas, aberto))),
  ] : [el("p", { className: "explica" }, "Analisei suporte, bico e aderência e não achei nada que valha mudar.")]));
  if (foco) [...caixa.querySelectorAll("[data-foco]")].find(i => i.dataset.foco === foco)?.focus({ preventScroll: true });
}

function desenharResultados() {
  const caixa = $("resultados"), abertos = new Set([...caixa.querySelectorAll("details[open]")].map(d => d.dataset.nome));
  caixa.hidden = !E.resultados.size;
  caixa.replaceChildren(el("h3", {}, "Arquivos prontos"), ...[...E.resultados].map(([nome, r]) => {
    if (r.erro) return el("div", { className: "pronto" }, el("strong", {}, nome), el("p", { className: "falha" }, r.erro));
    const ordem = [...r.avisos].sort((a, b) => (a.nivel !== "atencao") - (b.nivel !== "atencao"));
    const d = el("details", { open: abertos.has(nome) }, el("summary", {}, `${plural(ordem.length, "ponto", "pontos")} para conferir no Orca`),
      el("ul", {}, ordem.map(a => el("li", { className: a.nivel }, a.texto))));
    d.dataset.nome = nome;
    return el("div", { className: "pronto" }, el("div", {}, el("strong", {}, nome), el("a", { className: "baixar", href: r.url, download: r.nome, title: r.nome }, icone(BAIXAR), "Baixar")), ordem.length > 0 && d);
  }));
}

function desenharBarra() {
  const n = E.marcadas.size, b = $("converter"), s = $("situacao");
  const prontos = [...E.resultados.values()].filter(r => r.url).length, falhas = E.resultados.size - prontos;
  b.disabled = !E.geo || !n || Boolean(E.gerando);
  b.replaceChildren(...(E.gerando ? [el("span", { className: "girando" }), "Convertendo"] : [n > 1 ? `Converter para ${n} impressoras` : "Converter"]));
  $("centralizar").disabled = $("abrirImpressoras").disabled = Boolean(E.gerando);
  s.className = !E.gerando && falhas ? "ruim" : "";
  s.textContent = E.gerando ? `Preparando ${E.gerando}`
    : falhas ? `${plural(falhas, "impressora falhou", "impressoras falharam")}. O motivo está na lista.`
    : prontos ? (prontos > 1 ? `Os ${prontos} projetos foram em um ZIP para os seus downloads.` : "O 3MF foi para os seus downloads.")
    : E.arquivo && !E.geo ? "Aguarde a leitura do projeto."
    : !E.arquivo ? "Escolha um arquivo 3MF para começar."
    : !n ? "Marque uma ou mais impressoras."
    : "O arquivo original não é alterado.";
  if (!E.geo || !n || !E.sugestoes || E.gerando || E.resultados.size) return;
  const quantas = sugestoesVisiveis().lista.length, aceitas = sugestoesVisiveis().lista.filter(x => E.aceitas.has(x.id)).length;
  const jeito = E.objetivo && jeitosVisiveis().get(E.objetivo)?.[0].titulo;
  s.replaceChildren(el("button", { type: "button", className: "atalho", onclick: () => {
    $("sugestoes").scrollIntoView({ block: "start", behavior: suave() });
    $("sugestoes").querySelector("input:checked,input")?.focus({ preventScroll: true });
  } }, [jeito ? `Jeito: ${jeito.toLowerCase()}` : aceitas ? "Como o autor fez" : "Escolher o jeito de imprimir", aceitas ? `com ${plural(aceitas, "sugestão", "sugestões")}` : !jeito && quantas ? `e ver ${plural(quantas, "sugestão", "sugestões")}` : null].filter(Boolean).join(aceitas ? ", " : " ")));
}

$("fecharLegenda").onclick = () => {
  const foco = "ver " + E.mostrando;
  mostrarNaPeca(null);
  // Volta para a sugestão que estava aberta.
  const b = [...document.querySelectorAll("[data-foco]")].find(x => x.dataset.foco === foco);
  b?.focus({ preventScroll: true });
  if (innerWidth <= 900) b?.scrollIntoView({ block: "center", behavior: suave() });
};

/* ---------- janela de impressoras ---------- */
let importadas = null, pasta = null;
function abrirDialogo() {
  importadas = null; pasta = null; recado("");
  desenharDialogo();
  $("dialogo").showModal();
}
function recado(t, ruim = false) { const r = $("avisoDialogo"); r.hidden = !t; r.textContent = t; r.className = "recado" + (ruim ? " ruim" : ""); }
function desenharDialogo() {
  const escolher = (texto, classe) => el("button", { type: "button", className: classe, onclick: () => $("pasta").click() }, texto);
  if (!importadas) {
    $("tDialogo").textContent = "Suas impressoras";
    $("listaDialogo").replaceChildren(E.impressoras.length
      ? el("ul", { className: "linhas" }, E.impressoras.map(r => el("li", {}, el("div", {}, r.image ? el("img", { src: r.image, alt: "", width: 44, height: 44 }) : "", el("span", {}, r.name, el("small", {}, `${r.modelo}, bico ${r.bico}`))))))
      : el("p", {}, "Nenhuma impressora cadastrada."));
    $("acoesDialogo").replaceChildren(escolher("Escolher pasta do Orca", "primario"));
    return;
  }
  $("tDialogo").textContent = "Encontradas no OrcaSlicer";
  $("listaDialogo").replaceChildren(el("ul", { className: "linhas" }, importadas.map(r => el("li", {}, el("label", {},
    el("input", { type: "checkbox", value: r.name, checked: valida(r), disabled: !valida(r) }),
    el("span", {}, r.name, valida(r) ? el("small", {}, `${detalhes(r).modelo}, bico ${detalhes(r).bico}`) : el("small", { className: "falha" }, r.error)))))));
  const salvar = el("button", { type: "button", className: "primario", disabled: !importadas.some(valida), onclick: async () => {
    const nomes = new Set([...$("listaDialogo").querySelectorAll("input:checked")].map(i => i.value));
    if (!nomes.size) return recado("Marque pelo menos uma impressora.", true);
    salvar.disabled = true;
    try {
      const m = await salvarImpressoras(importadas.filter(r => nomes.has(r.name)));
      importadas = null; limparResultados();
      await carregarImpressoras(); desenharDialogo(); recado(m);
    } catch (e) { salvar.disabled = false; recado(e.message, true); }
  } }, "Salvar impressoras marcadas");
  $("acoesDialogo").replaceChildren(salvar, importadas.some(r => /perfil de fábrica/.test(r.error ?? ""))
    ? el("button", { type: "button", onclick: () => $("fabrica").click() }, "Adicionar perfis de fábrica") : escolher("Escolher outra pasta"));
}
async function lerPasta(lista, fabrica) {
  const arquivos = fabrica ? new Map(pasta) : new Map();
  for (const f of lista) {
    const c = f.webkitRelativePath.split("/").slice(1).join("/");
    if (interessa(c)) arquivos.set(c, f);
  }
  recado("Lendo as impressoras…");
  const w = motor && !E.geo && !E.arquivo ? motor : null;
  try {
    // Um motor à parte, para não perder o projeto aberto.
    const atual = motor; motor = null;
    const aux = w ?? ligarMotor(); motor = atual;
    importadas = await aux.pedir("importar", { arquivos: [...arquivos] });
    if (aux !== motor) aux.w.terminate();
    pasta = arquivos; recado("");
  } catch (e) { importadas = null; recado(e.message, true); }
  desenharDialogo();
}

/* ---------- eventos ---------- */
if (matchMedia("(hover:none)").matches) $("chamada").textContent = "Escolha o 3MF. Ele sai pronto para a sua impressora.";
$("escolher").onclick = $("trocar").onclick = () => $("arquivo").click();
$("arquivo").onchange = e => { const f = e.target.files[0]; e.target.value = ""; abrir(f); };
$("converter").onclick = converter;
$("centralizar").checked = guardado("centralizar") ?? true;
$("centralizar").onchange = e => { guardar("centralizar", e.target.checked); limparResultados(); desenharImpressoras(); desenharCena(); desenharResultados(); desenharBarra(); };
$("abrirImpressoras").onclick = abrirDialogo;
$("fecharDialogo").onclick = () => $("dialogo").close();
$("dialogo").onclick = e => { if (e.target === $("dialogo")) $("dialogo").close(); };
for (const [id, fab] of [["pasta", false], ["fabrica", true]]) $(id).onchange = e => { const l = [...e.target.files]; e.target.value = ""; if (l.length) lerPasta(l, fab); };
$("tema").onclick = () => {
  const t = document.documentElement.dataset.tema === "escuro" ? "claro" : "escuro";
  document.documentElement.dataset.tema = t;
  try { localStorage.setItem("c3mf.tema", t); } catch {}
};
$("caminho").textContent = /Win/.test(navigator.platform) ? "%APPDATA%\\OrcaSlicer" : /Linux/.test(navigator.platform) ? "~/.config/OrcaSlicer" : "~/Library/Application Support/OrcaSlicer";
$("copiar").onclick = async () => {
  const t = $("caminho").textContent;
  try { await navigator.clipboard.writeText(t); } catch { // fora de HTTPS o navegador não libera a área de transferência
    getSelection().selectAllChildren($("caminho")); document.execCommand("copy");
  }
  $("copiar").textContent = "Copiado"; setTimeout(() => $("copiar").textContent = "Copiar", 1600);
};
let dentro = 0;
const temArquivo = e => [...(e.dataTransfer?.types ?? [])].includes("Files") && !$("dialogo").open;
addEventListener("dragenter", e => { if (temArquivo(e)) { e.preventDefault(); dentro++; $("cortina").hidden = false; } });
addEventListener("dragover", e => { if (temArquivo(e)) e.preventDefault(); });
addEventListener("dragleave", () => { if (dentro && --dentro === 0) $("cortina").hidden = true; });
addEventListener("drop", e => { e.preventDefault(); dentro = 0; $("cortina").hidden = true; if (!$("dialogo").open) abrir(e.dataTransfer.files[0]); });

// Impressora criada no Orca e já sincronizada aparece ao voltar para a página.
let ultimaBusca = Date.now();
async function reler() {
  if (document.hidden || E.gerando || $("dialogo").open || Date.now() - ultimaBusca < 5000) return;
  ultimaBusca = Date.now();
  const antes = JSON.stringify(E.impressoras.map(r => [r.name, r.fields]));
  const lista = await buscarImpressoras();
  if (lista && !E.gerando && !$("dialogo").open && JSON.stringify(lista.filter(valida).map(r => [r.name, r.fields])) !== antes) { limparResultados(); aplicarImpressoras(lista); }
}
document.addEventListener("visibilitychange", reler);
addEventListener("focus", reler);
setInterval(reler, 60000);

carregarImpressoras();
