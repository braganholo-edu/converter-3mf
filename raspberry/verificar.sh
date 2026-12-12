# Só leitura: mostra o que já existe no Raspberry antes de instalar.
echo "== sistema"; hostname; tr -d '\0' </proc/device-tree/model; echo; . /etc/os-release; echo "$PRETTY_NAME $(uname -m)"
python3 --version; systemctl --version | head -1; free -m | sed -n 1,2p; df -h / | tail -1
echo "== portas em uso"; ss -ltnH | awk '{print $4}' | sort -u | tr '\n' ' '; echo
echo "== servicos ativos"; systemctl list-units --type=service --state=running --no-legend --plain | awk '{print $1}' | tr '\n' ' '; echo
echo "== /opt"; ls -l /opt
echo "== nomes com 3mf"; ls -d /etc/systemd/system/*3mf* /opt/*3mf* /etc/*3mf* /var/lib/*3mf* ~/*3mf* ~/*3MF* 2>/dev/null
command -v docker >/dev/null && echo "== docker instalado"
echo "== fim da verificacao"
