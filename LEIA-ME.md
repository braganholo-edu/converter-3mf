# Converter 3MF

Recebe um projeto 3MF do MakerWorld, Bambu Studio ou OrcaSlicer e gera uma cópia pronta para cada impressora que você tem no OrcaSlicer. A conversão acontece no navegador: o arquivo não sai do aparelho.

## Testar no Mac

Dê dois cliques em **Abrir no Mac.command**. Ele lê as impressoras do seu Orca e abre o conversor. Feche a janela para encerrar.

Se o macOS bloquear, clique com o botão direito no arquivo e escolha Abrir.

## Instalar no Raspberry Pi

No Mac, dê dois cliques em **Instalar no Raspberry.command** e informe usuário e endereço, por exemplo `pi@raspberrypi.local`. Ele copia o conversor, instala e envia as impressoras do seu Orca. A senha do Raspberry é pedida no caminho.

Para atualizar, faça o mesmo. A lista de impressoras é mantida.

O instalador só cria `/opt/converter-3mf`, `/var/lib/converter-3mf` (por meio do systemd) e o serviço `converter-3mf`. Se já houver algo com esses nomes que não seja dele, ou se a porta estiver ocupada, ele para sem alterar nada. A porta padrão é 8090. Para usar outra, rode pelo Terminal: `./Instalar\ no\ Raspberry.command pi@raspberrypi.local 8095`.

Para ter um endereço fácil, sem número no final, passe também um nome e um endereço livre da sua rede: `./Instalar\ no\ Raspberry.command pi@raspberrypi.local 8090 orcaslicer.local=192.168.0.250`. O Raspberry passa a responder também nesse endereço, e o nome abre direto em `http://orcaslicer.local/`. Vale reservar esse endereço no roteador. Nas atualizações seguintes, o nome é mantido.

Para remover:

    sudo systemctl disable --now converter-3mf converter-3mf-nome
    sudo rm -r /opt/converter-3mf /etc/systemd/system/converter-3mf*.service

## Usar

1. Solte o 3MF na página.
2. Marque as impressoras. Cada foto diz se as peças cabem, e a mesa em 3D gira ao arrastar.
3. Se quiser, escolha como imprimir (mais bonito, mais rápido ou mais resistente) e marque as sugestões. Sem escolher nada, vale o que o autor fez.
4. Clique em Converter. Uma impressora baixa um 3MF. Várias baixam um ZIP.
5. Abra no Orca, escolha os seus filamentos e fatie.

**Centralizar peças na mesa** reposiciona cada placa na mesa nova e desvia da área proibida. Desligado, as peças ficam na coordenada original.

**Como você quer imprimir?** muda só ajustes de impressão, nunca a impressora. O conversor mede o formato das peças para decidir e estimar. Tempo e peso são estimativas: o valor exato aparece no Orca depois de fatiar.

## Impressoras novas

Dê dois cliques em **Ligar atualização automática.command** uma vez. A partir daí, o Mac envia as mudanças do Orca ao conversor em poucos minutos, sempre que estiver ligado e na mesma rede. A página aberta se atualiza sozinha. Para desligar, abra o mesmo arquivo de novo.

Sem isso, rode **Sincronizar impressoras** após cada mudança. Só entram as impressoras que você salvou no Orca com nome próprio. As fotos vêm do próprio OrcaSlicer. Se houver mais de uma pasta de dados do Orca no Mac, vale a do Orca aberto por último; para fixar uma, escreva o caminho dela na segunda linha de `~/.converter-3mf`.

A atualização automática cria `~/Library/LaunchAgents/local.converter-3mf.plist` e `~/Library/Application Support/Converter 3MF`.

## O que a cópia leva

| Vem do arquivo | Vem da sua impressora | É removido |
|---|---|---|
| Peças, placas, cores, pintura, suportes, toda a configuração de impressão e de filamento | Toda a configuração da impressora, igual à predefinição do Orca: mesa, bico, limites, G-code de início, fim e troca | Fatiamento antigo, G-code da máquina original, scripts externos |

Regra: nenhum valor da impressora é alterado. Se algum fosse mudar, a cópia não é gerada. Só entram predefinições do usuário, nunca os perfis de fábrica.

Ajustes inevitáveis no que vem do arquivo: nomes de opções do Bambu Studio são traduzidos para os do Orca, a expansão automática do raft (-1), que o Orca não aceita, vira 2 mm, e a torre de purga acompanha as peças ao centralizar. O tipo de mesa é o padrão da sua impressora, quando ela define um.

Na Kobra X, o Orca pode avisar que `retraction_distances_when_cut` está fora do intervalo. O valor 0 é do próprio perfil e a função está desligada. Pode seguir.

Sempre revise no Orca antes de imprimir. O processo foi calibrado pelo autor para a impressora dele.

## Requisitos e segurança

- Navegador de 2023 em diante: Chrome ou Edge 111, Safari 16.4, Firefox 114.
- Raspberry Pi OS ou Debian com Python 3.9 ou mais novo. Nada mais para instalar.
- Qualquer pessoa na sua rede pode abrir a página e trocar a lista de impressoras. Para impedir, acrescente `--somente-leitura` ao comando em `/etc/systemd/system/converter-3mf.service` depois de sincronizar. Não exponha a porta na internet.
- Senhas, chaves e endereços de impressoras não são importados.

## Para quem for mexer no código

`site/motor/` contém a conversão: `zip.js`, `xml.js`, `geometria.js`, `posicao.js`, `perfis.js` e `projeto.js`. A tela está em `site/app.js` e `site/estilo.css`. `esquema.json` lista os campos e padrões do OrcaSlicer 2.5.3. Revise-o ao mudar de versão do Orca. Testes: `python3 -B testes/testar.py`.

`testes/conferir.py` compara um 3MF convertido com a predefinição da impressora no Orca: `python3 testes/conferir.py arquivo.3mf`. Rode depois de qualquer mudança no motor.
