"""Confere o servidor e o leitor de impressoras com dados fictícios.

Uso: python3 -B testes/testar.py
"""
import json
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ / "mac"))
from sincronizar import catalogo  # noqa: E402

bons, ruins = catalogo(RAIZ / "testes/exemplo/configuracao", [])
assert [b["name"] for b in bons] == ["Oficina A", "Oficina B"] and not ruins
assert bons[1]["fields"]["nozzle_diameter"] == ["0.6"] and bons[0]["parent"] == "Mesa didática"

PORTA = 18090
BASE = f"http://127.0.0.1:{PORTA}"


def pedir(caminho, corpo=None, **cab):
    p = urllib.request.Request(BASE + caminho, corpo, {k.replace("_", "-"): v for k, v in cab.items()}, method="PUT" if corpo is not None else "GET")
    try:
        with urllib.request.urlopen(p, timeout=5) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


with tempfile.TemporaryDirectory() as tmp:
    s = subprocess.Popen([sys.executable, "-IB", str(RAIZ / "servidor.py"), "--porta", str(PORTA), "--dados", tmp], stdout=subprocess.DEVNULL)
    try:
        for _ in range(50):
            try:
                pedir("/")
                break
            except OSError:
                time.sleep(.1)
        cat = {"version": 3, "profiles": bons}
        assert json.loads(pedir("/api/catalogo")[1]) == {"version": 3, "profiles": []}
        assert pedir("/api/catalogo", json.dumps(cat).encode())[0] == 403, "sem o cabeçalho"
        assert pedir("/api/catalogo", json.dumps(cat).encode(), X_Conversor="1", Origin="http://exemplo.com")[0] == 403
        assert pedir("/api/catalogo", json.dumps(cat).encode(), X_Conversor="1")[0] == 200
        assert json.loads(pedir("/api/catalogo")[1]) == cat
        ruim = json.loads(json.dumps(cat))
        ruim["profiles"][0]["fields"]["printhost_apikey"] = "x"
        assert pedir("/api/catalogo", json.dumps(ruim).encode(), X_Conversor="1")[0] == 400, "campo privado"
        assert pedir("/api/catalogo", b"[]", X_Conversor="1")[0] == 400
        assert json.loads(pedir("/api/catalogo")[1]) == cat, "pedido recusado não altera a lista"
        for c in ("/servidor.py", "/../servidor.py", "/%2e%2e/servidor.py", "/motor/"):
            assert pedir(c)[0] == 404, c
        assert pedir("/", Host="exemplo.com")[0] == 403
        assert pedir("/motor/trabalhador.js")[0] == 200
    finally:
        s.terminate()
        s.wait()
print("OK · servidor, proteções e leitura das impressoras")
