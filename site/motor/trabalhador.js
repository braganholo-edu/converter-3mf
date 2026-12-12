// Roda o motor fora da tela, para a página nunca travar.
import { ErroDeProjeto, EscritorZip } from "./zip.js";
import { Esquema, importar } from "./perfis.js";
import { abrirProjeto, medir, resumo, geometriaPublica, converter, sugestoes } from "./projeto.js";

let esquema, projeto;
const pegarEsquema = () => esquema ??= fetch(new URL("./esquema.json", import.meta.url)).then(r => r.json()).then(j => new Esquema(j)).catch(e => { esquema = null; throw e; });

const acoes = {
  async importar({ arquivos }) { return importar(new Map(arquivos), await pegarEsquema()); },
  async abrir({ arquivo, detalhe }, avisar) {
    projeto = await abrirProjeto(arquivo);
    avisar({ resumo: await resumo(projeto) });
    await medir(projeto, (feitos, total) => avisar({ feitos, total }), detalhe);
    const malhas = projeto.malhas;
    projeto.malhas = null; // seguem para a tela, sem cópia
    avisar({ malhas }, [...new Set([...malhas.values()].flatMap(m => [m.pos.buffer, m.idx.buffer]))]);
    return geometriaPublica(projeto);
  },
  async sugerir({ impressoras, aceitas }) {
    const esq = await pegarEsquema();
    return impressoras.map(r => { try { return [r.name, sugestoes(projeto, r, esq, aceitas)]; } catch (e) { console.error(e); return [r.name, { sugestoes: [], jeitos: [] }]; } });
  },
  async converter({ impressoras, centralizar, aceitas, objetivo }, avisar) {
    const esq = await pegarEsquema(), prontos = [], nomes = new Set();
    for (const reg of impressoras) {
      avisar({ gerando: reg.name });
      try {
        const r = await converter(projeto, reg, esq, { centralizar, aceitas, objetivo });
        for (let i = 2, base = r.nome; nomes.has(r.nome.toLowerCase()); i++) r.nome = base.replace(/\.3mf$/, ` (${i}).3mf`);
        nomes.add(r.nome.toLowerCase());
        prontos.push(r);
        avisar({ pronto: reg.name, ...r });
      } catch (e) { avisar({ pronto: reg.name, erro: mensagem(e) }); }
    }
    if (prontos.length < 2) return null;
    const zip = new EscritorZip();
    for (const r of prontos) await zip.guardar(r.nome, r.blob);
    return zip.fechar("application/zip");
  },
};

function mensagem(e) {
  if (e instanceof ErroDeProjeto) return e.message;
  console.error(e);
  if (e?.name === "NotReadableError" || e?.name === "NotFoundError") return "O arquivo mudou de lugar ou foi alterado. Escolha-o de novo.";
  if (e instanceof RangeError) return "Faltou memória para este arquivo neste aparelho. Tente em um computador.";
  return "Não consegui ler este arquivo. Ele pode estar incompleto. Baixe de novo e tente outra vez.";
}

self.onmessage = async ({ data }) => {
  const { id, acao } = data;
  try { postMessage({ id, fim: await acoes[acao](data, (aviso, levar = []) => postMessage({ id, aviso }, levar)) }); }
  catch (e) { postMessage({ id, erro: mensagem(e) }); }
};
