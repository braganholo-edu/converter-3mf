"""Lê as impressoras do OrcaSlicer deste Mac e envia ao Converter 3MF.

Só lê a pasta do Orca. Senhas, conexões e notas ficam de fora.
"""
import argparse
import base64
import hashlib
import json
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

AQUI = Path(__file__).resolve().parent
ESQ = json.loads((AQUI.parent / "site/motor/esquema.json").read_text(encoding="utf-8"))
MAQUINA, PADRAO = set(ESQ["machine"]), ESQ["defaults"]
PRIVADO = re.compile(r"host|api_?key|passw(or)?d|token|secret|access_code|serial_number|printer_agent|device_id|oauth|rfid|simplyprint|filament_sync|plugin_config", re.I)
SEGREDO = re.compile(r"""https?://[^\s"]+@|(?:password|passphrase|auth[_-]?token|access[_-]?(?:token|code)|api[_-]?key|secret|authorization)\s*[:=]\s*[^\s;]|\bM587\s|-----BEGIN [^-]*PRIVATE KEY-----|/Users/[^/]+/|[A-Z]:[\\/]+Users[\\/]""", re.I)
ENUMERADOS = {
    "host_type": set("prusalink prusaconnect octoprint duet ultimaker flashair astrobox repetier mks esp3d crealityprint obico flashforge simplyprint elegoolink 3dprinteros moonraker".split()),
    "bbl_use_printhost": {"0", "1"},
}


class Falha(Exception):
    pass


def ler(arquivo):
    texto = arquivo.read_text(encoding="utf-8-sig")
    return json.loads(re.sub(r"\n#[^\n]*\s*$", "", texto))


def aceita(k, v):
    if k in ENUMERADOS:
        return str(v) in ENUMERADOS[k]
    if k == "printer_agent":
        return isinstance(v, str) and bool(re.fullmatch(r"([a-z][a-z0-9_.-]{0,63})?", v))
    return k in MAQUINA and not PRIVADO.search(k)


def pasta_em_uso():
    """A pasta escolhida em ~/.converter-3mf (linha 2) ou, sem escolha, a do Orca usado por último. Versões modificadas costumam ter
    uma pasta própria, como "OrcaSlicer Teste", e a pasta padrão fica parada no tempo."""
    try:
        fixa = Path((Path.home() / ".converter-3mf").read_text().splitlines()[1]).expanduser()
        if (fixa / "OrcaSlicer.conf").is_file():
            return fixa
        raise Falha(f"A pasta do Orca escolhida não existe mais: {fixa}")
    except (OSError, IndexError):
        pass
    achadas = []
    for d in (Path.home() / "Library/Application Support").glob("OrcaSlicer*"):
        conf = d / "OrcaSlicer.conf"
        if conf.is_file() and any(d.glob("user/*/machine/*.json")):
            achadas.append((max([conf.stat().st_mtime, *(f.stat().st_mtime for f in d.glob("log/debug*"))]), d))
    if not achadas:
        raise Falha("Não encontrei impressoras do OrcaSlicer neste Mac.")
    return max(achadas)[1]


def catalogo(orca, bases):
    conta = None
    if (orca / "OrcaSlicer.conf").is_file():
        conta = ler(orca / "OrcaSlicer.conf").get("app", {}).get("preset_folder")
    pessoais = {}
    for f in sorted((orca / "user" / (conta or "default") / "machine").glob("*.json")):
        d = ler(f)
        if d.get("from", "user").lower() == "user":
            pessoais[d.get("name", f.stem)] = d
    if not pessoais:
        raise Falha(f"Nenhuma impressora personalizada em {orca}.")
    sistema = {}
    for raiz in [*bases, orca / "system"]:
        for f in raiz.glob("*.json"):
            try:
                lista = ler(f).get("machine_list", [])
            except (ValueError, AttributeError):
                continue
            for e in lista:
                alvo = raiz / f.stem / e["sub_path"]
                if alvo.is_file():
                    sistema[f.stem, e["name"]] = alvo

    def foto(modelo):
        """Foto do modelo que acompanha o próprio OrcaSlicer."""
        if not modelo or "/" in modelo:
            return None
        for raiz in [*bases, orca / "system"]:
            for f in raiz.glob("*/*_cover.png"):
                if f.name.lower() == f"{modelo}_cover.png".lower() and f.stat().st_size < 500_000:
                    return "data:image/png;base64," + base64.b64encode(f.read_bytes()).decode()
        return None

    def resolver(nome):
        vistos, proprios = set(), set()

        def expandir(dados, chave, fornecedor):
            if chave in vistos:
                raise Falha("o perfil herda dele mesmo")
            vistos.add(chave)
            r, pai = {}, dados.get("inherits")
            if pai and fornecedor is None and pai in pessoais:
                r = expandir(pessoais[pai], ("u", pai), None)
            elif pai:
                op = [(v, f) for (v, n), f in sistema.items() if n == pai]
                op = [x for x in op if x[0] == fornecedor] or op
                if len(op) != 1:
                    raise Falha(f"falta o perfil de fábrica “{pai}”")
                r = expandir(ler(op[0][1]), op[0][1], op[0][0])
            for k, v in dados.items():
                if aceita(k, v):
                    r[k] = v
                    if fornecedor is None:
                        proprios.add(k)
            return r

        m = {**PADRAO, **expandir(pessoais[nome], ("u", nome), None)}
        for k, v in m.items():
            if isinstance(PADRAO.get(k), list) and isinstance(v, str):
                m[k] = [v]
        m["bed_exclude_area"] = [p for g in m["bed_exclude_area"] for p in g.split(",")]
        m["printer_settings_id"] = nome
        campos = {k: v for k, v in m.items() if k != "printer_notes" and aceita(k, v) and v != PADRAO.get(k)}
        for k, v in campos.items():
            if any(SEGREDO.search(str(x)) for x in (v if isinstance(v, list) else [v])):
                raise Falha(f"o campo “{k}” parece conter senha ou dado pessoal")
        item = dict(name=nome, parent=pessoais[nome].get("inherits", ""), fields=campos,
                    overrides=sorted(proprios - {"printer_notes"}))
        imagem = foto(m.get("printer_model"))
        return {**item, "image": imagem} if imagem else item

    bons, ruins = [], []
    for nome in sorted(pessoais, key=str.casefold):
        try:
            bons.append(resolver(nome))
        except (Falha, OSError, ValueError, KeyError, TypeError, AttributeError) as e:
            ruins.append((nome, str(e) if isinstance(e, Falha) else "perfil ilegível"))
    return bons, ruins


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--servidor", default="http://127.0.0.1:8090")
    p.add_argument("--orca", type=Path, help="pasta de dados do Orca; sem isto, usa a do Orca aberto por último")
    p.add_argument("--mostrar", action="store_true", help="imprime o catálogo em vez de enviar")
    p.add_argument("--se-mudou", type=Path, metavar="ARQUIVO", help="só envia quando a lista mudou desde o último envio")
    a = p.parse_args()
    orca = a.orca or pasta_em_uso()
    bases = [f for d in (Path("/Applications"), Path.home() / "Applications") for f in sorted(d.glob("*.app/Contents/Resources/profiles"))
             if (f.parents[1] / "MacOS/OrcaSlicer").is_file()]
    bons, ruins = catalogo(orca, bases)
    if ruins and a.se_mudou:  # o Orca pode estar no meio da gravação
        time.sleep(8)
        bons, ruins = catalogo(orca, bases)
    dados = dict(version=3, profiles=bons)
    marca = hashlib.sha256((a.servidor + json.dumps(dados, sort_keys=True)).encode()).hexdigest()
    if a.se_mudou and a.se_mudou.is_file() and a.se_mudou.read_text() == marca:
        return
    if a.mostrar:
        print(json.dumps(dados, ensure_ascii=False))
        return
    print(f"Pasta do Orca: {orca.name}")
    for r in bons:
        print("  ✓", r["name"])
    for nome, motivo in ruins:
        print("  ✗", nome, "—", motivo)
    if not bons:
        raise Falha("Nenhuma impressora pôde ser lida. A lista do servidor não foi alterada.")
    url = a.servidor.rstrip("/")
    if "://" not in url:
        url = "http://" + url
    pedido = urllib.request.Request(url + "/api/catalogo", json.dumps(dados).encode(), method="PUT",
                                    headers={"Content-Type": "application/json", "X-Conversor": "1"})
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(pedido, timeout=15) as r:
            n = json.load(r)["impressoras"]
    except urllib.error.HTTPError as e:
        raise Falha(f"O servidor recusou a lista (código {e.code}).") from None
    except OSError:
        raise Falha(f"Não alcancei o conversor em {url}. Ele está ligado e na mesma rede?") from None
    if a.se_mudou:
        a.se_mudou.write_text(marca)
    print(f"\n{n} impressoras atualizadas em {url}")


if __name__ == "__main__":
    try:
        main()
    except Falha as e:
        sys.exit(f"\n{e}")
    except (OSError, ValueError):
        sys.exit("\nNão consegui ler a pasta do OrcaSlicer.")
