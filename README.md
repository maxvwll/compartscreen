<img src="desktop-app/src-tauri/icons/128x128.png" width="64" height="64" alt="Logo CompartScreen">

# CompartScreen

Aplicativo para Windows x64 com chamada de voz, compartilhamento de tela e chat em uma rede privada. Uma pessoa abre a conversa e envia o convite. Os participantes usam apelidos locais. O grupo pode reutilizar a rede Radmin que já usa para jogar.

**[Baixar para Windows x64](https://github.com/maxvwll/compartscreen/releases/tag/v1.0.4)** · **[Como testar com amigos](docs/TESTAR.md)**

## Primeira chamada

1. Em **Releases**, abra **v1.0.4**. Todos devem usar a mesma versão. Quem prefere o portátil baixa **CompartScreen-1.0.4-Windows-x64-Portable.zip**, extrai a pasta inteira e abre **CompartScreen.exe**. Mantenha a DLL ao lado do executável. Quem prefere instalar baixa **CompartScreen-1.0.4-Windows-x64-Setup.exe**.
2. Use Windows 10 ou 11 x64 com o runtime **WebView2 Evergreen**. O instalador pode baixar o runtime. A captura isolada de som tem um requisito adicional de versão do Windows. [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/)
3. **Anfitrião:** digite seu apelido, clique em **Criar conversa**, escolha a rede em comum e use **Copiar convite**. Envie o convite por mensagem privada. Mantenha o CompartScreen aberto durante a partida.
4. **Amigo:** abra **Tenho um convite**, digite seu apelido, cole o convite completo e clique em **Conectar**.
5. O chat já pode ser usado. **Ligar** inicia a voz e **Atender** habilita o microfone do convidado. A tela tem um botão próprio no canto superior direito.

![Conversa de teste com os controles de voz e tela](docs/conversa.png)

### Conexão

| Rede | Como usar |
|---|---|
| <img src="docs/icons/lan.svg" width="20" alt=""> Wi-Fi ou cabo | Usem o IPv4 da rede local do anfitrião. Redes de convidados podem isolar os computadores. |
| <img src="docs/icons/radmin.png" width="20" alt=""> [Radmin VPN](https://www.radmin-vpn.com/) | Entrem na mesma rede do Radmin. O anfitrião escolhe **Radmin VPN** no CompartScreen e envia o convite pro amigo. |
| <img src="docs/icons/hamachi.png" width="20" alt=""> [Hamachi](https://vpn.net/) | Entrem na mesma rede Hamachi. No convite, escolham o IPv4 que aparece no Hamachi do anfitrião. |
| <img src="docs/icons/tailscale.png" width="20" alt=""> [Tailscale](https://tailscale.com/) | Usem o IPv4 da rede privada. Em grupos, as regras da rede devem permitir conexão entre cada par de participantes. |

A porta do CompartScreen é independente da porta do jogo. Antes de criar, **Opções da conversa** permite trocar a porta padrão **47731**. O convite padrão contém uma chave de admissão e a impressão digital do certificado da sessão. Em uma LAN ou VPN privada, o anfitrião também pode habilitar **Entrar só com IP e porta**. Nesse modo, qualquer pessoa com acesso à porta pode participar, e o cliente aceita o certificado apresentado. Com a porta padrão, basta digitar o IPv4. Ao sair ou encerrar o processo do anfitrião, a conversa acaba para todos. O X da janela durante a sessão recolhe o aplicativo para a bandeja.

### Compartilhar o jogo e preservar o áudio da chamada

Abra o jogo antes de abrir **Transmitir tela**. Escolha a qualidade e o **Som da transmissão**. Depois, escolha o monitor ou a janela no seletor do Windows. Som e imagem podem vir de fontes diferentes.

| Opção | O que o amigo recebe |
|---|---|
| **Somente imagem** (padrão) | Vídeo da tela. A voz continua pelo canal próprio da chamada. |
| **Aplicativos selecionados** | Som de até três aplicativos com janelas visíveis e de seus processos filhos. Para Minecraft, marque a janela do jogo. Ao escolher um navegador, outras abas do mesmo processo podem ser ouvidas. |
| **Todo o PC, exceto CompartScreen** | Áudio dos demais processos. O app pede ao Windows para excluir a árvore de processos do WebView2 que reproduz a conversa. Chamadas externas e notificações de outros programas podem ser ouvidas. |

Os dois modos com som usam o *process loopback* do Windows, disponível a partir da **build 20348**. Para consultar a compilação, execute `winver`. Em sistemas sem o recurso, o CompartScreen informa a falha e mantém somente o vídeo. Se o jogo abrir depois do seletor, use **Atualizar lista**. Para trocar as fontes no meio da sessão, pare e reinicie a transmissão. [Documentação da Microsoft](https://learn.microsoft.com/en-us/samples/microsoft/windows-classic-samples/applicationloopbackaudio-sample/)

### Voz, atalhos e aparência

Em **Configurações → Áudio**, escolha a entrada do microfone e a saída de som. Use fones para **Testar microfone** e comparar o retorno com e sem supressão de ruído. **Suprimir ruído do microfone** controla a preferência da chamada. A supressão usa o processamento do WebRTC e o som do jogo segue em outra faixa.

Em **Atalhos**, configure mute, pressionar para falar (PTT) e parar a transmissão. Os padrões de mute e PTT são **Ctrl+Shift+M** e **Ctrl+Shift+Espaço**. Quando outro programa já usa uma combinação, o painel indica qual trocar. Em **Aparência**, escolha o tema e ative os efeitos da tela inicial. No Natal, um trenó atravessa a janela com a neve. A opção de movimento reduzido do sistema suspende a animação.

Durante a transmissão, o CompartScreen mostra seu próprio indicador acima do vídeo. O seletor e o aviso flutuante do sistema são controlados pelo WebView2 e podem exibir `localhost`. Se o áudio isolado parar após o início, a imagem continua e o app informa a interrupção.

### Mensagens e anexos

**Enter** envia, **Shift+Enter** cria uma linha e **Ctrl+V** abre a prévia de um print. Confirme em **Enviar anexo** ou cancele. O clipe aceita arquivos de até **25 MiB**. Imagens compatíveis têm uma única miniatura. Clique nela para ampliar ou salvar. Clique fora da imagem, use o X ou pressione **Esc** para voltar. Outros arquivos têm um cartão para download.

O autor pode usar a lixeira **Apagar para todos** em texto, imagem ou arquivo. Um clique pede confirmação. **Shift+clique** na lixeira apaga diretamente. O anfitrião valida a autoria pela conexão. A remoção é enviada aos clientes conectados. Uma cópia já salva em disco permanece com o destinatário. O histórico é de sessão e cada cliente conserva até 120 entradas ou 64 MiB de anexos em memória.

### Quantas pessoas podem entrar?

A versão 1.0.4 aceita **16 pessoas incluindo o anfitrião**. A admissão da 17ª é recusada. Em um teste curto da versão 1.0.3 em loopback, 15 clientes trocaram voz em 105 pares e 14 receberam o vídeo de um transmissor. A mídia usa uma conexão WebRTC por par. Com 16 pessoas são até 120 pares e uma pessoa transmitindo pode enviar vídeo a 15 destinos. No preset Leve (540p30, teto de vídeo de 1,5 Mbit/s por par), isso representa até 22,5 Mbit/s de vídeo do transmissor, além de voz e tráfego de protocolo. A taxa real varia. Em um PC de 4 GB, comece com voz e chat e experimente uma única tela no modo Leve. O [roteiro de teste](docs/TESTAR.md) inclui verificações em grupo e em PCs com 4 GB.

## Diagnóstico

| Sintoma | O que conferir |
|---|---|
| O convite expira ou a conexão demora | Confirme que o anfitrião está na conversa e que foi escolhido o IPv4 da mesma VPN. Copie de novo o convite inteiro. |
| O chat funciona e a mídia falha | Todos os pares precisam se alcançar pela VPN. Permita o app na rede privada correta no firewall. A mídia negocia portas adicionais por WebRTC. |
| O jogo está mudo | Confirme a build no Windows do transmissor, se o jogo está produzindo som e se o aplicativo marcado é o jogo ou o processo que produz o áudio. Confira o mute e o volume no player do espectador. |
| Ouço minha voz quando meu amigo transmite | No PC dele, selecione apenas o jogo. Com **Somente imagem**, repita o teste. Se a voz continuar voltando, teste fones para separar o som dos alto-falantes do microfone. |
| O portátil pede o runtime | Confira que o ZIP foi extraído e instale o WebView2 Evergreen da Microsoft ou use o setup. |

## Arquitetura e hospedagem

`direct/` contém o anfitrião temporário em Rust, os convites, TLS e STUN. O chat e a sinalização passam pelo anfitrião. WebRTC transporta voz, vídeo e anexos entre os participantes. Não há servidor público do projeto. `desktop-app/src-tauri/` contém as integrações Windows, captura WASAPI, bandeja, atalhos e SQLite. As preferências de perfil e supressão ficam no WebView local. `desktop-app/src/` contém a interface React e o controle de mídia.

**Quem tem uma VPS e um domínio** pode usar o site existente para apresentar o projeto e apontar o botão de download para o GitHub Releases. Isso já atende a v1. Para hospedar conversas na internet sem VPN seria preciso extrair um serviço de salas do núcleo, definir o acesso e integrar STUN/TURN aos clientes. TURN retransmite mídia quando os pares não conseguem se alcançar e consome banda da VPS. Uma sala de 15 pessoas com vídeo frequente também merece avaliar uma SFU para reduzir o upload de cada transmissor. Hospedagem web compartilhada pode servir a página de download. Um serviço de mídia exige suporte a processos persistentes e portas de rede próprias. [TURN no WebRTC](https://webrtc.org/getting-started/turn-server)

## Desenvolvimento no Windows x64

Instale Git, Node.js 22, Rust estável para MSVC, WebView2 e Visual Studio Build Tools com **Desktop development with C++** e Windows SDK. Abra o PowerShell na raiz do código.

```powershell
rustup default stable-x86_64-pc-windows-msvc
cargo install tauri-cli --version 2.13.0 --locked
cargo test --locked --manifest-path direct/Cargo.toml
cargo build --locked --manifest-path direct/Cargo.toml --example test_bridge
cd desktop-app
npm ci
npm run build
npx playwright-core install chromium
npm test
cargo tauri dev
```

Feche a execução de desenvolvimento antes de compilar. Em `desktop-app/`:

```powershell
cargo tauri build --bundles nsis
```

O instalador fica em `desktop-app/src-tauri/target/release/bundle/nsis/`. Para montar também o portátil e o manifesto SHA-256 do mesmo build, volte à raiz e rode:

```powershell
cd ..
.\scripts\package-windows.ps1
```

Os três arquivos ficam em `release-assets/`. Na aba **Actions**, o workflow **Windows** executa testes e monta os mesmos formatos em um runner Windows x64 a cada tag `v*`. O pacote 1.0.4 distribuído pelo projeto não tem assinatura Authenticode.

## Licença

O código do projeto usa a licença MIT. Os avisos das dependências estão em [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt). Os ícones de Radmin, Hamachi e Tailscale identificam os respectivos produtos e pertencem aos seus titulares. [Licença do projeto](LICENSE)
