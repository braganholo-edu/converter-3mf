#!/bin/bash
# Usa o conversor neste Mac, sem o Raspberry Pi. Feche a janela para encerrar.
cd "$(dirname "$0")" || exit 1
PORTA=8090
if /usr/bin/nc -z 127.0.0.1 $PORTA 2>/dev/null; then
  echo "A porta $PORTA já está em uso. Se o conversor já estiver aberto, acesse http://127.0.0.1:$PORTA/"
  read -r -p "Pressione Enter para fechar."; exit 1
fi
/usr/bin/python3 -IB servidor.py --porta $PORTA &
SERVIDOR=$!
trap 'kill $SERVIDOR 2>/dev/null' EXIT HUP INT TERM
for _ in 1 2 3 4 5 6 7 8 9 10; do /usr/bin/nc -z 127.0.0.1 $PORTA 2>/dev/null && break; sleep .3; done
/usr/bin/python3 -IB mac/sincronizar.py --servidor http://127.0.0.1:$PORTA
open "http://127.0.0.1:$PORTA/"
wait $SERVIDOR
