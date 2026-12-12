"""Anuncia um nome .local na rede (mDNS), só com a biblioteca padrão. Convive com o Avahi."""
import socket
import struct

GRUPO, PORTA = "224.0.0.251", 5353


def codificar(nome):
    return b"".join(bytes([len(p)]) + p.encode() for p in nome.split(".")) + b"\0"


def ler_nome(b, i):
    partes, fim = [], None
    for _ in range(64):  # limite contra ponteiros em círculo
        n = b[i]
        if n == 0:
            return ".".join(partes).lower(), fim or i + 1
        if n & 0xC0 == 0xC0:
            fim = fim or i + 2
            i = (n & 0x3F) << 8 | b[i + 1]
        else:
            partes.append(b[i + 1:i + 1 + n].decode("ascii", "replace"))
            i += 1 + n
    raise ValueError


def perguntas(b):
    """(tipo, pede resposta direta, nome) de cada pergunta. Respostas são ignoradas."""
    if struct.unpack_from("!H", b, 2)[0] & 0x8000:
        return
    i = 12
    for _ in range(struct.unpack_from("!H", b, 4)[0]):
        nome, i = ler_nome(b, i)
        tipo, classe = struct.unpack_from("!HH", b, i)
        i += 4
        yield tipo, bool(classe & 0x8000), nome


class Anuncio:
    def __init__(self, nome, ip, interface):
        self.nome, self.ip = nome.lower(), socket.inet_aton(str(ip))
        s = self.s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        if hasattr(socket, "SO_REUSEPORT"):
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
        s.bind(("", PORTA))
        placa = struct.pack("@4s4si", socket.inet_aton(GRUPO), bytes(4), socket.if_nametoindex(interface))
        s.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, placa)
        s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, placa)
        s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 255)

    def resposta(self, ttl=120, pedido=None):
        n, classe = codificar(self.nome), 1 if pedido else 0x8001
        a = n + struct.pack("!HHIH", 1, classe, ttl, 4) + self.ip
        # NSEC: avisa que só existe IPv4, para ninguém ficar esperando uma resposta IPv6.
        nsec = n + struct.pack("!HHIH", 47, classe, ttl, len(n) + 3) + n + b"\x00\x01\x40"
        num, pergunta = pedido or (0, b"")
        return struct.pack("!6H", num, 0x8400, 1 if pedido else 0, 1, 0, 1) + pergunta + a + nsec

    def enviar(self, ttl=120):
        try:
            self.s.sendto(self.resposta(ttl), (GRUPO, PORTA))
        except OSError:
            pass  # rede fora do ar por um instante

    def atender(self, espera):
        """Espera até `espera` segundos por uma pergunta e responde se for sobre o nosso nome."""
        self.s.settimeout(espera)
        try:
            b, origem = self.s.recvfrom(9000)
            minhas = [(t, d) for t, d, n in perguntas(b) if n == self.nome and t in (1, 28, 255)]
        except (OSError, ValueError, IndexError, struct.error):
            return
        if not minhas:
            return
        if origem[1] != PORTA:  # programa simples, que espera a resposta de volta nele
            q = codificar(self.nome) + struct.pack("!HH", minhas[0][0], 1)
            try:
                self.s.sendto(self.resposta(10, (struct.unpack_from("!H", b)[0], q)), origem)
            except OSError:
                pass
        else:
            self.enviar()

    def fechar(self):
        self.enviar(0)  # avisa a rede que o nome saiu
        self.s.close()


def em_uso(nome, interface):
    """Pergunta na rede se alguém já responde por este nome."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        placa = struct.pack("@4s4si", bytes(4), bytes(4), socket.if_nametoindex(interface))
        s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, placa)
        for _ in range(2):
            s.sendto(struct.pack("!6H", 7, 0, 1, 0, 0, 0) + codificar(nome) + struct.pack("!HH", 1, 1), (GRUPO, PORTA))
            s.settimeout(1.5)
            try:
                while True:
                    b, origem = s.recvfrom(9000)
                    if struct.unpack_from("!H", b, 6)[0]:
                        return origem[0]
            except OSError:
                pass
    return None
