// Abre um projeto 3MF e gera a cópia para outra impressora.
import { LeitorZip, EscritorZip, ErroDeProjeto } from "./zip.js";
import { arvore, todos, filhos, metadados, comAtributo, editar } from "./xml.js";
import { lerGeometria, RAIZ } from "./geometria.js";
import { mesa, origem, posicionar, deslocamento } from "./posicao.js";
import { privado, restaurar } from "./perfis.js";
import { analisarPeca } from "./analise.js";
import { sugerir } from "./sugestoes.js";
import { objetivos } from "./objetivos.js";

const PROJETO = "Metadata/project_settings.config";
const MODELO = "Metadata/model_settings.config";
const CAMADAS = "Metadata/layer_heights_profile.txt";
const POR_CAMADA = "Metadata/custom_gcode_per_layer.xml";
const VERSAO_ORCA = "2.5.3";
const DA_MAQUINA = /^(ams_|machine_|printer_|extruder_nozzle_|default_ams_|extruder_ams_|nozzle_volume_type$|nozzle_hrc$|bed_heat_soak_area$|default_wipe_tower_pos$|physical_extruder_|aux_fan_(standard_side|independent_control)|has_filament_switcher$|gcode_add_line_number$|handle_hotend_as_extruder$)/;
const SINONIMOS = {
  "support_style=tree_organic": "organic",
  "ensure_vertical_shell_thickness=enabled": "ensure_all",
  "ensure_vertical_shell_thickness=disabled": "none",
};
// Nomes antigos que o Orca converte, ao abrir, em configurações da impressora.
// Se ficassem no arquivo, trocariam valores da sua impressora pelos da original.
const APELIDO_DA_MAQUINA = /^(tool_change_gcode|thumbnail_size|extruder_clearance_max_radius|machine_switch_extruder_time|is_ixex|ixex_.*)$/;
const traduzir = (k, v) => (typeof v === "string" && SINONIMOS[`${k}=${v}`]) || v;
const json = v => JSON.stringify(v, null, 2);
const lista = v => (Array.isArray(v) ? v : v == null || v === "" ? [] : [v]);
const ligado = v => ["1", 1, true, "true"].includes(Array.isArray(v) ? v[0] : v);

function obsoleto(n) {
  n = n.toLowerCase();
  return /\.(gcode|gcode\.md5|bgcode)$/.test(n) || n.startsWith("metadata/machine_settings_")
    || n === "metadata/slice_info.config" || n === "metadata/filament_sequence.json"
    || /^metadata\/plate_\d+(\.statistics)?\.json$/.test(n);
}

function limparModelo(xml) {
  const ed = [], raiz = arvore(xml);
  for (const no of todos(raiz)) {
    if (no.nome !== "metadata" || no.at.value === undefined) continue;
    const v = traduzir(no.at.key, no.at.value);
    if (v !== no.at.value) ed.push([...no.abre, comAtributo(xml.slice(...no.abre), "value", v)]);
  }
  for (const placa of filhos(raiz, "plate")) for (const no of filhos(placa, "metadata")) {
    if (["gcode_file", "gcode_file_md5", "gcode_checksum"].includes(no.at.key)) ed.push([no.ini, no.fim, ""]);
  }
  return ed.length ? editar(xml, ed) : xml;
}

export async function abrirProjeto(arquivo) {
  const zip = await LeitorZip.abrir(arquivo);
  if (!zip.tem(RAIZ)) throw new ErroDeProjeto("O arquivo não contém um modelo 3D.");
  if (!zip.tem(PROJETO) || !zip.tem(MODELO)) {
    throw new ErroDeProjeto("Este 3MF traz só a peça, sem as configurações de impressão. Abra-o direto no Orca, ou baixe no MakerWorld a opção de perfil de impressão.");
  }
  let fonte, modelo, raiz;
  try {
    fonte = JSON.parse((await zip.texto(PROJETO)).replace(/^﻿/, ""));
    modelo = limparModelo(await zip.texto(MODELO));
    raiz = arvore(modelo);
  } catch (e) {
    throw e instanceof ErroDeProjeto ? e : new ErroDeProjeto("As configurações dentro do 3MF estão ilegíveis.");
  }
  if (!lista(fonte.filament_colour).length) throw new ErroDeProjeto("O 3MF não informa nenhum filamento. Abra e salve o projeto no Orca ou no Bambu Studio.");
  const area = mesa(fonte);
  if (!area) throw new ErroDeProjeto("O 3MF não informa o tamanho da mesa original. Abra e salve o projeto no Orca ou no Bambu Studio.");

  const ajustes = new Map(), donas = new Map(), placas = [];
  filhos(raiz, "plate").forEach((no, i) => {
    const d = metadados(no), indice = Number(d.plater_id ?? i + 1) - 1;
    for (const inst of filhos(no, "model_instance")) {
      const m = metadados(inst);
      donas.set(m.object_id + "/" + Number(m.instance_id), indice);
    }
    placas[indice] = { nome: d.plater_name || "", miniatura: d.thumbnail_file, pecas: [] };
  });
  const total = filhos(raiz, "plate").length;
  for (let i = 0; i < Math.max(1, total); i++) placas[i] ??= { nome: "", pecas: [] };
  for (const o of filhos(raiz, "object")) {
    const d = metadados(o);
    ajustes.set(o.at.id, {
      nome: d.name || "Objeto " + o.at.id, extrusor: d.extruder, proprios: new Set(Object.keys(d)),
      partes: new Map(filhos(o, "part").map(p => [p.at.id, { tipo: p.at.subtype, extrusor: metadados(p).extruder }])),
    });
  }
  return { arquivo, zip, fonte, modelo, ajustes, donas, placas, mesa: area, colunas: Math.max(1, Math.ceil(Math.sqrt(total))), total };
}

export async function medir(p, aviso, detalhe) {
  const { itens, info, malhas } = await lerGeometria(p.zip, p.ajustes, aviso, detalhe);
  p.malhas = malhas;
  if (!itens.length) throw new ErroDeProjeto("O projeto não contém peças.");
  p.info = info; p.itens = itens; p.soltas = [];
  for (const it of itens) {
    let placa = p.donas.get(it.objeto + "/" + it.vez);
    it.nome = p.ajustes.get(it.objeto)?.nome ?? "Objeto " + it.objeto;
    if (placa === undefined) {
      if (p.total > 1) { p.soltas.push(it.nome); continue; }
      placa = 0;
    }
    if (!p.placas[placa]) throw new ErroDeProjeto("A numeração das placas do projeto está inválida.");
    it.placa = placa;
    const [ox, oy] = origem(p, placa);
    const formas = it.formas.map(f => ({
      extrusor: f.extrusor, pintada: f.pintada, malha: f.malha, t: [...f.t.slice(0, 9), f.t[9] - ox, f.t[10] - oy, f.t[11]], contorno: f.contorno.map(([x, y]) => [x - ox, y - oy]),
      limites: [f.limites[0] - ox, f.limites[1] - oy, f.limites[2], f.limites[3] - ox, f.limites[4] - oy, f.limites[5]],
    }));
    const limites = [0, 1, 2].map(i => Math.min(...formas.map(f => f.limites[i]))).concat([3, 4, 5].map(i => Math.max(...formas.map(f => f.limites[i]))));
    p.placas[placa].pecas.push({ nome: it.nome, objeto: it.objeto, imprimivel: it.imprimivel, formas, limites });
  }
  // Cópias iguais, só deslocadas, são medidas uma vez.
  const vistas = new Map();
  for (const placa of p.placas) for (const peca of placa.pecas) {
    if (!peca.imprimivel) continue;
    const k = peca.objeto + "|" + peca.formas.map(f => f.malha + f.t.slice(0, 9)).join("|");
    if (!vistas.has(k)) vistas.set(k, analisarPeca(peca, malhas));
    peca.medidas = vistas.get(k);
  }
}

const IMAGEM = /\.(png|jpe?g|webp)$/i;
export async function resumo(p) {
  const f = p.fonte;
  const tipos = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
  const imagem = async nome => {
    nome = nome?.replace(/^\//, "");
    if (!nome || !IMAGEM.test(nome) || !p.zip.tem(nome)) return null;
    try { return new Blob([await p.zip.bytes(nome)], { type: tipos[nome.split(".").at(-1).toLowerCase()] }); } catch { return null; }
  };
  const miniaturas = [];
  for (let i = 0; i < p.placas.length; i++) miniaturas.push(await imagem(p.placas[i].miniatura) ?? await imagem(`Metadata/plate_${i + 1}.png`));
  return {
    miniaturas, capa: miniaturas.some(Boolean) ? null : await imagem("Auxiliaries/.thumbnails/thumbnail_middle.png") ?? await imagem("Metadata/thumbnail.png"),
    maquina: f.printer_model || f.printer_settings_id || "", bicos: lista(f.nozzle_diameter),
    camada: f.layer_height, paredes: f.wall_loops, preenchimento: f.sparse_infill_density, suportes: ligado(f.enable_support),
    filamentos: lista(f.filament_colour).map((cor, i) => ({ cor, tipo: lista(f.filament_type)[i] ?? "" })),
  };
}

export const geometriaPublica = p => ({
  mesa: p.mesa, colunas: p.colunas, info: p.info, soltas: p.soltas,
  placas: p.placas.map(x => ({ nome: x.nome, pecas: x.pecas })),
});

function configurar(fonte, { campos, proprios, pai }, esq) {
  const n = lista(fonte.filament_colour).length, config = {};
  for (const [k, v] of Object.entries(fonte)) if (!esq.maquina.has(k) && !APELIDO_DA_MAQUINA.test(k) && !privado(k) && (esq.processo.has(k) || esq.filamento.has(k) || !DA_MAQUINA.test(k))) config[k] = traduzir(k, v);
  Object.assign(config, campos, { name: "project_settings", version: VERSAO_ORCA, from: "project" });
  const compat = pai && pai !== campos.printer_settings_id ? [campos.printer_settings_id, pai] : [campos.printer_settings_id];
  config.compatible_printers = compat;
  config.print_compatible_printers = compat;
  config.compatible_printers_condition = "";
  if (campos.default_bed_type && campos.default_bed_type !== "Default Plate") config.curr_bed_type = campos.default_bed_type;
  config.post_process = [];
  // Marca processo e material como editados: assim o Orca usa os valores do
  // autor mesmo quando existe aí um perfil de mesmo nome com outros números.
  const grupo = k => [...lista(fonte[k]), ...Array(n + 2).fill("")].slice(0, n + 2);
  const pais = grupo("inherits_group");
  pais[n + 1] = pai;
  config.inherits_group = pais;
  config.compatible_machine_expression_group = Array(n + 2).fill("");
  const chaves = conj => Object.keys(config).filter(k => conj.has(k) && !esq.maquina.has(k) && k !== "inherits").sort().join(";");
  const dif = grupo("different_settings_to_system");
  dif[0] = chaves(esq.processo);
  dif.fill(chaves(esq.filamento), 1, n + 1);
  // Na impressora, só o que foi mudado no perfil. O resto vem do perfil de fábrica do Orca.
  dif[n + 1] = [...new Set(proprios)].sort().join(";");
  config.different_settings_to_system = dif;
  return config;
}

const MOTIVO = {
  alta: (m) => `é mais alta que o limite de ${m.a} mm`,
  grande: (m) => `é maior que a mesa de ${m.l} × ${m.p} mm`,
  girar: () => "só cabe girando 90°",
  fora: () => "fica fora da mesa. Use Organizar no Orca",
  zona: () => "encosta na área proibida da mesa",
};

// Primeiro entram as sugestões aceitas. O jeito de imprimir parte do resultado delas.
function escolher(p, campos, esq, aceitas, objetivo) {
  const todas = sugerir(p, campos, esq), escolhidas = todas.filter(s => aceitas.includes(s.id));
  const f = escolhidas.length ? Object.assign({ ...p.fonte }, ...escolhidas.map(s => s.troca)) : p.fonte, jeitos = objetivos(p, f, campos, esq);
  return { todas, escolhidas, f, jeitos, jeito: jeitos.find(o => o.id === objetivo && o.linhas.length) };
}
export function sugestoes(p, registro, esq, aceitas = []) {
  const { todas, jeitos } = escolher(p, restaurar(registro, esq).campos, esq, aceitas);
  return { sugestoes: todas, jeitos: jeitos.map(({ perfis, ...j }) => j) };
}

export async function converter(p, registro, esq, { centralizar, aceitas = [], objetivo = null }) {
  const perfil = restaurar(registro, esq), { campos } = perfil, destino = mesa(campos);
  if (!destino) throw new ErroDeProjeto("O perfil desta impressora não informa o tamanho da mesa.");
  let escolhidas = [], f = p.fonte, jeito;
  if (aceitas.length || objetivo) {
    ({ escolhidas, f, jeito } = escolher(p, campos, esq, aceitas, objetivo));
    if (jeito) f = { ...f, ...jeito.troca };
  }
  const config = configurar(f, perfil, esq);
  const novos = new Map(), avisos = [], atencao = t => avisos.push({ nivel: "atencao", texto: t }), nota = t => avisos.push({ nivel: "nota", texto: t });
  const pos = posicionar(p, destino, centralizar);

  const problemas = new Map(); // cópias iguais viram uma linha só
  for (const x of pos.tudo) if (x.s !== "ok") {
    const texto = `${p.total > 1 ? `Placa ${x.placa + 1}: ` : ""}“${x.peca.nome}” ${MOTIVO[x.s](destino)}`;
    problemas.set(texto, (problemas.get(texto) ?? 0) + 1);
  }
  for (const [texto, n] of problemas) atencao(texto + (n > 1 ? ` (${n} cópias).` : "."));
  if (pos.rente) atencao("Há peça a menos de 2 mm da borda da mesa. Confira saia, aba e presilhas.");
  for (const n of p.soltas) atencao(`“${n}” não está em nenhuma placa. Confira a posição no Orca.`);
  if (!destino.retangular) nota("A mesa não é retangular. Confira o contorno no Orca.");
  if (campos.bed_exclude_volumes && [campos.bed_exclude_volumes].flat().some(Boolean)) nota("A impressora tem volumes proibidos. Confira a posição das peças no Orca.");
  if (String(lista(f.nozzle_diameter)) !== String(lista(campos.nozzle_diameter))) {
    if (!escolhidas.some(s => s.id === "bico")) atencao(`Bico ${lista(campos.nozzle_diameter).join(" / ")} mm, mas o projeto foi feito para ${lista(f.nozzle_diameter).join(" / ")} mm. Revise altura de camada e largura de linha.`);
  }
  if (jeito) nota(`Jeito de imprimir: ${jeito.titulo.toLowerCase()}.`);
  else if (objetivo) atencao("O jeito de imprimir que você escolheu não muda nada nesta impressora. Vale a configuração do autor.");
  if (jeito?.troca.layer_height && p.zip.tem(CAMADAS)) atencao("O autor variou a altura de camada em partes da peça. Essas partes continuam como ele fez.");
  for (const s of escolhidas) nota(`Sugestão aplicada: ${s.titulo}.`);
  const cores = lista(f.filament_colour), ids = lista(f.filament_settings_id);
  nota(cores.length > 1 ? `Escolha no Orca os seus ${cores.length} filamentos.` : "Escolha no Orca o seu filamento.");
  if (cores.some((_, i) => !ids[i])) nota("Há filamentos sem perfil de material no projeto original.");
  if (["filament_start_gcode", "filament_end_gcode"].some(k => lista(f[k]).some(v => String(v).trim()))) nota("Os perfis de filamento do autor trazem G-code próprio. Ao escolher o seu filamento, ele é substituído.");
  if (lista(f.post_process).some(Boolean)) atencao("O projeto chamava um script externo de pós-processamento, que foi removido.");
  if (lista(f.filament_self_index).length > cores.length) nota("O filamento tem variantes de extrusora da máquina original. Confira a variante no Orca.");
  if (!("curr_bed_type" in campos) && !("default_bed_type" in campos)) nota("Confirme o tipo de mesa e a temperatura da primeira camada.");

  if (["-1", "-1.0"].includes(String(config.raft_first_layer_expansion))) {
    config.raft_first_layer_expansion = "2";
    nota("Expansão automática da primeira camada do suporte trocada pelo padrão do Orca, 2 mm.");
  }
  if (ligado(config.enable_prime_tower) && cores.length > 1) {
    // A torre acompanha as peças e mantém a distância das bordas de trás e da direita.
    if (pos.movida) for (const [eixo, d, dif] of [["x", "dx", destino.l - p.mesa.l], ["y", "dy", destino.p - p.mesa.p]]) {
      const v = lista(f["wipe_tower_" + eixo]).map(Number);
      if (!v.length || !v.every(Number.isFinite)) continue;
      config["wipe_tower_" + eixo] = p.placas.map((_, i) => {
        const a = v[i] ?? v[0];
        return String(+Math.max(Math.min(a, 15), Math.min(a + pos.placas[i][d], a + Math.max(0, dif), dif < 0 ? a + dif : Infinity)).toFixed(3));
      });
    }
    atencao("Confira a posição da torre de purga na mesa.");
  }

  // Regra do conversor: nada da impressora é alterado. O que está no perfil vai igual.
  for (const [k, v] of Object.entries(campos)) if (json(config[k]) !== json(v)) throw new ErroDeProjeto(`A configuração “${k}” da impressora seria alterada. A cópia não foi gerada.`);

  const troca = new Map([[PROJETO, json(config)], [MODELO, p.modelo]]);
  if (jeito?.perfis?.length) { // camada variável: o Orca numera os objetos pela ordem em que aparecem no projeto
    const ordem = [...new Set(p.itens.map(i => i.objeto))], linhas = new Map(jeito.perfis.map(([o, pts]) => [ordem.indexOf(o) + 1, pts.map(v => +v.toFixed(5)).join(";")]));
    novos.set(CAMADAS, [...linhas].sort((a, b) => a[0] - b[0]).map(([n, l]) => `object_id=${n}|${l}\n`).join(""));
    nota("A altura de camada varia ao longo da peça. Para ver ou desfazer, use “Altura de camada variável” no Orca.");
  }
  if (p.zip.tem(POR_CAMADA)) {
    const xml = await p.zip.texto(POR_CAMADA), ed = [];
    let perdeu = false;
    for (const no of todos(arvore(xml))) for (const c of filhos(no, "layer")) {
      const g = { 0: "", 1: campos.machine_pause_gcode ?? "", 2: "tool_change", 3: campos.template_custom_gcode ?? "" }[c.at.type];
      if (g === undefined) { ed.push([c.ini, c.fim, ""]); perdeu = true; }
      else ed.push([...c.abre, comAtributo(xml.slice(...c.abre), "gcode", g)]);
    }
    troca.set(POR_CAMADA, editar(xml, ed));
    if ((jeito?.troca.layer_height || novos.size) && todos(arvore(xml)).some(no => no.nome === "layer")) atencao("O projeto tem pausa ou troca de cor em certas alturas, e a altura de camada mudou. Confira no Orca se elas continuam no lugar certo.");
    if (perdeu) atencao("G-code por camada específico da máquina original foi removido. Revise as pausas.");
  }
  for (const n of p.zip.entradas.keys()) {
    if (n.endsWith(".rels") || n === "[Content_Types].xml") {
      const xml = await p.zip.texto(n);
      const ed = arvore(xml).filhos.filter(no => obsoleto((no.at.Target ?? no.at.PartName ?? "").replace(/^\/+/, "")) || /^b?gcode$/i.test(no.at.Extension ?? "")).map(no => [no.ini, no.fim, ""]);
      if (ed.length) troca.set(n, editar(xml, ed));
    } else if (n.startsWith("Metadata/process_settings_")) {
      const antes = JSON.parse(await p.zip.texto(n)), d = {};
      for (const [k, v] of Object.entries(antes)) d[k] = traduzir(k, v);
      if (lista(d.post_process).length) delete d.post_process;
      if ("compatible_printers" in d) d.compatible_printers = config.print_compatible_printers;
      if ("compatible_printers_condition" in d) d.compatible_printers_condition = "";
      if (json(d) !== json(antes)) troca.set(n, json(d));
    }
  }

  const mudancas = [];
  for (const it of p.itens) {
    if (it.placa === undefined) continue;
    const [dx, dy] = deslocamento(p, destino, it.placa, pos.placas[it.placa]);
    if (!dx && !dy) continue;
    const t = [...it.t]; t[9] += dx; t[10] += dy;
    mudancas.push({ pos: it.pos, tam: it.tam, texto: comAtributo(it.marca, "transform", t.join(" ")) });
  }

  const saida = new EscritorZip();
  for (const [n, e] of p.zip.entradas) {
    if (obsoleto(n)) continue;
    if (troca.has(n)) await saida.gravar(n, troca.get(n), e);
    else if (n === RAIZ && mudancas.length) await saida.gravarFluxo((await p.zip.fluxo(n)).pipeThrough(remendar(mudancas)), e);
    else await saida.copiar(p.zip, e);
  }
  for (const [n, c] of novos) await saida.gravar(n, c);
  return { nome: nomeDeSaida(p.arquivo.name, registro.name + (jeito ? ` (${jeito.titulo.toLowerCase()})` : "")), blob: saida.fechar("model/3mf"), avisos, movida: pos.movida, geral: pos.geral };
}

// Troca trechos por posição em um fluxo de bytes.
function remendar(mudancas) {
  const enc = new TextEncoder(), fila = [...mudancas].sort((a, b) => a.pos - b.pos);
  let p = 0, pular = 0;
  return new TransformStream({
    transform(b, c) {
      let i = 0;
      while (i < b.length) {
        if (pular) { const k = Math.min(pular, b.length - i); pular -= k; i += k; continue; }
        const prox = fila[0] ? fila[0].pos - p : Infinity;
        if (prox === i) { c.enqueue(enc.encode(fila[0].texto)); pular = fila.shift().tam; continue; }
        const f = Math.min(b.length, prox);
        c.enqueue(b.slice(i, f)); i = f;
      }
      p += b.length;
    },
  });
}

export function nomeDeSaida(arquivo, maquina) {
  let n = `${arquivo.replace(/\.3mf$/i, "")} — ${maquina}`.replace(/[<>:"/\\|?*\x00-\x1f]/g, "-");
  while (new TextEncoder().encode(n).length > 228) n = [...n].slice(0, -1).join("");
  return n.replace(/[ .]+$/, "") + ".3mf";
}
