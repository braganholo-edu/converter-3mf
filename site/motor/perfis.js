// Lê as impressoras pessoais da pasta do OrcaSlicer e resolve a herança.
import { ErroDeProjeto } from "./zip.js";

const PRIVADO = /host|api_?key|passw(or)?d|token|secret|access_code|serial_number|printer_agent|device_id|oauth|rfid|simplyprint|filament_sync|plugin_config/i;
const SEGREDO = /https?:\/\/[^\s"]+@|(?:password|passphrase|auth[_-]?token|access[_-]?(?:token|code)|api[_-]?key|secret|authorization)\s*[:=]\s*[^\s;]|\bM587\s|-----BEGIN [^-]*PRIVATE KEY-----|\/Users\/[^/]+\/|[A-Z]:[\\/]+Users[\\/]/i;
const ENUMERADOS = {
  host_type: new Set("prusalink prusaconnect octoprint duet ultimaker flashair astrobox repetier mks esp3d crealityprint obico flashforge simplyprint elegoolink 3dprinteros moonraker".split(" ")),
  bbl_use_printhost: new Set(["0", "1"]),
};

export class Esquema {
  constructor(j) {
    this.maquina = new Set(j.machine); this.processo = new Set(j.process); this.filamento = new Set(j.filament);
    this.padrao = j.defaults;
  }
  aceita(k, v) {
    if (ENUMERADOS[k]) return ENUMERADOS[k].has(String(v));
    if (k === "printer_agent") return typeof v === "string" && /^([a-z][a-z0-9_.-]{0,63})?$/.test(v);
    return this.maquina.has(k) && !PRIVADO.test(k);
  }
}
export const privado = k => PRIVADO.test(k);

const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function ler(arquivo) {
  // Algumas versões do Orca gravam uma linha de conferência depois do JSON.
  const t = (await arquivo.text()).replace(/^﻿/, "").replace(/\n#[^\n]*\s*$/, "");
  return JSON.parse(t);
}

const PRECISA = /^(?:OrcaSlicer\.conf|user\/[^/]+\/machine\/[^/]+\.json|(?:system\/)?[^/]+\.json|(?:system\/)?[^/]+\/machine\/.+\.json|(?:system\/)?[^/]+\/[^/]+_cover\.png)$/i;
export const interessa = caminho => PRECISA.test(caminho);

// arquivos: Map(caminho relativo à pasta do Orca → Blob)
export async function importar(arquivos, esquema) {
  const contas = new Set([...arquivos.keys()].map(c => c.match(/^user\/([^/]+)\/machine\/[^/]+\.json$/i)?.[1]).filter(Boolean));
  if (!contas.size) throw new ErroDeProjeto("Não encontrei impressoras nessa pasta. Escolha a pasta “OrcaSlicer”, que contém “user” e “system”.");
  let conta = null;
  if (arquivos.has("OrcaSlicer.conf")) conta = (await ler(arquivos.get("OrcaSlicer.conf"))).app?.preset_folder || null;
  if (!conta) conta = contas.has("default") ? "default" : contas.size === 1 ? [...contas][0] : null;
  if (!conta) throw new ErroDeProjeto("Há mais de uma conta nessa pasta e falta o arquivo OrcaSlicer.conf para saber qual usar.");

  const pessoais = new Map(), sistema = new Map();
  for (const [c, f] of arquivos) {
    if (!c.startsWith(`user/${conta}/machine/`) || !/^[^/]+\.json$/i.test(c.slice(`user/${conta}/machine/`.length))) continue;
    const d = await ler(f);
    if ((d.from ?? "user").toLowerCase() === "user") pessoais.set(d.name ?? c.split("/").at(-1).slice(0, -5), d);
  }
  if (!pessoais.size) throw new ErroDeProjeto("A conta ativa do Orca não tem impressoras personalizadas. Salve uma predefinição de impressora no Orca e tente de novo.");
  for (const base of ["", "system/"]) {
    for (const [c, f] of arquivos) {
      const m = c.startsWith(base) && c.slice(base.length).match(/^([^/]+)\.json$/i);
      if (!m) continue;
      let lista;
      try { lista = (await ler(f)).machine_list; } catch { continue; }
      for (const e of lista ?? []) {
        const alvo = `${base}${m[1]}/${e.sub_path}`;
        if (arquivos.has(alvo)) sistema.set(m[1] + "\0" + e.name, alvo);
      }
    }
  }

  const foto = async modelo => {
    const alvo = `/${modelo}_cover.png`.toLowerCase();
    const f = modelo && [...arquivos].find(([c]) => c.toLowerCase().endsWith(alvo))?.[1];
    if (!f || f.size > 500000) return null;
    let s = ""; for (const b of new Uint8Array(await f.arrayBuffer())) s += String.fromCharCode(b);
    return "data:image/png;base64," + btoa(s);
  };
  const linhas = [];
  for (const nome of [...pessoais.keys()].sort((a, b) => a.localeCompare(b, "pt-BR"))) {
    try {
      const item = await resolver(nome), imagem = await foto(item.fields.printer_model);
      linhas.push(imagem ? { ...item, image: imagem } : item);
    }
    catch (e) { linhas.push({ name: nome, error: e instanceof ErroDeProjeto ? e.message : "Perfil ilegível ou incompleto." }); }
  }
  return linhas;

  async function resolver(nome) {
    const vistos = new Set(), proprios = new Set();
    const expandir = async (dados, id, fornecedor) => {
      if (vistos.has(id)) throw new ErroDeProjeto("O perfil herda dele mesmo. Salve-o de novo no Orca.");
      vistos.add(id);
      let r = {};
      const pai = dados.inherits;
      if (pai) {
        if (!fornecedor && pessoais.has(pai)) r = await expandir(pessoais.get(pai), "u:" + pai, null);
        else {
          let op = [...sistema].filter(([k]) => k.endsWith("\0" + pai));
          const doMesmo = fornecedor && op.filter(([k]) => k === fornecedor + "\0" + pai);
          if (doMesmo?.length) op = doMesmo;
          if (op.length !== 1) throw new ErroDeProjeto(`Falta o perfil de fábrica “${pai}”.`);
          r = await expandir(await ler(arquivos.get(op[0][1])), op[0][1], op[0][0].split("\0")[0]);
        }
      }
      for (const [k, v] of Object.entries(dados)) if (esquema.aceita(k, v)) { r[k] = v; if (!fornecedor) proprios.add(k); }
      return r;
    };
    const maquina = { ...structuredClone(esquema.padrao), ...await expandir(pessoais.get(nome), "u:" + nome, null) };
    for (const [k, v] of Object.entries(maquina)) if (Array.isArray(esquema.padrao[k]) && typeof v === "string") maquina[k] = [v];
    if (Array.isArray(maquina.bed_exclude_area)) maquina.bed_exclude_area = maquina.bed_exclude_area.flatMap(g => g.split(","));
    maquina.printer_settings_id = nome;
    return compactar(maquina, pessoais.get(nome).inherits ?? "", proprios);
  }

  // Só diferenças portáteis em relação ao padrão. Notas, conexões e contas ficam de fora.
  function compactar(maquina, pai, proprios) {
    const fields = {};
    for (const [k, v] of Object.entries(maquina)) {
      if (k === "printer_notes" || !esquema.aceita(k, v) || igual(v, esquema.padrao[k])) continue;
      if ([v].flat().some(x => SEGREDO.test(String(x)))) throw new ErroDeProjeto(`O campo “${k}” parece conter senha ou dado pessoal. Remova-o no Orca e importe de novo.`);
      fields[k] = v;
    }
    return { name: nome(maquina), parent: pai, fields, overrides: [...proprios].filter(k => k !== "printer_notes").sort() };
  }
  function nome(m) { return m.printer_settings_id; }
}

export function restaurar(reg, esquema) {
  const campos = structuredClone(esquema.padrao);
  for (const [k, v] of Object.entries(reg.fields)) if (k !== "printer_notes" && esquema.aceita(k, v)) campos[k] = v;
  campos.printer_settings_id = reg.name;
  return { campos, proprios: reg.overrides.filter(k => k in campos), pai: reg.parent };
}
