// Compara a configuração do autor com a forma das peças e com a sua impressora.
// Cada sugestão é opcional e mexe só no processo. Nada aqui toca na impressora.
// titulo e ganho: o que melhora. custo: o que se perde. motivo: por que apareceu neste projeto.
export const um = v => (Array.isArray(v) ? v[0] : v);
export const num = v => { const s = String(um(v) ?? "").trim(); return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null; };
export const sim = v => ["1", "true"].includes(String(um(v)));
export const texto = v => String(+Number(v).toFixed(3));
export const br = v => String(v).replace(".", ",");
export const mm = v => `${br(v)} mm`;
const juntar = l => new Intl.ListFormat("pt-BR").format(l);
const SOLUVEL = /PVA|BVOH|HIPS|PVB|SUPPORT|-S$/i;

// Nome e valor de cada campo como a tela mostra. Todo campo trocado aparece na lista.
const VALOR = {
  "normal(auto)": "Normal", "tree(auto)": "Árvore", "normal(manual)": "Normal, manual", "tree(manual)": "Árvore, manual",
  no_brim: "Sem aba", outer_only: "Por fora", classic: "Clássico", arachne: "Arachne",
  default: "Padrão", grid: "Grade", snug: "Justo", organic: "Orgânico", tree_slim: "Árvore fina", tree_strong: "Árvore forte", tree_hybrid: "Árvore híbrida",
  gyroid: "Giroide", line: "Linhas", rectilinear: "Retilíneo", alignedrectilinear: "Retilíneo alinhado", zigzag: "Zigue-zague", lightning: "Raio", cubic: "Cúbico",
};
const opcao = v => VALOR[v] ?? String(v), chave = v => (["1", "true"].includes(String(v)) ? "Sim" : "Não"), medida = v => (v == null || v === "" ? "Não informado" : /%$/.test(v) ? br(v) : mm(v));
const CAMPO = {
  enable_support: ["Suporte", chave], support_type: ["Tipo de suporte", opcao], support_style: ["Estilo do suporte", opcao],
  support_threshold_angle: ["Ângulo do suporte", v => `${v}°`], support_on_build_plate_only: ["Suporte só a partir da mesa", chave],
  support_top_z_distance: ["Folga até a peça", medida], support_interface_spacing: ["Espaço entre linhas", medida], support_interface_top_layers: ["Camadas de contato", String],
  brim_type: ["Aba", opcao], brim_width: ["Largura da aba", medida], brim_object_gap: ["Folga da aba", medida],
  sparse_infill_density: ["Preenchimento", String], sparse_infill_pattern: ["Desenho do preenchimento", opcao], top_shell_thickness: ["Espessura do topo", medida], bottom_shell_thickness: ["Espessura do fundo", medida], top_shell_layers: ["Camadas do topo", String], bottom_shell_layers: ["Camadas do fundo", String],
  outer_wall_speed: ["Velocidade da parede de fora", v => `${br(v)} mm/s`], top_surface_speed: ["Velocidade do topo", v => `${br(v)} mm/s`], outer_wall_acceleration: ["Aceleração da parede de fora", v => `${br(v)} mm/s²`],
  layer_height: ["Altura de camada", medida], wall_loops: ["Voltas de parede", String], wall_generator: ["Gerador de parede", opcao],
  line_width: ["Linha padrão", medida], outer_wall_line_width: ["Linha da parede de fora", medida], inner_wall_line_width: ["Linha da parede de dentro", medida],
  initial_layer_line_width: ["Linha da primeira camada", medida], top_surface_line_width: ["Linha do topo", medida], sparse_infill_line_width: ["Linha do preenchimento", medida],
  internal_solid_infill_line_width: ["Linha do preenchimento sólido", medida], support_line_width: ["Linha do suporte", medida], bridge_line_width: ["Linha da ponte", medida],
  skin_infill_line_width: ["Linha da casca do preenchimento", medida], skeleton_infill_line_width: ["Linha do miolo do preenchimento", medida],
};

export const contam = p => p.placas.flatMap(x => x.pecas).filter(x => x.imprimivel && x.medidas);

// Deixa só o que muda de verdade e é do processo, e monta a lista que a tela mostra.
export function trocar(p, f, esq, pedido) {
  const troca = {};
  for (const [k, v] of Object.entries(pedido)) {
    if (esq.processo.has(k) && !esq.maquina.has(k) && String(um(f[k])) !== String(v)) troca[k] = Array.isArray(f[k]) ? f[k].map(() => v) : v;
  }
  return {
    troca, linhas: Object.keys(troca).map(k => { const [nome, ver] = CAMPO[k] ?? [k, String]; return [nome, ver(um(f[k]) ?? ""), ver(um(troca[k]))]; }),
    proprias: new Set(contam(p).filter(x => Object.keys(troca).some(k => p.ajustes.get(x.objeto)?.proprios?.has(k))).map(x => x.objeto)).size,
  };
}

export function sugerir(p, campos, esq) {
  const f = p.fonte, lista = [];
  const pecas = contam(p);
  // Quais peças pintar na vista 3D, como [placa, posição na placa], e que parte delas.
  const mostrar = (parte, quais, legenda) => ({ parte, legenda, quais: p.placas.flatMap((x, i) => x.pecas.flatMap((y, j) => quais.includes(y) ? [[i, j]] : [])) });
  const sem = chave => pecas.filter(x => !p.ajustes.get(x.objeto)?.proprios?.has(chave)); // o autor não ajustou esta peça à parte
  const nomes = l => {
    const u = [...new Set(l.map(x => x.nome))];
    return u.length > 2 ? `${u.length} peças` : juntar(u.map(n => `“${[...n].length > 32 ? [...n].slice(0, 30).join("") + "…" : n}”`));
  };
  const por = s => { const t = trocar(p, f, esq, s.troca); if (t.linhas.length) lista.push({ ...s, ...t }); };

  const camada = num(f.layer_height) ?? 0.2, bicos = [...new Set([campos.nozzle_diameter].flat().map(Number))], antigos = [...new Set([f.nozzle_diameter].flat().map(Number))];
  const bico = bicos.length === 1 ? bicos[0] : null, antigo = antigos.length === 1 ? antigos[0] : null;
  const folga = texto(Math.max(1, Math.round(0.2 / camada)) * camada);

  /* ---------- bico ---------- */
  if (bico && antigo && bico !== antigo) {
    const troca = {}, r = bico / antigo;
    for (const [k, v] of Object.entries(f)) {
      if (!/(^|_)line_width$/.test(k)) continue;
      const w = num(v); // zero é automático e porcentagem já acompanha o bico
      if (w) troca[k] = texto(Math.min(Math.max(w * r, bico * 0.85), bico * (k.startsWith("bridge") || k.startsWith("internal_bridge") ? 1 : 1.5)).toFixed(2));
    }
    const fora = num(f.outer_wall_line_width) || num(f.line_width), nova = num(troca.outer_wall_line_width ?? troca.line_width);
    const voltas = num(f.wall_loops), dentro = num(f.inner_wall_line_width) || fora, dentroNova = num(troca.inner_wall_line_width) || nova;
    if (voltas > 2 && dentro && dentroNova) troca.wall_loops = String(Math.max(2, Math.ceil(voltas * dentro / dentroNova - 0.2)));
    por({
      id: "bico", desenho: r > 1 ? "bicoMaior" : "bicoMenor", grau: "recomendada", titulo: `Linhas na medida do seu bico de ${mm(bico)}`,
      ganho: r > 1 ? "As paredes tendem a sair mais regulares e mais grossas. A impressão costuma ser mais rápida." : "As paredes tendem a sair mais regulares, sem forçar o bico.",
      custo: r > 1 ? "Gasta mais filamento, e detalhes muito pequenos podem perder definição." : "Costuma levar mais tempo.",
      motivo: `O autor fez o projeto para bico de ${mm(antigo)}, com linhas ${r > 1 ? "finas" : "largas"} demais para o seu. A altura de camada continua a do autor.`, troca,
    });
    if (r > 1 && um(f.wall_generator) === "classic") por({
      id: "paredes", desenho: "paredes", grau: "opcional", titulo: "Pontas e partes finas mais completas",
      ganho: "A linha engrossa e afina para preencher cantos estreitos que ficariam com falhas.",
      custo: "A superfície pode mudar um pouco. Veja a prévia no Orca antes de imprimir.",
      motivo: "O seu bico é maior que o do autor e pode não caber em partes finas.", troca: { wall_generator: "arachne" },
    });
  }
  if (bico) {
    const teto = num(campos.max_layer_height) || +(bico * 0.75).toFixed(2), piso = num(campos.min_layer_height) || 0;
    const nova = camada > teto ? teto : camada < piso ? piso : null;
    if (nova) por({
      id: "camada", desenho: camada > teto ? "camadaAlta" : "camadaBaixa", grau: "recomendada", titulo: camada > teto ? "Camadas que grudam melhor" : "Camadas mais regulares",
      ganho: camada > teto ? "Camada alta demais para o bico quase não encosta na de baixo. Com a altura certa, a peça tende a ficar mais forte." : "Camada fina demais pode sair falhada. Com a altura certa, o plástico flui melhor.",
      custo: camada > teto ? "Pode levar mais tempo." : "As camadas ficam um pouco mais visíveis.",
      motivo: `O projeto usa camada de ${mm(camada)}, e a sua impressora está configurada para ${br(piso)} a ${mm(teto)}.`,
      troca: { layer_height: texto(nova) },
    });
  }

  /* ---------- suporte ---------- */
  const ligado = sim(f.enable_support), manual = /manual/.test(um(f.support_type) ?? "");
  const especial = num(f.support_interface_filament) > 0 || [f.filament_is_support].flat().some(sim) || [f.filament_type].flat().some(t => SOLUVEL.test(t ?? ""));
  if (!ligado) {
    const soltas = sem("enable_support").filter(x => x.medidas.solta >= 60);
    if (soltas.length) {
      const total = k => soltas.reduce((s, x) => s + x.medidas[k], 0), tipo = total("plana") > 0.6 * total("suspensa") ? "normal(auto)" : "tree(auto)";
      por({
        id: "suporte", desenho: "suporte", grau: "recomendada", titulo: "Evitar partes caídas",
        ganho: "O suporte segura as partes que seriam impressas no ar.",
        custo: "Gasta mais filamento e tempo, e você tira o suporte depois. Se as fotos do autor mostram a peça saindo bem sem ele, deixe como está.",
        motivo: `${nomes(soltas)} ${new Set(soltas.map(x => x.nome)).size > 1 ? "têm" : "tem"} partes no ar, e o suporte veio desligado.`,
        mostra: mostrar("solta", soltas, "Partes que ficam no ar"),
        troca: { enable_support: "1", support_type: tipo, support_style: "default", support_threshold_angle: "30", support_on_build_plate_only: "0", ...((num(f.support_top_z_distance) ?? 0.2) < 0.1 ? { support_top_z_distance: folga } : {}) },
      });
    }
  } else if (!especial) {
    const z = num(f.support_top_z_distance);
    if (z !== null && z < 0.1 && z < camada * 0.75) por({
      id: "folga", desenho: "folga", grau: "recomendada", titulo: "Suporte mais fácil de tirar",
      ganho: "Uma pequena folga ajuda o suporte a soltar sem arrancar pedaços da peça.",
      custo: "A parte de baixo pode ficar um pouco menos lisa.",
      motivo: "O suporte veio quase colado na peça e usa o mesmo material que ela.",
      mostra: mostrar("suspensa", pecas.filter(x => x.medidas.suspensa > 0), "Onde o suporte encosta na peça"), troca: { support_top_z_distance: folga },
    });
    const planas = pecas.filter(x => x.medidas.plana >= 150 && x.medidas.solta >= 150), vao = num(f.support_interface_spacing), topo = num(f.support_interface_top_layers);
    if (!manual && planas.length && vao !== null && (vao >= 0.35 || (topo !== null && topo < 2))) por({
      id: "interface", desenho: "interface", grau: "opcional", titulo: "Fundo mais liso",
      ganho: "A parte de baixo que encosta no suporte tende a sair menos marcada.",
      motivo: `${nomes(planas)} ${new Set(planas.map(x => x.nome)).size > 1 ? "têm" : "tem"} fundo plano sobre suporte, e o topo do suporte veio aberto.`,
      mostra: mostrar("plana", planas, "Fundo que encosta no suporte"),
      custo: "O suporte pode soltar com um pouco mais de força.",
      troca: { support_interface_spacing: texto(Math.min(vao, 0.2)), support_interface_top_layers: String(Math.max(topo ?? 3, 3)) },
    });
  }

  /* ---------- aderência ---------- */
  if (um(f.brim_type) === "no_brim" && !num(f.raft_layers)) {
    const finas = sem("brim_type").filter(({ medidas: m }) => m.altura >= 25 && (m.apoio < 100 || m.altura / Math.max(m.larguraApoio, 0.1) >= 5));
    if (finas.length) por({
      id: "aba", desenho: "aba", grau: "recomendada", titulo: "Peça mais firme na mesa",
      ganho: "Uma borda fina em volta da base ajuda a peça a não soltar no meio da impressão.",
      motivo: `${nomes(finas)} ${new Set(finas.map(x => x.nome)).size > 1 ? "são altas" : "é alta"} para o pouco apoio que ${new Set(finas.map(x => x.nome)).size > 1 ? "têm" : "tem"} na mesa.`,
      custo: "Você destaca a borda depois, e ela pode deixar uma pequena marca.", mostra: mostrar("aba", finas, "Onde entra a borda"), troca: { brim_type: "outer_only", brim_width: "5", brim_object_gap: "0.1" },
    });
  }
  return lista;
}
