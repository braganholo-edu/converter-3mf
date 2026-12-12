// Jeitos de imprimir: mais bonito, mais rápido ou mais resistente.
// Partem da configuração do autor, da impressora e da forma das peças. Mexem só no processo.
// As contas de tempo e filamento foram conferidas em 2026 fatiando 7 projetos no OrcaSlicer, com bico 0,4 e 0,6.
// efeito: [texto, sinal], com sinal 1 para melhor, -1 para pior e 0 para igual.
import { um, num, sim, br, texto, mm, trocar, contam } from "./sugestoes.js";
import { camadasPorAltura, aplicarCamadas, plastico } from "./forma.js";

const FRACO = /^(grid|line|rectilinear|alignedrectilinear|zigzag|lightning|2dlattice|crosszag|lateral-lattice)$/;
const passo = v => Math.round(v / 0.04) * 0.04;
const cinco = v => Math.max(5, Math.round(v * 20) * 5); // fração para porcentagem, de 5 em 5
const faixa = (a, b) => (cinco(a) === cinco(b) ? `cerca de ${cinco(a)}%` : `${cinco(a)} a ${cinco(b)}%`);
const plural = n => `${n} ${n === 1 ? "camada" : "camadas"}`;
const nomeCurto = n => `“${[...n].length > 32 ? [...n].slice(0, 30).join("") + "…" : n}”`;
const gramasDe = g => `${g < 10 ? br(g.toFixed(1)) : Math.round(g)} g`;
const maiuscula = s => s[0].toUpperCase() + s.slice(1);

// O Orca recusa camada variável nestes casos. Aí vale uma camada fina na peça toda.
function aceitaVariavel(p, f, pecas) {
  const ligado = sim(f.enable_support), arvore = /^tree/.test(um(f.support_type) ?? ""), organico = /^(default|organic|tree_organic)?$/.test(um(f.support_style) ?? "");
  if (ligado && arvore && organico) return false;
  if (sim(f.spiral_mode) || num(f.raft_layers)) return false;
  if (["layer_heights_profile.txt", "layer_config_ranges.xml"].some(n => p.zip.tem("Metadata/" + n))) return false;
  if (sim(f.enable_prime_tower) && [f.filament_colour].flat().length > 1 && p.placas.some(x => x.pecas.filter(y => y.imprimivel).length > 1)) return false;
  const alturas = new Map();
  for (const x of pecas) {
    const pr = p.ajustes.get(x.objeto)?.proprios;
    if (["layer_height", "enable_support", "support_type", "support_style", "raft_layers"].some(k => pr?.has(k))) return false;
    if (Math.abs((alturas.get(x.objeto) ?? x.medidas.altura) - x.medidas.altura) > 1e-3) return false;
    alturas.set(x.objeto, x.medidas.altura);
  }
  return true;
}

// Peças que dividem a mesma placa. Um objeto com cópias em duas placas une as duas.
function juntas(p, pecas) {
  const grupos = [];
  for (const placa of p.placas) {
    const novo = new Set(placa.pecas.filter(x => pecas.includes(x)));
    if (!novo.size) continue;
    const objetos = new Set([...novo].map(x => x.objeto));
    for (let i = grupos.length - 1; i >= 0; i--) if ([...grupos[i]].some(x => objetos.has(x.objeto))) for (const x of grupos.splice(i, 1)[0]) { novo.add(x); objetos.add(x.objeto); }
    grupos.push(novo);
  }
  return grupos.map(g => [...g]);
}

export function objetivos(p, f, campos, esq) {
  const camada = num(f.layer_height), bicos = [...new Set([campos.nozzle_diameter].flat().map(Number))], bico = bicos.length === 1 ? bicos[0] : null;
  const lista = [], pecas = contam(p), por = ({ extras = [], ...o }) => { const t = trocar(p, f, esq, o.troca); lista.push({ ...o, ...t, linhas: [...extras, ...t.linhas] }); };
  if (!camada || !bico || !pecas.length) return lista;
  const teto = Math.min(num(campos.max_layer_height) || Infinity, bico * 0.7), piso = Math.max(num(campos.min_layer_height) || 0, 0.08), primeira = num(f.initial_layer_print_height) || camada;
  const media = pega => { let s = 0, q = 0; for (const x of pecas) { const m = x.medidas.forma, k = m.lateral + m.deitada; s += pega(m, x) * k; q += k; } return q ? s / q : 0; };
  // Em peça de várias cores, cada camada traz trocas de cor. Mais camadas, mais purga e mais tempo.
  const cores = [f.filament_colour].flat().length > 1 && p.placas.some(x => { const l = x.pecas.filter(y => pecas.includes(y)).flatMap(y => y.formas); return l.some(y => y.pintada) || new Set(l.map(y => y.extrusor)).size > 1; });
  // Onde o autor fixou um valor só para uma peça, vale o dele.
  const propria = (x, k) => Boolean(p.ajustes.get(x.objeto)?.proprios?.has(k)), presas = pecas.filter(x => propria(x, "layer_height"));
  const solto = 1 - media((_, x) => (presas.includes(x) ? 1 : 0)), todasPresas = solto < 0.02;
  const avisoPresas = presas.length > 0 && `O autor fixou a altura de camada em ${presas.length === 1 ? "1 peça, que continua" : `${presas.length} peças, que continuam`} como ele fez.`;
  const curva = media(m => m.curva), porcento = cinco(curva);
  const comCurva = p.placas.flatMap((x, i) => x.pecas.flatMap((y, j) => (pecas.includes(y) && y.medidas.forma.curva > 0.03 ? [[i, j]] : [])));
  // Mantém a espessura do topo e do fundo quando a camada muda.
  const casca = nova => Object.fromEntries(["top_shell_layers", "bottom_shell_layers"].flatMap(k => {
    const n = num(f[k]);
    return n ? [[k, String(Math.max(Math.ceil(n * camada / nova - 0.05), Math.min(n, 3)))]] : [];
  }));

  /* ---------- mais bonito ---------- */
  {
    const troca = {}, extras = [], fina = +Math.max(passo(camada * 0.8 - 0.005), piso).toFixed(2), vale = !todasPresas && camada > bico * 0.3 + 1e-6 && fina < camada;
    let perfis = null, razao = 1, menor = camada;
    const grupos = vale ? juntas(p, pecas) : [];
    // Procura a camada mais fina que cabe em cerca de um terço a mais de tempo.
    if (vale) for (const q of [0.6, 0.65, 0.7, 0.75, 0.8]) {
      const h = +Math.max(camada * q, piso).toFixed(2), c = new Map(grupos.flatMap(g => { const a = camadasPorAltura(g.map(x => x.medidas.forma), { camada, fina: h }); return g.map(x => [x, aplicarCamadas(x.medidas.forma, a, { camada, primeira })]); }));
      razao = media((_, x) => c.get(x).razao); menor = h;
      perfis = c;
      if (razao <= 1.33) break;
    }
    const variavel = aceitaVariavel(p, f, pecas), pede = perfis && [...perfis.values()].some(c => c.afina) && curva > (variavel ? 0.03 : 0.1) && razao > 1.02;
    if (!pede) { perfis = null; razao = 1; }
    else if (!variavel) {
      perfis = null; razao = 1 + (camada / fina - 1) * solto; Object.assign(troca, { layer_height: texto(fina) }, casca(fina));
    } else {
      extras.push(["Altura de camada", mm(texto(camada)), `${br(texto(menor))} a ${mm(texto(camada))}`]);
      for (const k of ["top_shell", "bottom_shell"]) { const n = num(f[k + "_layers"]), e = num(f[k + "_thickness"]) ?? 0; if (n && n * camada > e) troca[k + "_thickness"] = texto(n * camada); }
    }
    const ate = (k, v) => { if (num(f[k]) > v) troca[k] = String(v); };
    ate("outer_wall_speed", 120); ate("outer_wall_acceleration", 3000);
    const freia = "outer_wall_speed" in troca || "outer_wall_acceleration" in troca;
    if (pede || freia) ate("top_surface_speed", 120);
    const tempo = pede ? faixa((razao - 1) * 0.9, (razao - 1) * (cores ? 1.5 : 1) + (freia ? 0.08 : 0.04)) : "até 5%";
    por({
      id: "bonito", titulo: "Mais bonito", troca, extras, tempo: `${maiuscula(tempo)} mais tempo`,
      perfis: perfis && pecas.map(x => [x.objeto, perfis.get(x)]).filter(([, c]) => c.afina).map(([o, c]) => [o, c.pontos]),
      efeito: { Acabamento: pede ? ["Melhor", 1] : ["Um pouco melhor", 1], Tempo: [`${maiuscula(tempo)} a mais`, -1], Filamento: pede && cores ? ["Mais, pelas trocas de cor", -1] : ["Quase igual", 0], Força: ["Parecida", 0] },
      resumo: pede ? "Camadas menos visíveis e parede de fora mais lisa." : "Parede de fora mais lisa.",
      ganhos: [
        perfis && `Nas curvas e inclinações a camada fica mais fina, até ${mm(texto(menor))}. Nas partes retas continua ${mm(texto(camada))}, para não perder tempo.`,
        pede && !perfis && `Camadas mais finas, de ${mm(texto(camada))} para ${mm(texto(fina))}. As curvas ficam mais suaves.`,
        vale && !pede && "Esta peça é quase toda reta. Afinar a camada só gastaria tempo, então ela continua igual.",
        freia && "A parede de fora é feita mais devagar, com menos tremor e marcas."].filter(Boolean),
      custos: ["Demora mais para imprimir.", pede && cores && "A peça tem várias cores. Com mais camadas há mais trocas de cor, e cada troca gasta filamento.", pede && avisoPresas].filter(Boolean),
      mostra: pede && { parte: "curva", legenda: perfis ? "Onde a camada fica mais fina" : "Onde você mais vai notar a diferença", quais: comCurva },
      quando: "Bom para enfeites, figuras e peças que ficam à mostra.", nada: todasPresas ? "O autor fixou a altura de camada em cada peça." : vale ? "A peça é quase toda reta e o autor já imprime a parede devagar." : "O autor já usa camada fina e parede devagar.",
    });
  }

  /* ---------- mais rápido ---------- */
  {
    const troca = {}, alta = +Math.min(passo(camada * 1.4), Math.floor(teto * 100 + 1e-6) / 100).toFixed(2), sobe = !todasPresas && alta > camada + 0.015;
    if (sobe) Object.assign(troca, { layer_height: texto(alta) }, casca(alta));
    const menos = (1 - camada / alta) * solto, tempo = sobe ? faixa(menos * (cores ? 0.9 : 0.6), menos * (cores ? 1.5 : 1.07)) : "";
    const baixa = pecas.filter(x => x.medidas.forma.relevo && x.medidas.forma.relevo < alta * 3).sort((a, b) => a.medidas.forma.relevo - b.medidas.forma.relevo)[0], relevo = baixa?.medidas.forma.relevo;
    const reta = curva < 0.1, cheia = curva >= 0.35;
    por({
      id: "rapido", titulo: "Mais rápido", troca, tempo: `${maiuscula(tempo || "0%")} menos tempo`,
      efeito: { Acabamento: reta && !relevo ? ["Quase igual", 0] : [cheia ? "Bem mais simples" : "Mais simples", -1], Tempo: [`${maiuscula(tempo || "0%")} a menos`, 1], Filamento: sobe && cores ? ["Menos, pelas trocas de cor", 1] : ["Quase igual", 0], Força: ["Parecida", 0] },
      resumo: reta ? "Boa escolha para esta peça, que é quase toda reta." : cheia ? "Menos camadas, mas esta peça tem muita curva e vai mostrar a diferença." : "Menos camadas para imprimir, com acabamento mais simples.",
      ganhos: sobe ? [`Camadas mais altas, de ${mm(texto(camada))} para ${mm(texto(alta))}. A peça fica pronta com menos passadas.`, cores && "A peça tem várias cores. Com menos camadas há menos trocas de cor, e cada troca gasta filamento."].filter(Boolean) : [],
      custos: [
        reta ? "Em parede reta a diferença quase não aparece." : `Cerca de ${porcento}% da superfície tem curva ou inclinação. É ali que os degraus ficam ${cheia ? "bem " : ""}mais visíveis.`,
        relevo && `${nomeCurto(baixa.nome)} tem relevo baixo, de ${mm(texto(relevo))}, como letra ou desenho. Ele fica com só ${plural(Math.max(1, Math.round(relevo / alta)))} e pode perder definição.`, sobe && avisoPresas].filter(Boolean),
      mostra: sobe && !reta && { parte: "curva", legenda: "Onde os degraus ficam mais visíveis", quais: comCurva },
      quando: "Bom para testes, protótipos e peças escondidas.", nada: todasPresas ? "O autor fixou a altura de camada em cada peça." : "O autor já usa a camada mais alta que vale a pena no seu bico.",
    });
  }

  /* ---------- mais resistente ---------- */
  {
    const troca = {}, linha = num(f.inner_wall_line_width) || num(f.line_width) || bico * 1.1, voltas = num(f.wall_loops), alvo = Math.ceil(1.6 / linha - 0.1);
    const enche = num(String(um(f.sparse_infill_density) ?? "").replace("%", "")), vaso = sim(f.spiral_mode);
    const ganhos = [];
    if (!vaso && voltas !== null && voltas < alvo) { troca.wall_loops = String(alvo); ganhos.push(`Parede mais grossa, de ${voltas} para ${alvo} voltas. É o que mais ajuda na força.`); }
    if (!vaso && enche !== null && enche < 25) { troca.sparse_infill_density = "25%"; ganhos.push(`Mais preenchimento por dentro, de ${enche}% para 25%.`); }
    if (ganhos.length && FRACO.test(um(f.sparse_infill_pattern) ?? "")) { troca.sparse_infill_pattern = "gyroid"; ganhos.push("Preenchimento em ondas, que segura força de todos os lados."); }
    if (ganhos.length) for (const [k, v] of [["top_shell_layers", 5], ["bottom_shell_layers", 4]]) if (num(f[k]) !== null && num(f[k]) < v) troca[k] = String(v);
    // Peso das peças com a configuração do autor e com a nova. Suporte e purga ficam de fora.
    const peso = nova => pecas.reduce((s, x) => { const c = { ...f }; if (nova) for (const [k, v] of Object.entries(troca)) if (!propria(x, k)) c[k] = v; return s + plastico(x.medidas.forma, {
      parede: (num(c.wall_loops) ?? 2) * linha, casca: camada * ((num(c.top_shell_layers) ?? 4) + (num(c.bottom_shell_layers) ?? 3)) / 2, densidade: Math.min(1, (num(String(um(c.sparse_infill_density) ?? "15").replace("%", "")) ?? 15) / 100),
    }) * (num([f.filament_density].flat()[(x.formas[0]?.extrusor ?? 1) - 1]) || 1.24) / 1000; }, 0);
    const antes = peso(false), mais = Math.max(0, peso(true) - antes), fracao = antes ? mais / antes : 0;
    // Em peça de parede fina o miolo já é quase todo parede, e a conta vira um máximo.
    const fininha = media(m => (m.volume ? (m.lateral * (voltas ?? 2) * linha + m.deitada * camada * 4) / m.volume : 1)) > 0.7;
    const gramas = mais < 1 ? "Menos de 1 g a mais" : `${fininha ? "Até" : "Cerca de"} ${mais < 10 ? Math.round(mais) : Math.round(mais / 5) * 5} g a mais`, tempo = `Até ${cinco(fracao * 0.95)}%`;
    por({
      id: "resistente", titulo: "Mais resistente", troca, tempo: `${tempo} mais tempo`,
      efeito: { Acabamento: ["Parecido", 0], Tempo: [`${tempo} a mais`, -1], Filamento: [gramas, -1], Força: fininha ? ["Um pouco maior", 1] : ["Maior", 1] },
      resumo: fininha ? "Nesta peça de partes finas o ganho é menor, porque quase tudo já é parede." : "Parede mais grossa e mais material por dentro.", ganhos,
      custos: [`Gasta mais filamento: as peças vão de uns ${gramasDe(antes)} para uns ${gramasDe(antes + mais)}, sem contar suporte${cores ? " e trocas de cor" : ""}${p.total > 1 ? ", somando todas as placas" : ""}.`, "Demora mais e a peça fica mais pesada."],
      quando: "Bom para suportes, ganchos e peças que fazem força.", nada: vaso ? "Este projeto usa o modo vaso, que tem uma parede só." : "O autor já usa parede grossa e bastante preenchimento.",
    });
  }
  return lista;
}
