"""Confere se arquivos convertidos têm a configuração da impressora igual à do Orca deste Mac.

Uso: python3 testes/conferir.py arquivo.3mf [outro.3mf ou .zip ...]
Só lê. Compara todos os campos da impressora e procura nomes antigos que o Orca
transformaria em configuração da impressora ao abrir o projeto.
"""
import json
import re
import sys
import zipfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(RAIZ / "mac"))
import sincronizar as s  # noqa: E402

ANTIGOS = re.compile(r"tool_change_gcode|thumbnail_size|extruder_clearance_max_radius|machine_switch_extruder_time|is_ixex|ixex_.*")


def conferir(nome, z, perfis):
    c = json.loads(z.read("Metadata/project_settings.config"))
    p = perfis.get(c.get("printer_settings_id"))
    if not p:
        print(f"?  {nome}: a impressora “{c.get('printer_settings_id')}” não está nas suas predefinições.")
        return False
    esperado = {**s.PADRAO, **p["fields"]}
    erros = [k for k, v in esperado.items() if k in s.MAQUINA and k != "printer_notes" and s.aceita(k, v) and c.get(k) != v]
    erros += [f"{k} (nome antigo)" for k in c if ANTIGOS.fullmatch(k)]
    print(f"{'✗' if erros else '✓'}  {nome}: {len(esperado)} campos da impressora, " + (f"diferentes: {', '.join(erros)}" if erros else "nenhum diferente"))
    return not erros


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    orca = s.pasta_em_uso()
    bases = [f for f in Path("/Applications").glob("*.app/Contents/Resources/profiles") if (f.parents[1] / "MacOS/OrcaSlicer").is_file()]
    perfis = {p["name"]: p for p in s.catalogo(orca, bases)[0]}
    print(f"Pasta do Orca: {orca.name}")
    certo = True
    for arq in map(Path, sys.argv[1:]):
        with zipfile.ZipFile(arq) as z:
            dentro = [n for n in z.namelist() if n.endswith(".3mf")]
            if not dentro:
                certo &= conferir(arq.name, z, perfis)
            for n in dentro:
                with z.open(n) as h, zipfile.ZipFile(h) as y:
                    certo &= conferir(n, y, perfis)
    sys.exit(not certo)


if __name__ == "__main__":
    main()
