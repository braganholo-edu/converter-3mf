#!/usr/bin/env python3
"""Servidor do Converter 3MF: entrega o site e guarda a lista de impressoras.

Os projetos 3MF nunca chegam aqui. A conversão acontece no navegador.
Usa somente a biblioteca padrão do Python 3.9 ou mais novo.
"""
import argparse
import base64
import binascii
import ipaddress
import json
import os
import re
import socket
import sys
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from socketserver import TCPServer
from urllib.parse import unquote, urlsplit

AQUI = Path(__file__).resolve().parent
SITE = AQUI / "site"
LIMITE = 8 * 1024 * 1024
TRAVA = threading.Lock()
PUBLICOS = {"/" + f.relative_to(SITE).as_posix() for f in SITE.rglob("*")
            if f.is_file() and not f.is_symlink() and not any(p.startswith(".") for p in f.relative_to(SITE).parts)}
ESQUEMA = json.loads((SITE / "motor/esquema.json").read_text(encoding="utf-8"))
PRIVADO = re.compile(r"host|api_?key|passw(or)?d|token|secret|access_code|serial_number|printer_agent|device_id|oauth|rfid|simplyprint|filament_sync|plugin_config", re.I)
CAMPOS = {c for c in ESQUEMA["machine"] if not PRIVADO.search(c)} | {"host_type", "bbl_use_printhost", "printer_agent"}


def validar(dados):
    """Aceita só o formato do catálogo e campos conhecidos de impressora."""
    if not isinstance(dados, dict) or dados.get("version") != 3 or not isinstance(dados.get("profiles"), list):
        raise ValueError("formato")
    if len(dados["profiles"]) > 200:
        raise ValueError("quantidade")
    saida, nomes = [], set()
    for p in dados["profiles"]:
        nome, pai, campos, proprios = p["name"], p["parent"], p["fields"], p["overrides"]
        if not (isinstance(nome, str) and 0 < len(nome) <= 200 and isinstance(pai, str) and len(pai) <= 200
                and isinstance(campos, dict) and isinstance(proprios, list)) or nome in nomes:
            raise ValueError("perfil")
        for chave, valor in campos.items():
            if chave not in CAMPOS or chave == "printer_notes":
                raise ValueError("campo")
            if not all(isinstance(v, str) for v in (valor if isinstance(valor, list) else [valor])):
                raise ValueError("valor")
        if not all(isinstance(k, str) and k in CAMPOS for k in proprios):
            raise ValueError("campo")
        nomes.add(nome)
        item = {"name": nome, "parent": pai, "fields": campos, "overrides": proprios}
        if p.get("image") is not None:
            item["image"] = foto(p["image"])
        saida.append(item)
    return {"version": 3, "profiles": saida}


def foto(valor):
    """Foto da impressora: PNG pequeno em data URL, nada além disso."""
    inicio = "data:image/png;base64,"
    if not isinstance(valor, str) or not valor.startswith(inicio) or len(valor) > 700_000:
        raise ValueError("foto")
    try:
        bruto = base64.b64decode(valor[len(inicio):], validate=True)
    except binascii.Error:
        raise ValueError("foto") from None
    if not bruto.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError("foto")
    return valor


def gravar(arquivo, dados):
    """Troca o arquivo de uma vez e guarda a versão anterior."""
    arquivo.parent.mkdir(parents=True, exist_ok=True)
    with TRAVA:
        fd, temp = tempfile.mkstemp(dir=arquivo.parent, prefix=".catalogo-")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(dados, f, ensure_ascii=False, indent=1)
                f.flush()
                os.fsync(f.fileno())
            if arquivo.exists():
                os.replace(arquivo, arquivo.with_name("catalogo.anterior.json"))
            os.replace(temp, arquivo)
        except BaseException:
            Path(temp).unlink(missing_ok=True)
            raise


def host_local(cabecalho):
    """Só responde por IP, nome simples ou .local. Barra sites externos que
    tentem alcançar o servidor por um domínio apontado para a rede de casa."""
    host = re.sub(r":\d+$", "", cabecalho or "").strip("[]").lower().rstrip(".")
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        return bool(re.fullmatch(r"[a-z0-9-]+(\.(local|lan|home|home\.arpa|localhost))?", host))


class Pedido(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    timeout = 60
    server_version = "Conversor3MF"
    sys_version = ""
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript; charset=utf-8",
                      ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml",
                      ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8"}

    def __init__(self, *a, catalogo, leitura, **k):
        self.catalogo, self.leitura = catalogo, leitura
        super().__init__(*a, directory=str(SITE), **k)

    def log_message(self, formato, *args):
        pass

    def responder(self, codigo, dados):
        corpo = json.dumps(dados, ensure_ascii=False).encode()
        self.send_response(codigo)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(corpo)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(corpo)

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def send_head(self):
        if not host_local(self.headers.get("Host")):
            self.responder(403, {"erro": "endereço não permitido"})
            return None
        caminho = unquote(urlsplit(self.path).path)
        if caminho == "/api/catalogo":
            try:
                self.responder(200, json.loads(self.catalogo.read_text(encoding="utf-8")))
            except FileNotFoundError:
                self.responder(200, {"version": 3, "profiles": []})
            except (OSError, ValueError):
                self.responder(500, {"erro": "catálogo ilegível"})
            return None
        self.path = "/index.html" if caminho == "/" else urlsplit(self.path).path
        if caminho != "/" and caminho not in PUBLICOS:
            self.responder(404, {"erro": "não encontrado"})
            return None
        return super().send_head()

    def do_PUT(self):
        self.close_connection = True  # o corpo pode não ter sido lido
        origem = self.headers.get("Origin")
        if (urlsplit(self.path).path != "/api/catalogo" or not host_local(self.headers.get("Host"))
                or self.headers.get("X-Conversor") != "1"
                or (origem and urlsplit(origem).netloc != self.headers.get("Host"))):
            return self.responder(403, {"erro": "pedido não permitido"})
        if self.leitura:
            return self.responder(403, {"erro": "servidor em somente leitura"})
        try:
            tamanho = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return self.responder(411, {"erro": "tamanho ausente"})
        if not 0 < tamanho <= LIMITE:
            return self.responder(413, {"erro": "catálogo grande demais"})
        try:
            dados = validar(json.loads(self.rfile.read(tamanho)))
        except (ValueError, KeyError, TypeError, RecursionError):
            return self.responder(400, {"erro": "catálogo inválido"})
        try:
            gravar(self.catalogo, dados)
        except OSError:
            return self.responder(500, {"erro": "sem permissão ou espaço para gravar"})
        self.responder(200, {"impressoras": len(dados["profiles"])})


class Servidor(ThreadingHTTPServer):
    daemon_threads = True

    def server_bind(self):
        if sys.platform == "linux":  # IP_FREEBIND: aceita um endereço que a placa ainda vai receber
            self.socket.setsockopt(socket.SOL_IP, 15, 1)
        TCPServer.server_bind(self)  # sem a consulta de nome que o HTTPServer faz, que pode demorar
        self.server_name, self.server_port = self.server_address[:2]


def main():
    p = argparse.ArgumentParser(description="Converter 3MF")
    p.add_argument("--endereco", default="127.0.0.1", help="0.0.0.0 atende a rede de casa")
    p.add_argument("--porta", type=int, default=8090)
    p.add_argument("--dados", type=Path, default=Path(os.environ.get("STATE_DIRECTORY", AQUI / "dados")))
    p.add_argument("--somente-leitura", action="store_true", help="não aceita mudanças na lista de impressoras")
    p.add_argument("--tambem", metavar="IP:PORTA", help="atende também neste endereço")
    a = p.parse_args()
    pedido = partial(Pedido, catalogo=a.dados / "catalogo.json", leitura=a.somente_leitura)
    if a.tambem:
        ip, _, porta = a.tambem.rpartition(":")
        try:
            extra = Servidor((ip, int(porta)), pedido)
            threading.Thread(target=extra.serve_forever, daemon=True).start()
        except OSError as e:
            print(f"Não consegui atender em {a.tambem}: {e}", flush=True)
    with Servidor((a.endereco, a.porta), pedido) as s:
        nome = "127.0.0.1" if a.endereco == "127.0.0.1" else socket.gethostname()
        print(f"Converter 3MF em http://{nome}:{a.porta}/", flush=True)
        try:
            s.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
