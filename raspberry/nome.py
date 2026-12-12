"""Mantém um nome .local próprio para o Converter 3MF, em um segundo endereço da placa de rede.

Uso: nome.py orcaslicer.local 192.168.0.250            fica rodando e publica o nome
     nome.py orcaslicer.local 192.168.0.250 --testar   só confere se o endereço está livre
O endereço some quando o serviço para. Nada é gravado na configuração de rede.
"""
import ipaddress
import json
import signal
import socket
import struct
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from mdns import Anuncio, em_uso  # noqa: E402


def ip(*args):
    return subprocess.run(["ip", *args], capture_output=True, text=True)


def placa(alvo):
    """Interface cabeada ou Wi-Fi cuja rede contém o endereço."""
    for i in json.loads(ip("-j", "-4", "addr").stdout):
        for a in i.get("addr_info", []):
            if a["prefixlen"] < 32 and i["ifname"] != "lo":
                rede = ipaddress.ip_interface(f"{a['local']}/{a['prefixlen']}").network
                if alvo in rede and alvo not in (rede.network_address, rede.broadcast_address):
                    return i["ifname"]
    sys.exit(f"{alvo} não pertence à rede deste aparelho.")


def ja_tem(alvo):
    return any(a["local"] == str(alvo) for i in json.loads(ip("-j", "-4", "addr").stdout) for a in i.get("addr_info", []))


def ocupado(alvo, interface):
    """Pergunta na rede (ARP) se outro aparelho já usa o endereço."""
    with socket.socket(socket.AF_PACKET, socket.SOCK_RAW, socket.htons(0x0806)) as s:
        s.bind((interface, 0))
        mac = s.getsockname()[4]
        quadro = (b"\xff" * 6 + mac + struct.pack("!HHHBBH", 0x0806, 1, 0x0800, 6, 4, 1)
                  + mac + bytes(4) + bytes(6) + alvo.packed)
        for _ in range(3):
            s.send(quadro)
            fim = time.monotonic() + 1
            while (resta := fim - time.monotonic()) > 0:
                s.settimeout(resta)
                try:
                    r = s.recv(128)
                except socket.timeout:
                    break
                if len(r) >= 42 and r[28:32] == alvo.packed and r[22:28] != mac:
                    return r[22:28].hex(":")
    return None


def main():
    nome, alvo = sys.argv[1], ipaddress.IPv4Address(sys.argv[2])
    interface = placa(alvo)
    if ja_tem(alvo):
        sys.exit(f"{alvo} já está configurado neste aparelho.")
    if dono := ocupado(alvo, interface):
        sys.exit(f"{alvo} já é usado por outro aparelho ({dono}).")
    if quem := em_uso(nome, interface):
        sys.exit(f"O nome {nome} já é usado na rede por {quem}.")
    if "--testar" in sys.argv:
        return

    def parar(*_):
        raise SystemExit(0)
    signal.signal(signal.SIGTERM, parar)
    # scope link + preferred_lft 0: o sistema nunca usa este endereço por conta própria,
    # e o nome principal do aparelho continua apontando só para o endereço de sempre.
    por = ["addr", "replace", f"{alvo}/32", "dev", interface, "scope", "link", "preferred_lft", "0"]
    anuncio = None
    try:
        conferir = 0
        while True:
            if time.monotonic() < conferir:
                anuncio.atender(max(0.1, conferir - time.monotonic()))
                continue
            conferir = time.monotonic() + 15
            if not ja_tem(alvo) and (r := ip(*por)).returncode:
                sys.exit(f"Não consegui usar {alvo}: {r.stderr.strip()}")
            if anuncio is None:
                anuncio = Anuncio(nome, alvo, interface)
                anuncio.enviar()
                time.sleep(1)
                anuncio.enviar()
    finally:
        if anuncio:
            anuncio.fechar()
        ip("addr", "del", f"{alvo}/32", "dev", interface)


if __name__ == "__main__":
    main()
