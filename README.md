# Converter 3MF

**Baixe um projeto do MakerWorld e abra no OrcaSlicer já pronto para a sua impressora, seja qual for a marca.**

![Tela do Converter 3MF: à esquerda, a área para soltar o arquivo e a mesa em 3D; à direita, as impressoras com foto](imagens/tela.jpg)

- [O problema](#o-problema)
- [O que ele faz](#o-que-ele-faz)
- [Como ajuda a comunidade](#como-ajuda-a-comunidade)
- [Instalar](#instalar)
- [Usar](#usar)
- [Como você quer imprimir?](#como-você-quer-imprimir)
- [O que muda e o que não muda](#o-que-muda-e-o-que-não-muda)
- [Problemas comuns](#problemas-comuns)
- [Privacidade e segurança](#privacidade-e-segurança)
- [Como o projeto nasceu](#como-o-projeto-nasceu)
- [Para quem programa](#para-quem-programa)

## O problema

No MakerWorld, muitos projetos são 3MF completos: trazem as peças, as placas montadas, as cores, os suportes e os ajustes de impressão de quem criou. Só que eles costumam vir configurados para uma impressora Bambu Lab.

Quem tem outra marca precisa trocar a impressora no fatiador. Nessa troca, parte dos ajustes do autor pode se perder, as peças podem ficar fora da mesa e restos da máquina original podem continuar no projeto. Muita gente desiste e importa só a peça, refazendo tudo à mão.

## O que ele faz

Você solta o 3MF em uma página, marca as suas impressoras e recebe uma cópia para cada uma. Cada cópia junta duas coisas:

- **Do arquivo:** peças, placas, cores, pintura, suportes e os ajustes de impressão e de filamento.
- **Da sua impressora:** tudo o que é da máquina, igual ao que está salvo no seu Orca.

Além disso:

- Mostra as peças em 3D sobre a mesa e avisa se elas cabem em cada impressora.
- Centraliza as peças na mesa nova e desvia da área proibida.
- Converte para várias impressoras de uma vez.
- Analisa as peças e oferece três jeitos de imprimir, além de sugestões de ajuste, se você quiser.
- Lê as impressoras do seu Orca, com foto. Com a atualização automática, as novas aparecem sozinhas.
- Funciona no computador e no celular, em tema claro e escuro.

O arquivo original nunca é alterado.

## Como ajuda a comunidade

- **Abre o acervo para mais impressoras.** Um projeto feito para uma marca pode ser aproveitado em outras sem recomeçar do zero.
- **Preserva o trabalho do autor.** Os ajustes de suporte, parede, preenchimento e cor foram pensados para aquela peça. Eles vão junto.
- **Facilita para quem está começando.** Não é preciso saber quais das centenas de opções são da impressora e quais são do projeto.
- **Atende quem tem várias impressoras.** Um arquivo vira uma cópia para cada máquina, sem repetir o trabalho.
- **Não depende da nuvem.** Não pede conta, não tem mensalidade e não envia seus arquivos. Roda até em um Raspberry Pi.
- **Deixa o aprendizado registrado.** O código mostra como separar o que é da máquina, do filamento e do processo em um 3MF, o que serve a quem quiser criar outras ferramentas. Veja [Para quem programa](#para-quem-programa).

Converter não muda os direitos sobre o modelo. Siga a licença escolhida pelo autor e dê o crédito ao compartilhar.

## Instalar

Escolha um caminho. Se quiser só experimentar, comece pelo Mac.

### Antes de começar

1. Tenha o [OrcaSlicer](https://github.com/OrcaSlicer/OrcaSlicer) instalado.
2. No Orca, escolha a sua impressora e **salve a predefinição com um nome seu**, por exemplo "Minha K2". O conversor só lista impressoras salvas por você. As de fábrica não aparecem.
3. Baixe este repositório: **Code → Download ZIP**, e extraia.

O programa usa só o Python 3.9 ou mais novo, sem pacotes extras. No Mac, se ele faltar, o sistema oferece a instalação das ferramentas de desenvolvedor. Aceite e repita o passo.

### Opção 1: usar no Mac

1. Na pasta extraída, dê dois cliques em **Abrir no Mac.command**.
2. Se o macOS bloquear, abra **Ajustes do Sistema → Privacidade e Segurança**, procure o aviso no fim da página e clique em **Abrir Mesmo Assim**.
3. O programa lê as impressoras do Orca e abre a página `http://127.0.0.1:8090/`.

Deixe a janela do Terminal aberta durante o uso. Para encerrar, feche-a.

### Opção 2: deixar em um Raspberry Pi, para toda a casa

Você precisa de um Raspberry Pi ligado, com Raspberry Pi OS ou Debian e acesso por SSH, e de um Mac na mesma rede.

1. Na pasta extraída, dê dois cliques em **Instalar no Raspberry.command**.
2. Informe usuário e endereço, por exemplo `pi@raspberrypi.local`.
3. Digite a senha do Raspberry quando ele pedir. Ela não aparece na tela, e pode ser pedida duas vezes.
4. No fim, aparece "Tudo pronto" com o endereço, por exemplo `http://raspberrypi.local:8090/`. Abra em qualquer aparelho da casa.

O instalador para sem alterar nada se a porta ou os nomes que ele usa já estiverem ocupados por outro programa.

**Impressoras novas sozinhas:** dê dois cliques em **Ligar atualização automática.command** uma vez. O que você mudar no Orca chega ao conversor em até 5 minutos, com o Mac ligado e na mesma rede. Para desligar, abra o mesmo arquivo e digite `D`.

**Endereço fácil, opcional:** para abrir como `http://orcaslicer.local/`, escolha um endereço livre da sua rede, reserve-o no roteador e instale pelo Terminal, trocando os valores pelos seus:

```bash
./Instalar\ no\ Raspberry.command pi@raspberrypi.local 8090 orcaslicer.local=192.168.0.250
```

### Opção 3: Windows ou Linux

Os arquivos `.command` são só para Mac. Nos outros sistemas, abra um terminal na pasta extraída e inicie o servidor à mão. **Este caminho ainda não foi testado.**

No Linux:

```bash
python3 servidor.py
```

No Windows:

```
py -3 servidor.py
```

Depois:

1. Abra `http://127.0.0.1:8090/`.
2. Clique em **Gerenciar impressoras** e em **Escolher pasta do Orca**.
3. Selecione a pasta que a janela indica. Ao mudar algo no Orca, repita.

### Remover

No Mac, desligue a atualização automática, se a ligou, e apague a pasta. No Raspberry:

```bash
sudo systemctl disable --now converter-3mf converter-3mf-nome
```

```bash
sudo rm -r /opt/converter-3mf /etc/systemd/system/converter-3mf*.service
```

Se você não configurou o endereço fácil, o primeiro comando avisa que `converter-3mf-nome` não existe. Nesse caso, rode-o só com `converter-3mf`.

## Usar

1. No MakerWorld, baixe o **3MF** do perfil de impressão. STL e 3MF só com a peça não trazem os ajustes.
2. Solte o arquivo na página.
3. Marque as impressoras. Cada cartão diz se as peças cabem.
4. Se quiser, escolha **como imprimir** e marque as sugestões.
5. Clique em **Converter**. Uma impressora baixa um 3MF. Várias baixam um ZIP.
6. Abra no Orca, escolha os seus filamentos, fatie e **confira antes de imprimir**.

Os ajustes foram testados pelo autor na impressora dele. Velocidade, temperatura e altura de camada podem precisar de acerto na sua, principalmente com outro tamanho de bico.

## Como você quer imprimir?

Opcional. Sem escolher nada, a cópia sai com os ajustes do autor.

| Jeito | O que faz | Em troca |
|---|---|---|
| **Como o autor fez** | Não muda nada | |
| **Mais bonito** | Afina a camada, só nas alturas com curva quando o Orca permite, e faz a parede de fora mais devagar | Demora mais |
| **Mais rápido** | Usa camadas mais altas | Os degraus aparecem mais nas curvas |
| **Mais resistente** | Aumenta paredes e preenchimento | Gasta mais filamento e tempo |

O conversor mede o formato das peças e mostra, antes de converter, o que muda, o que se ganha e o que se perde. **Mostrar na peça** pinta no modelo em 3D as partes afetadas. Abaixo dos jeitos podem aparecer sugestões para aquele projeto, sempre desmarcadas.

Esses ajustes mexem só na impressão, nunca na impressora. Tempo e peso são estimativas, comparadas com o fatiamento do Orca em alguns projetos. O valor exato aparece no Orca depois de fatiar. O ganho de acabamento e de resistência ainda não foi medido em peças impressas.

## O que muda e o que não muda

| Vem do arquivo | Vem da sua impressora | É removido |
|---|---|---|
| Peças, placas, cores, pintura e suportes | Mesa, bico e limites da máquina | Fatiamento antigo |
| Ajustes de impressão | G-code de início, de fim e de troca | G-code da máquina original |
| Ajustes de filamento | Todos os outros campos da predefinição | Scripts externos |

**Nada da sua impressora é alterado.** Se algum valor fosse mudar, a conversão para com um erro. Só o endereço e os dados de conexão da impressora ficam fora da cópia, por segurança.

Os ajustes de impressão são os do autor, a não ser que você escolha outro jeito de imprimir ou marque uma sugestão. Fora isso, alguns acertos são necessários no que vem do arquivo:

- Opções com nome próprio do Bambu Studio são traduzidas para o nome usado no Orca.
- A expansão automática do raft, que o Orca não aceita, vira 2 mm.
- A torre de purga acompanha as peças ao centralizar.
- O tipo de mesa passa a ser o padrão da sua impressora, quando ela define um.

## Problemas comuns

| O que aparece | O que fazer |
|---|---|
| Minha impressora não está na lista | Salve a predefinição com um nome seu no Orca e sincronize de novo |
| "Este 3MF traz só a peça" | Baixe no MakerWorld o 3MF do perfil de impressão, ou abra o arquivo direto no Orca |
| As peças não cabem | A mesa da sua impressora é menor. Divida ou reduza no Orca |
| A porta está em uso | O conversor já pode estar aberto. Acesse `http://127.0.0.1:8090/` |
| A lista mostra dados antigos | Você pode ter mais de um Orca no Mac. Escreva o caminho da pasta de dados certa na segunda linha do arquivo `~/.converter-3mf` |
| Na Kobra X, aviso sobre `retraction_distances_when_cut` | O valor vem do próprio perfil da impressora e a função está desligada. Pode seguir |
| A página não abre direito | Atualize o navegador: Chrome ou Edge 111, Safari 16.4, Firefox 114, ou mais novos |

## Privacidade e segurança

- A conversão acontece no navegador. O 3MF não é enviado ao Raspberry nem à internet.
- Senhas, chaves e endereços das impressoras não são importados do Orca.
- Qualquer pessoa na mesma rede pode abrir a página e trocar a lista de impressoras. Use só em rede de confiança e **não exponha a porta na internet**. Para travar a lista, veja `--somente-leitura` no [manual](LEIA-ME.md#requisitos-e-segurança).

## Como o projeto nasceu

1. **Primeira versão.** Um conversor feito com ajuda de IA resolvia o básico.
2. **Reescrita.** O motor, que usava Python dentro do navegador, foi refeito em JavaScript. A tela ganhou a mesa em 3D e as fotos das impressoras.
3. **Raspberry Pi.** O conversor passou a ficar disponível para toda a casa, sem mexer no que já estava instalado.
4. **A regra principal.** Nos primeiros testes, alguns valores da impressora chegavam diferentes ao Orca. Havia duas causas: o programa lia a pasta de um Orca antigo, e nomes antigos de opções eram convertidos pelo Orca ao abrir o projeto. As duas foram corrigidas, e entrou a trava que impede qualquer alteração.
5. **Jeitos de imprimir.** O conversor passou a analisar as peças e a sugerir ajustes, conferidos fatiando projetos reais no Orca.

Na conferência da versão inicial, 271 cópias geradas a partir de projetos reais foram comparadas com as predefinições do Orca: 24.162 valores da impressora, nenhum diferente. Isso confirma a configuração, não a qualidade de cada impressão. Os testes usaram quatro predefinições: Creality K2 Plus com bicos 0,4 e 0,6, Anycubic Kobra X e QIDI Q2. Outras impressoras devem funcionar, mas ainda não foram testadas.

A versão atual foi escrita com o Claude, da Anthropic, a partir dos pedidos, testes e correções do autor.

## Para quem programa

| Pasta | Conteúdo |
|---|---|
| `site` | A página. O motor de conversão está em `site/motor` |
| `servidor.py` | Entrega a página e guarda a lista de impressoras |
| `mac` e `raspberry` | Leitura do Orca e instalação |
| `testes` | Testes, exemplo e conferidor |

Para rodar os testes:

```bash
python3 -B testes/testar.py
```

Para comparar uma cópia convertida com a predefinição do seu Orca, no Mac:

```bash
python3 testes/conferir.py "arquivo convertido.3mf"
```

Três lições para quem for mexer com 3MF do Orca:

- **Nomes antigos enganam.** Ao abrir um projeto, o Orca converte opções antigas em novas (`PrintConfigDef::handle_legacy`). Uma opção esquecida no arquivo pode sobrescrever um valor da impressora.
- **A pasta padrão pode não ser a que está em uso.** Versões diferentes do Orca podem guardar os dados em lugares diferentes.
- **O esquema é da versão 2.5.3.** Ao mudar de versão do Orca, revise `site/motor/esquema.json`.

Detalhes técnicos: [manual do conversor](LEIA-ME.md).

### Ajudas bem-vindas

- Testar em Windows, em Linux e com outras impressoras.
- Relatar projetos que não convertem, com o link do modelo e a mensagem de erro.

## Licença e créditos

Licença [AGPL-3.0](LICENSE): você pode usar, modificar e compartilhar. Se distribuir uma versão modificada, ou oferecê-la pela rede, disponibilize também o código dela.

A lista de campos em `site/motor/esquema.json` foi extraída do [OrcaSlicer](https://github.com/OrcaSlicer/OrcaSlicer), que usa a mesma licença. As fotos das impressoras vêm do próprio OrcaSlicer.

Projeto independente, sem vínculo com MakerWorld, Bambu Lab, OrcaSlicer ou os fabricantes citados.
