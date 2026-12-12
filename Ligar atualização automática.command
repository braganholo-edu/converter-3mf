#!/bin/bash
# Dois cliques: liga (ou desliga) o envio automático das impressoras do Orca para o conversor.
cd "$(dirname "$0")" || exit 1
NOME=local.converter-3mf
PLIST="$HOME/Library/LaunchAgents/$NOME.plist"
PASTA="$HOME/Library/Application Support/Converter 3MF"
fim() { echo; [ -t 0 ] && read -r -p "Pressione Enter para fechar."; exit "$1"; }

if [ -f "$PLIST" ]; then
  echo "A atualização automática já está ligada."
  read -r -p "Digite D para desligar, ou Enter para manter e atualizar: " R
  if [[ "$R" == [dD] ]]; then
    launchctl bootout "gui/$UID/$NOME" 2>/dev/null
    rm -f "$PLIST"; rm -rf "$PASTA"
    echo "Desligada. As impressoras já enviadas continuam no conversor."; fim 0
  fi
fi
SERVIDOR=$(head -n 1 "$HOME/.converter-3mf" 2>/dev/null)
[[ "$SERVIDOR" =~ ^[A-Za-z0-9.:/_-]+$ ]] || { echo "Rode antes o Sincronizar impressoras, que guarda o endereço do conversor."; fim 1; }

# Cópia fora de Documentos, que o macOS não deixa programas em segundo plano lerem.
mkdir -p "$PASTA/mac" "$PASTA/site/motor" "$HOME/Library/LaunchAgents" || fim 1
cp mac/sincronizar.py "$PASTA/mac/" && cp site/motor/esquema.json "$PASTA/site/motor/" || fim 1
/usr/bin/python3 -I - "$PLIST" "$NOME" "$PASTA" "$SERVIDOR" <<'PY' || fim 1
import plistlib, sys
from pathlib import Path
plist, nome, pasta, servidor = sys.argv[1:]
orca = Path.home() / "Library/Application Support"
with open(plist, "wb") as f:
    plistlib.dump({
        "Label": nome,
        "ProgramArguments": ["/usr/bin/python3", "-IB", f"{pasta}/mac/sincronizar.py", "--servidor", servidor, "--se-mudou", f"{pasta}/ultimo-envio"],
        "WatchPaths": [str(p) for p in sorted(orca.glob("OrcaSlicer*/user/*/machine"))],
        "StartInterval": 300, "RunAtLoad": True, "ProcessType": "Background",
        "StandardOutPath": f"{pasta}/registro.txt", "StandardErrorPath": f"{pasta}/registro.txt",
    }, f)
PY
rm -f "$PASTA/ultimo-envio" "$PASTA/registro.txt"
launchctl bootout "gui/$UID/$NOME" 2>/dev/null; sleep 1
launchctl bootstrap "gui/$UID" "$PLIST" || { echo "O macOS não aceitou ligar a atualização."; fim 1; }
echo "Testando o envio…"
for _ in $(seq 30); do [ -s "$PASTA/ultimo-envio" ] && break; sleep 1; done
if [ -s "$PASTA/ultimo-envio" ]; then
  echo; echo "Ligada. Impressora nova no Orca aparece no conversor em até 5 minutos."; fim 0
fi
echo; echo "Ficou ligada, mas o primeiro envio não deu certo:"; tail -n 4 "$PASTA/registro.txt"
echo "Se o macOS perguntou sobre acesso à rede local, permita. Ela tenta de novo a cada 5 minutos."; fim 1
