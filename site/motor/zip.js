// Leitura e escrita de ZIP sobre Blob. O que não muda é copiado ainda
// comprimido, por referência: nada do arquivo original passa pela memória.
export class ErroDeProjeto extends Error {}

const MAX32 = 0xffffffff;
const texto = new TextDecoder("utf-8");
const bytesDe = new TextEncoder();

const TABELA = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes, anterior = 0) {
  let c = ~anterior;
  for (let i = 0; i < bytes.length; i++) c = TABELA[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}

async function visao(blob) {
  return new DataView(await blob.arrayBuffer());
}

export class LeitorZip {
  static async abrir(blob) {
    const zip = new LeitorZip();
    zip.blob = blob;
    zip.entradas = new Map();
    const base = Math.max(0, blob.size - 65557);
    const cauda = await visao(blob.slice(base));
    let fim = -1;
    for (let i = cauda.byteLength - 22; i >= 0; i--) {
      if (cauda.getUint32(i, true) === 0x06054b50) { fim = i; break; }
    }
    if (fim < 0) throw new ErroDeProjeto("O arquivo não é um 3MF válido ou o download ficou incompleto.");
    let total = cauda.getUint16(fim + 10, true);
    let tamanho = cauda.getUint32(fim + 12, true);
    let inicio = cauda.getUint32(fim + 16, true);
    if (total === 0xffff || tamanho === MAX32 || inicio === MAX32) {
      const local = base + fim - 20;
      const loc = local >= 0 ? await visao(blob.slice(local, local + 20)) : null;
      if (!loc || loc.getUint32(0, true) !== 0x07064b50) throw new ErroDeProjeto("O índice do 3MF está danificado.");
      const pos = Number(loc.getBigUint64(8, true));
      const z64 = await visao(blob.slice(pos, pos + 56));
      total = Number(z64.getBigUint64(32, true));
      tamanho = Number(z64.getBigUint64(40, true));
      inicio = Number(z64.getBigUint64(48, true));
    }
    const dir = await visao(blob.slice(inicio, inicio + tamanho));
    let p = 0;
    for (let n = 0; n < total; n++) {
      if (p + 46 > dir.byteLength || dir.getUint32(p, true) !== 0x02014b50) throw new ErroDeProjeto("O índice do 3MF está danificado.");
      const nNome = dir.getUint16(p + 28, true), nExtra = dir.getUint16(p + 30, true), nNota = dir.getUint16(p + 32, true);
      const nomeBytes = new Uint8Array(dir.buffer, p + 46, nNome).slice();
      const e = {
        nome: texto.decode(nomeBytes).replaceAll("\\", "/"), nomeBytes,
        flags: dir.getUint16(p + 8, true), metodo: dir.getUint16(p + 10, true),
        hora: dir.getUint32(p + 12, true), crc: dir.getUint32(p + 16, true),
        comprimido: dir.getUint32(p + 20, true), tamanho: dir.getUint32(p + 24, true),
        atributos: dir.getUint32(p + 38, true), posicao: dir.getUint32(p + 42, true),
      };
      for (let x = p + 46 + nNome, limite = x + nExtra; x + 4 <= limite;) {
        const id = dir.getUint16(x, true), len = dir.getUint16(x + 2, true);
        if (id === 1) {
          let q = x + 4;
          for (const campo of ["tamanho", "comprimido", "posicao"]) {
            if (e[campo] === MAX32) { e[campo] = Number(dir.getBigUint64(q, true)); q += 8; }
          }
        }
        x += 4 + len;
      }
      if (zip.entradas.has(e.nome)) throw new ErroDeProjeto("O arquivo contém entradas 3MF duplicadas.");
      if (e.flags & 1) throw new ErroDeProjeto("O arquivo está protegido por senha.");
      if (e.metodo !== 0 && e.metodo !== 8) throw new ErroDeProjeto("O 3MF usa uma compressão que este conversor não lê.");
      zip.entradas.set(e.nome, e);
      p += 46 + nNome + nExtra + nNota;
    }
    return zip;
  }

  tem(nome) { return this.entradas.has(nome); }

  async bruto(e) {
    const c = await visao(this.blob.slice(e.posicao, e.posicao + 30));
    if (c.byteLength < 30 || c.getUint32(0, true) !== 0x04034b50) throw new ErroDeProjeto("O conteúdo do 3MF está danificado.");
    const ini = e.posicao + 30 + c.getUint16(26, true) + c.getUint16(28, true);
    const pedaco = this.blob.slice(ini, ini + e.comprimido);
    if (pedaco.size !== e.comprimido) throw new ErroDeProjeto("O arquivo não é um 3MF válido ou o download ficou incompleto.");
    return pedaco;
  }

  async fluxo(nome) {
    const e = this.entradas.get(nome);
    if (!e) throw new ErroDeProjeto("O projeto referencia uma peça que não está no arquivo.");
    const s = (await this.bruto(e)).stream();
    return e.metodo === 8 ? s.pipeThrough(new DecompressionStream("deflate-raw")) : s;
  }

  async bytes(nome) {
    const b = new Uint8Array(await new Response(await this.fluxo(nome)).arrayBuffer());
    if (crc32(b) !== this.entradas.get(nome).crc) throw new ErroDeProjeto("O conteúdo do 3MF está danificado.");
    return b;
  }

  async texto(nome) { return texto.decode(await this.bytes(nome)); }
}

export class EscritorZip {
  constructor() { this.partes = []; this.central = []; this.pos = 0; }

  #incluir(m, dados) {
    if (this.pos > MAX32 - dados.size - 1e6) throw new ErroDeProjeto("O resultado passaria de 4 GB.");
    const cab = new DataView(new ArrayBuffer(30));
    const comuns = (v, o) => {
      v.setUint16(o, m.flags & ~8, true); v.setUint16(o + 2, m.metodo, true);
      v.setUint32(o + 4, m.hora, true); v.setUint32(o + 8, m.crc, true);
      v.setUint32(o + 12, dados.size, true); v.setUint32(o + 16, m.tamanho, true);
      v.setUint16(o + 20, m.nomeBytes.length, true);
    };
    cab.setUint32(0, 0x04034b50, true); cab.setUint16(4, 20, true); comuns(cab, 6);
    const dir = new DataView(new ArrayBuffer(46));
    dir.setUint32(0, 0x02014b50, true); dir.setUint16(4, 20, true); dir.setUint16(6, 20, true); comuns(dir, 8);
    dir.setUint32(38, m.atributos ?? 0, true); dir.setUint32(42, this.pos, true);
    this.partes.push(cab.buffer, m.nomeBytes, dados);
    this.central.push(dir.buffer, m.nomeBytes);
    this.pos += 30 + m.nomeBytes.length + dados.size;
  }

  async copiar(leitor, e) { this.#incluir(e, await leitor.bruto(e)); }

  async gravar(nome, conteudo, modelo) {
    const bytes = typeof conteudo === "string" ? bytesDe.encode(conteudo) : conteudo;
    const comprimido = await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"))).blob();
    this.#incluir({
      nomeBytes: modelo?.nomeBytes ?? bytesDe.encode(nome), flags: modelo?.flags ?? 0x800, metodo: 8,
      hora: modelo?.hora ?? 0x00210000, crc: crc32(bytes), tamanho: bytes.length, atributos: modelo?.atributos,
    }, comprimido);
  }

  // Passa um fluxo já transformado para o arquivo, sem guardá-lo inteiro.
  async gravarFluxo(fluxo, modelo) {
    let crc = 0, tamanho = 0;
    const medidor = new TransformStream({
      transform(b, c) { crc = crc32(b, crc); tamanho += b.length; c.enqueue(b); },
    });
    const comprimido = await new Response(fluxo.pipeThrough(medidor).pipeThrough(new CompressionStream("deflate-raw"))).blob();
    this.#incluir({ ...modelo, metodo: 8, crc, tamanho }, comprimido);
  }

  // Guarda um Blob pronto, sem compressão (um 3MF já é comprimido).
  async guardar(nome, blob) {
    let crc = 0;
    const leitor = blob.stream().getReader();
    for (let r; !(r = await leitor.read()).done;) crc = crc32(r.value, crc);
    this.#incluir({ nomeBytes: bytesDe.encode(nome), flags: 0x800, metodo: 0, hora: 0x00210000, crc, tamanho: blob.size }, blob);
  }

  fechar(tipo) {
    const n = this.central.length / 2;
    if (n > 0xfffe) throw new ErroDeProjeto("O 3MF tem arquivos demais.");
    const tam = this.central.reduce((s, b) => s + b.byteLength, 0);
    const fim = new DataView(new ArrayBuffer(22));
    fim.setUint32(0, 0x06054b50, true); fim.setUint16(8, n, true); fim.setUint16(10, n, true);
    fim.setUint32(12, tam, true); fim.setUint32(16, this.pos, true);
    return new Blob([...this.partes, ...this.central, fim.buffer], { type: tipo });
  }
}
