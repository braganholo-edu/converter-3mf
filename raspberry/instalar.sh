#!/usr/bin/env bash
# Instala ou atualiza o Converter 3MF no Raspberry Pi OS / Debian.
# Uso: sudo bash raspberry/instalar.sh [porta] [nome.local=ip]
set -euo pipefail
PORTA=${1:-}; APELIDO=${2:-}
NOME=converter-3mf   # nome próprio, para não encostar em outra instalação
DESTINO=/opt/$NOME
UNIDADE=/etc/systemd/system/$NOME.service
UNOME=/etc/systemd/system/$NOME-nome.service   # só quando há um nome .local próprio
RAIZ=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)

falhar() { echo "Erro: $*" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || falhar "execute com sudo."
command -v systemctl >/dev/null || falhar "este sistema não usa systemd."
command -v python3 >/dev/null || falhar "instale o Python: sudo apt install python3"
python3 -c 'import sys; sys.exit(sys.version_info < (3, 9))' || falhar "é preciso Python 3.9 ou mais novo."
[ -f "$RAIZ/servidor.py" ] && [ -f "$RAIZ/site/index.html" ] || falhar "copie a pasta inteira do conversor."
[ "$RAIZ" != "$DESTINO" ] || falhar "execute a partir da pasta copiada, não de $DESTINO."

# Só mexe no que este instalador criou. Qualquer outra coisa com o mesmo nome faz parar.
MARCA=.converter-3mf
for coisa in "$DESTINO" "$UNIDADE" "$UNOME" "$DESTINO.anterior"; do
  if [ -e "$coisa" ] || [ -L "$coisa" ]; then
    case "$coisa" in
      "$UNIDADE"|"$UNOME") grep -q "^# $MARCA$" "$coisa" || falhar "$coisa já existe e não é deste conversor. Nada foi alterado." ;;
      *) [ -f "$coisa/$MARCA" ] && [ ! -L "$coisa" ] || falhar "$coisa já existe e não é deste conversor. Nada foi alterado." ;;
    esac
  fi
done
if [ ! -e "$UNIDADE" ] && systemctl cat "$NOME.service" >/dev/null 2>&1; then falhar "já existe outro serviço chamado $NOME. Nada foi alterado."; fi
[ "$(df -Pk /opt | awk 'NR==2{print $4}')" -gt 20480 ] || falhar "há menos de 20 MB livres no cartão. Nada foi alterado."

# Numa atualização, mantém a porta já escolhida.
if [ -z "$PORTA" ] && [ -f "$UNIDADE" ]; then PORTA=$(sed -n 's/.*--porta \([0-9]*\).*/\1/p' "$UNIDADE"); fi
PORTA=${PORTA:-8090}
[[ "$PORTA" =~ ^[0-9]+$ ]] && [ "$PORTA" -ge 1024 ] && [ "$PORTA" -le 65535 ] || falhar "escolha uma porta entre 1024 e 65535."

# Nome .local próprio, em um segundo endereço da rede. Numa atualização, mantém o que já existe.
if [ -z "$APELIDO" ] && [ -f "$UNOME" ]; then APELIDO=$(sed -n 's/^# apelido \(.*\)$/\1/p' "$UNOME"); fi
EXTRA=
if [ -n "$APELIDO" ]; then
  [[ "$APELIDO" =~ ^[a-z0-9-]+\.local=[0-9]+(\.[0-9]+){3}$ ]] || falhar "use nome.local=endereço, por exemplo orcaslicer.local=192.168.0.250. Nada foi alterado."
  ANOME=${APELIDO%=*}; AIP=${APELIDO#*=}
  [ ! -f "$UNOME" ] || systemctl stop "$NOME-nome"
  if ! MOTIVO=$(python3 -IB "$RAIZ/raspberry/nome.py" "$ANOME" "$AIP" --testar 2>&1); then
    [ ! -f "$UNOME" ] || systemctl start "$NOME-nome"
    falhar "$MOTIVO Nada foi alterado."
  fi
  EXTRA="--tambem $AIP:80"
fi

[ ! -f "$UNIDADE" ] || systemctl stop "$NOME"
if ! python3 -c 'import socket,sys; s=socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); s.bind(("0.0.0.0", int(sys.argv[1])))' "$PORTA" 2>/dev/null; then
  [ -f "$UNIDADE" ] && systemctl start "$NOME" || true
  falhar "a porta $PORTA já está em uso. Tente outra: sudo bash raspberry/instalar.sh 8095"
fi

NOVO=$(mktemp -d /opt/.$NOME.XXXXXX)
trap 'rm -rf "$NOVO"' EXIT
cp -R "$RAIZ/site" "$RAIZ/servidor.py" "$RAIZ/raspberry/nome.py" "$RAIZ/raspberry/mdns.py" "$NOVO/"
touch "$NOVO/$MARCA"
chown -R root:root "$NOVO"
chmod -R u=rwX,go=rX "$NOVO"
rm -rf "$DESTINO.anterior"
[ -d "$DESTINO" ] && mv "$DESTINO" "$DESTINO.anterior"
mv "$NOVO" "$DESTINO"

cat > "$UNIDADE" <<EOF
# $MARCA
[Unit]
Description=Converter 3MF
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=/usr/bin/env python3 -IB $DESTINO/servidor.py --endereco 0.0.0.0 --porta $PORTA $EXTRA
DynamicUser=yes
StateDirectory=$NOME
Restart=on-failure
RestartSec=3
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
NoNewPrivileges=yes
CapabilityBoundingSet=${EXTRA:+CAP_NET_BIND_SERVICE}
AmbientCapabilities=${EXTRA:+CAP_NET_BIND_SERVICE}
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
MemoryMax=128M
Nice=5

[Install]
WantedBy=multi-user.target
EOF
if [ -n "$APELIDO" ]; then cat > "$UNOME" <<EOF
# $MARCA
# apelido $APELIDO
[Unit]
Description=Nome $ANOME para o Converter 3MF
After=network-online.target $NOME.service
Wants=network-online.target

[Service]
ExecStart=/usr/bin/env python3 -IB $DESTINO/nome.py $ANOME $AIP
Restart=on-failure
RestartSec=30
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
NoNewPrivileges=yes
CapabilityBoundingSet=CAP_NET_ADMIN CAP_NET_RAW
RestrictAddressFamilies=AF_INET AF_NETLINK AF_PACKET
MemoryMax=48M
Nice=5

[Install]
WantedBy=multi-user.target
EOF
fi
systemctl daemon-reload
systemctl enable --quiet "$NOME"
systemctl restart "$NOME"
if [ -n "$APELIDO" ]; then
  systemctl enable --quiet "$NOME-nome"
  systemctl restart "$NOME-nome" || echo "Aviso: o nome $ANOME não ficou ativo. Veja: journalctl -u $NOME-nome -n 20"
fi

for _ in $(seq 1 20); do
  if python3 -c 'import sys,urllib.request; urllib.request.urlopen("http://127.0.0.1:%s/api/catalogo" % sys.argv[1], timeout=2)' "$PORTA" 2>/dev/null; then
    echo "Pronto. Abra em qualquer aparelho da casa:"
    [ -z "$APELIDO" ] || echo "  http://$ANOME/"
    echo "  http://$(hostname).local:$PORTA/"
    for ip in $(hostname -I); do [[ "$ip" == *:* ]] || echo "  http://$ip:$PORTA/"; done
    exit 0
  fi
  sleep .5
done
falhar "o serviço não respondeu. Veja o motivo com: journalctl -u $NOME -n 30"
