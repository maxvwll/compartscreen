# Publicar a v1.0.3 no GitHub

Use o ZIP **Codigo-fonte** para o Git. Guarde o setup, o portátil e o SHA256SUMS em outra pasta, pois são anexos da release. Para o teste com amigos, publique primeiro como pré-lançamento.

## 1. Criar o repositório

1. Entre no GitHub e escolha **+ → New repository**.
2. Selecione sua conta em **Owner**, use **compartscreen** como nome e escreva a descrição “Voz, chat e compartilhamento de tela por LAN ou VPN privada no Windows”.
3. Selecione **Public**. Deixe a inicialização de README, licença e .gitignore desmarcada. Esses arquivos já vêm no ZIP.
4. Clique em **Create repository**. Em **Quick setup**, escolha **HTTPS** e copie a URL exibida.

## 2. Preparar o primeiro commit

Extraia o ZIP de código. No Explorador, abra a pasta **CompartScreen** que contém README.md, LICENSE, desktop-app, direct e docs. Digite **powershell** na barra de endereço e pressione Enter. Os comandos abaixo pressupõem que o Git está instalado.

```powershell
git --version
git init -b main
git status --short
git add .
git diff --cached --stat
git diff --cached --check
git diff --cached --name-only
```

Revise os arquivos preparados. O repositório deve conter o código, o logo, os ícones, as capturas com participantes fictícios, os testes, os lockfiles, as licenças e o workflow. Deixe fora IPs reais, chaves de convite, arquivos .env, bancos locais, logs pessoais, node_modules, dist, target, ZIPs e executáveis. Para tirar um arquivo da preparação do primeiro commit sem apagar a cópia local, use `git rm --cached -- "nome-do-arquivo"`, ajuste o .gitignore e rode o status novamente.

Se este for seu primeiro commit no PC, configure a identidade local. O endereço noreply fica em **GitHub → Settings → Emails**.

```powershell
$nome = Read-Host "Nome que deve aparecer no commit"
$emailGit = Read-Host "Email noreply da sua conta GitHub"
git config user.name "$nome"
git config user.email "$emailGit"
git commit -m "Publica CompartScreen 1.0.3 para testes no Windows"
git log -1 --oneline
```

## 3. Enviar e marcar a versão

```powershell
$repo = Read-Host "Cole a URL HTTPS de Quick setup"
git remote add origin "$repo"
git push -u origin main
git tag -a v1.0.3 -m "CompartScreen 1.0.3"
git push origin v1.0.3
```

Use o login do Git Credential Manager se solicitado. Abra **Code** e confira o README. Em **Actions → Windows**, confira a execução associada à tag. Se o projeto **já tem repositório**, copie os arquivos atualizados para um clone dele, preserve a pasta .git e faça um novo commit em sua branch. Use o remote existente. Preserve as tags das versões antigas.

## 4. Publicar os arquivos para os jogadores

1. Abra **Releases → Draft a new release** e escolha a tag existente **v1.0.3**.
2. Use o título **CompartScreen 1.0.3 para Windows x64** e marque **Set as a pre-release** para a rodada de testes.
3. Em **Attach binaries**, anexe **CompartScreen-1.0.3-Windows-x64-Portable.zip**, **CompartScreen-1.0.3-Windows-x64-Setup.exe** e **SHA256SUMS-1.0.3.txt**. O GitHub também oferece o código-fonte da tag automaticamente.
4. Sugestão para as notas: “Todos devem atualizar para 1.0.3. O portátil é extraído e aberto; o setup instala o app. Esta versão adiciona áudio por aplicativo em Windows compatível, supressão de ruído opcional, visualização de imagens e exclusão de mensagens. Até 16 pessoas podem entrar. A qualidade de voz e tela em grupo grande está em teste.”
5. Clique em **Publish release**. Abra o link em uma janela privada e teste o download em **Assets**. Envie aos amigos o link dessa página. O domínio da sua VPS também pode apontar para ela.

## 5. Conferir o download

Na pasta dos arquivos baixados:

```powershell
Get-FileHash .\CompartScreen-1.0.3-Windows-x64-Portable.zip -Algorithm SHA256
Get-FileHash .\CompartScreen-1.0.3-Windows-x64-Setup.exe -Algorithm SHA256
Get-Content .\SHA256SUMS-1.0.3.txt
```

Compare cada SHA-256 pelo nome. Se recompilar ou reempacotar, recalcule os hashes dos arquivos que realmente serão publicados. O checksum permite comparar os bytes. A distribuição de teste ainda carece de assinatura Authenticode.

[Documentação de releases do GitHub](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository)
