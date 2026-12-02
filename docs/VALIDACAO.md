# Validação da versão 1.0.3

O retorno de campo da versão anterior confirmou uma chamada entre dois amigos e apontou retorno de voz na transmissão, anexo de imagem com aparência duplicada e dificuldade para fechar ou visualizar a foto. A versão 1.0.3 foi avaliada por automação de interface e protocolo no Linux, com compilação cruzada do binário de Windows x64.

| Camada | Exercício e alcance |
|---|---|
| Núcleo Rust | Quatro testes. Convites protegidos/abertos, sessões inválidas ou expiradas, chat e saída, posse de mensagens com apelidos idênticos, 16 conexões TLS admitidas, 17ª recusada e reutilização de vaga. |
| Interface e mídia | Três instâncias Chromium com ponte para o núcleo Rust real. Criação por apelido, seleção simulada de Radmin, ingresso, chamada, atendimento, supressão ligada/desligada com dispositivo de teste, texto e arquivo via fluxo normal. |
| Captura e retorno | O teste exige que o seletor de vídeo receba audio=false, seleciona um processo simulado, passa PCM estéreo de teste pelo AudioWorklet e verifica energia de áudio no receptor WebRTC. Confere encerramento da captura e aviso de vídeo sem som quando o áudio falha. |
| Sala com 15 clientes | 15 clientes em loopback abriram 105 pares. Cada cliente recebeu pacotes de voz dos outros 14, e os 14 convidados decodificaram vídeo de um transmissor. Roteiro curto, sem Radmin físico ou medição de inteligibilidade. |
| Foto e exclusão | Cola um PNG panorâmico de 3000 × 740. Verifica miniatura única e ausência do cartão de arquivo. Confere a imagem dentro de uma janela 740 × 520, clique na própria imagem, clique fora, Esc e exclusão sincronizada de texto e imagem. |
| Distribuição | Checagem TypeScript e build de produção Vite. Compilação Rust do executável Windows x64 com as APIs WASAPI e WebView2. |

## Julgamento de usabilidade

**7/10 para teste com amigos que já usam Radmin.** É uma nota editorial, sem pesquisa com uma amostra de jogadores ou medição de SUS. As tarefas de convidar, atender e enviar uma imagem têm resultado observável em poucos passos. Encontrar o adaptador e escolher separadamente a fonte de som e a janela de vídeo ainda pode exigir ajuda de quem hospeda.

Para recomendar o aplicativo com mais confiança, faltam três evidências: um teste A/B de retorno de voz e do som de Minecraft em dois Windows físicos, uma partida em Celeron com 4 GB observando FPS e RAM e uma chamada longa com 10–15 pessoas entre conexões domésticas. A admissão de clientes via TLS mede a lotação da sessão. Não mede os 120 pares de mídia que uma malha de 16 pessoas pode criar. O instalador e o portátil também precisam de um teste de primeira abertura em Windows limpo. [Roteiro de campo](TESTAR.md)

## Reproduzir o teste de grupo

Compile o exemplo Rust `test_bridge` e instale o Chromium do Playwright conforme o README. Em `desktop-app/`, execute em um computador de desenvolvimento com memória para várias instâncias:

```powershell
$env:COMPART_GROUP_SIZE="15"
$env:TOKIO_WORKER_THREADS="2"
npm test
Remove-Item Env:COMPART_GROUP_SIZE
Remove-Item Env:TOKIO_WORKER_THREADS
```

O teste exige que cada participante receba pacotes de voz de todos os outros e que todos os convidados decodifiquem pelo menos um quadro da tela. A captura é sintética e todos os clientes rodam na mesma máquina.
