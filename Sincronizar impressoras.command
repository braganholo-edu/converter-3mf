#!/bin/bash
# Dois cliques: lê o OrcaSlicer deste Mac e atualiza a lista no conversor.
cd "$(dirname "$0")" || exit 1
CONF="$HOME/.converter-3mf"
[ -f "$CONF" ] && SERVIDOR=$(head -n 1 "$CONF")
if [ -z "$SERVIDOR" ]; then
  echo "Endereço do conversor no Raspberry Pi, por exemplo raspberrypi.local:8090"
  read -r -p "> " SERVIDOR
  NOVO=1
fi
echo "Lendo o OrcaSlicer…"
if /usr/bin/python3 -IB mac/sincronizar.py --servidor "$SERVIDOR"; then
  [ -n "$NOVO" ] && echo "$SERVIDOR" > "$CONF"
else
  echo; echo "Endereço usado: $SERVIDOR"
  [ -f "$CONF" ] && echo "Para trocar de endereço, apague o arquivo $CONF"
fi
echo; read -r -p "Pressione Enter para fechar."
