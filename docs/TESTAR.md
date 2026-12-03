# Testar o CompartScreen 1.0.4 com amigos

Os dois participantes usam a 1.0.4. Registrem a compilação exibida por `winver`, versão do WebView2, modelo de CPU, memória, se usaram fones, número de pessoas e qual PC transmitiu. Usem apelidos fictícios no relatório.

| Tarefa | Como verificar |
|---|---|
| Primeira entrada | Dê o portátil a um amigo que já usa Radmin e peça para entrar na sua conversa. Observe se extrai a pasta, acha o botão correto, cola o convite e chega ao chat. Anote o tempo e a primeira dúvida, sem orientar de início. |
| Isolar o retorno da call | Com fones nos dois PCs, A liga e B atende. B transmite somente a imagem e A conta até cinco. Depois, B reinicia em Aplicativos selecionados, marca só Minecraft e quebra blocos enquanto A fala. A deve ouvir os blocos e sua voz apenas naturalmente, sem repetição pelos fones. Troquem os papéis. |
| Confirmar isolamento | B reproduz um som em outro aplicativo. Em “Aplicativos selecionados” com só o jogo, A deve continuar ouvindo apenas o jogo. No modo “Todo o PC, exceto CompartScreen”, A deve ouvir também o segundo aplicativo, sem receber a voz da própria chamada pela tela. |
| Sem suporte ou sem fonte | Em um Windows abaixo da build 20348, tente o áudio de aplicativo. Confira o aviso, o vídeo e a continuidade da call. Em Windows compatível, feche o jogo antes da seleção, atualize e escolha outra fonte. |
| Falha durante a tela | Teste “Todo o PC, exceto CompartScreen” com a call aberta. Se o áudio parar, confirme que o vídeo e a voz continuam e que o aviso explica como escolher outra fonte. Pare a tela pelo app e pelo controle do Windows, em tentativas diferentes. O indicador dentro do app deve desaparecer. |
| Microfone | Mantenha a mesma distância do microfone e tecle enquanto fala. Alterne a supressão nas opções de áudio. O amigo compara voz e teclado. Repita com mute e PTT e confira a preferência após reiniciar. |
| Fotos | Cole um print em paisagem e anexe uma imagem em retrato. Cancele a prévia na primeira tentativa e confirme na segunda. Em cada PC deve haver uma miniatura por envio confirmado. Reduza a janela, abra a foto e confira as quatro bordas. Teste clique na imagem, clique fora, Esc, X e Salvar imagem. |
| Apagar | Com o mesmo apelido nos dois PCs, envie um texto, um print e um arquivo. Cada autor vê lixeira apenas nas próprias entradas. Teste cancelar, confirmar e Shift+clique. Confira que a exclusão chega aos demais e que uma cópia salva em disco permanece acessível. |
| Sair no meio | Comece uma transmissão, feche o seletor antes de confirmar, depois tente de novo. Encerre a sala durante uma transmissão e verifique se o Windows libera a captura e permite outra conversa. |
| Grupo | Em Radmin, comece em dupla e passe para 4, 8 e 10–15 pessoas. Primeiro só voz, depois um transmissor em Leve. Anote cortes, atrasos, upload do transmissor e usuários afetados a cada etapa. A 17ª entrada deve receber aviso de lotação. |
| PC fraco | Jogue a mesma cena por alguns minutos em três condições: Minecraft sozinho, com call e com call + uma transmissão Leve. Registre FPS, RAM e CPU, incluindo os processos WebView2, e se houve travamento perceptível. |

Para reportar um problema: versão, tarefa, resultado esperado, resultado observado, configuração, reprodução em quantas tentativas. Remova IPs, convites, nomes reais e imagens pessoais antes de abrir uma issue.
