#!/bin/bash
# Copia o conversor para o Raspberry Pi, instala ou atualiza, e envia as impressoras do Orca.
# Uso: dois cliques, ou: "Instalar no Raspberry.command" usuario@endereco [porta] [nome.local=ip]
cd "$(dirname "$0")" || exit 1
fim() { echo; read -r -p "Pressione Enter para fechar."; exit "$1"; }
ALVO=$1; PORTA=$2; APELIDO=$3
if [ -z "$ALVO" ]; then
  echo "Usuário e endereço do Raspberry Pi, por exemplo pi@raspberrypi.local"
  read -r -p "> " ALVO
fi
[[ "$ALVO" =~ ^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+$ ]] || { echo "Use o formato usuario@endereco."; fim 1; }
[[ "$PORTA" =~ ^[0-9]*$ ]] || { echo "A porta precisa ser um número."; fim 1; }

[[ "$APELIDO" =~ ^([a-z0-9-]+\.local=[0-9.]+)?$ ]] || { echo "Use nome.local=endereço."; fim 1; }

# Uma conexão só, para a senha do SSH ser pedida uma vez.
CANAL=$(mktemp -d /tmp/c3mf.XXXXXX)
SSH=(ssh -o ConnectTimeout=15 -o ControlMaster=auto -o "ControlPath=$CANAL/s" -o ControlPersist=120)
trap '"${SSH[@]}" -O exit "$ALVO" 2>/dev/null; rm -rf "$CANAL"' EXIT

echo "1/3  Copiando para $ALVO"
COPYFILE_DISABLE=1 tar --no-xattrs --exclude=dados --exclude=.DS_Store --exclude=__pycache__ -czf "$CANAL/c.tgz" servidor.py site raspberry || fim 1
while :; do
  echo; echo "Vou conectar em $ALVO. Você terá uns 2 minutos para digitar a senha."
  echo "Ela não aparece na tela enquanto é digitada."
  read -r -p "Aperte Enter quando estiver pronto (ou Ctrl+C para desistir). "
  "${SSH[@]}" "$ALVO" 'umask 077; d=$(mktemp -d /tmp/converter-3mf.XXXXXX) && tar -xzf - -C "$d" && echo "$d"' < "$CANAL/c.tgz" > "$CANAL/pasta" && break
  echo; echo "Não conectou. A senha pode estar errada ou o tempo acabou. Nada foi alterado no Raspberry."
done
PASTA=$(cat "$CANAL/pasta")
[[ "$PASTA" =~ ^/tmp/converter-3mf\.[A-Za-z0-9]+$ ]] || { echo "Resposta inesperada do Raspberry. Nada foi instalado."; fim 1; }
echo; echo "2/3  Instalando (pode pedir a senha de novo, agora para o sudo)"
"${SSH[@]}" -t "$ALVO" "sudo bash $PASTA/raspberry/instalar.sh '$PORTA' '$APELIDO'"; OK=$?
"${SSH[@]}" "$ALVO" "rm -rf $PASTA"
[ $OK -eq 0 ] || fim 1
PORTA=$("${SSH[@]}" "$ALVO" "sed -n 's/.*--porta \([0-9]*\).*/\1/p' /etc/systemd/system/converter-3mf.service")

echo; echo "3/3  Enviando as impressoras do OrcaSlicer"
SERVIDOR="${ALVO#*@}:${PORTA:-8090}"
/usr/bin/python3 -IB mac/sincronizar.py --servidor "$SERVIDOR" || fim 1
ORCA=$(sed -n 2p "$HOME/.converter-3mf" 2>/dev/null)
printf '%s\n' "$SERVIDOR" ${ORCA:+"$ORCA"} > "$HOME/.converter-3mf"
echo; echo "Tudo pronto: http://$SERVIDOR/"
fim 0
