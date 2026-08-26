# Caderneta — controle financeiro do casal

App web instalável no celular. Os dados ficam **no próprio aparelho** (`localStorage`).
O Google Drive é usado só como caixa de correio entre os dois celulares.

## Como a sincronização funciona

Cada aparelho grava **um arquivo só dele** numa pasta do Drive:

```
Caderneta/
  caderneta-a3f81c92.json   ← celular do Filipe
  caderneta-7d20be14.json   ← celular da Mariana
```

Ninguém escreve no arquivo do outro, então **não existe conflito de escrita**.
Ao sincronizar, o app baixa os arquivos dos outros aparelhos e junta os registros:
cada registro tem um `id` e um `updatedAt`, e vence sempre o mais recente.
Exclusão é marcada (`deleted: true`), nunca some do arquivo — é o que faz um apagar
no celular de um refletir no outro.

Se o Drive nunca for configurado, o app funciona normalmente, só que isolado naquele aparelho.

## Passo 1 — Publicar

O login do Google exige HTTPS, então o app precisa de um endereço. GitHub Pages resolve e é grátis.

1. Crie um repositório (pode ser público) e suba estes arquivos na raiz:
   `index.html`, `app.js`, `sw.js`, `manifest.webmanifest`, `icon-*.png`
2. Settings → Pages → Source: `Deploy from a branch`, branch `main`, pasta `/ (root)`
3. Anote o endereço: `https://SEU-USUARIO.github.io/SEU-REPO/`

Para testar antes, `python3 -m http.server 8000` na pasta e abrir `http://localhost:8000`
também funciona — o Google aceita `localhost` como origem.

## Passo 2 — Criar as credenciais do Google

1. [console.cloud.google.com](https://console.cloud.google.com) → criar um projeto (ex.: `caderneta`)
2. **APIs e serviços → Biblioteca** → procurar **Google Drive API** → **Ativar**
3. **Tela de permissão OAuth**
   - Tipo: **Externo**
   - Preencher nome do app e e-mail de contato
   - Escopos: adicionar `https://www.googleapis.com/auth/drive`
   - **Usuários de teste**: adicionar o seu Gmail **e o da Mariana**
   - Deixar em **Testing**. Não precisa de verificação do Google enquanto for teste
     (limite de 100 usuários), e é exatamente o caso aqui.
4. **Credenciais → Criar credenciais → ID do cliente OAuth**
   - Tipo: **Aplicativo da Web**
   - **Origens JavaScript autorizadas**: `https://SEU-USUARIO.github.io`
     (e `http://localhost:8000` se for testar local)
   - Copiar o **ID do cliente** (termina em `.apps.googleusercontent.com`)

> Por que o escopo `drive` inteiro e não `drive.file`? Porque `drive.file` só enxerga
> arquivos que o próprio app criou **para aquele usuário** — o celular da Mariana não
> conseguiria abrir a pasta compartilhada por você. Com o app em Testing e só vocês dois
> como usuários, o escopo amplo é o caminho que realmente funciona.

## Passo 3 — Ligar os dois celulares

**No seu celular:**
1. Abrir o endereço no Chrome/Safari → menu → **Adicionar à tela de início**
2. Abrir o app → **Ajustes → ID do cliente Google** → colar o ID
3. **Reconectar conta Google** → autorizar (vai aparecer aviso de "app não verificado";
   é o seu próprio app, siga em **Avançado → Acessar**)
4. **Sincronizar agora** — isso cria a pasta `Caderneta` no seu Drive
5. No Drive, abrir a pasta → **Compartilhar** com o e-mail da Mariana como **Editora**
6. Copiar o **ID da pasta** da URL (o trecho depois de `/folders/`)

**No celular da Mariana:**
1. Mesmo endereço, adicionar à tela de início
2. **Ajustes → ID do cliente Google** → o mesmo ID
3. **Ajustes → Pasta no Drive → ID da pasta** → colar o ID que você copiou
4. **Ajustes → Padrão neste aparelho** → deixar em `Mariana`
5. **Sincronizar agora**

Pronto. A partir daí é automático: 15 segundos depois de qualquer alteração, e sempre
que o app volta ao primeiro plano.

## O que dá pra fazer

- **Mês** — resultado do mês e a fita de dias: cada coluna é um dia, verde pra cima é
  entrada, vermelho pra baixo é saída. Tocar num dia filtra o extrato.
- **Lançar** (botão +) — teclado numérico grande, depois categoria, conta, quem e data.
  Dois toques e meio para registrar um gasto.
- **Extrato** — busca, filtro por pessoa, agrupado por dia com saldo diário.
- **Contas** — saldo das contas e fatura aberta dos cartões, com dia de fechamento e
  vencimento (compra depois do fechamento cai na fatura do mês seguinte).
- **Limites por categoria** — em Ajustes; viram barras na tela do mês.
- **Backup** — exportar/importar JSON, independente do Drive.

## Coisas que vale saber

- O token do Google vale ~1 hora e se renova sozinho enquanto a sessão do Google estiver
  ativa no navegador. Se aparecer "Sessão do Google expirou", é só tocar em **Reconectar**.
- No iOS, PWA instalada usa um armazenamento separado do Safari. Se instalar depois de já
  ter usado no navegador, os dados não vão junto — sincronize antes, ou use exportar/importar.
- O iOS pode limpar dados de sites não usados por semanas. Com a sincronização ligada isso
  não é problema (os dados voltam do Drive), mas não deixe de configurá-la.
- `Apagar tudo deste aparelho` não apaga do Drive. Para zerar de verdade, apague também os
  arquivos `caderneta-*.json` da pasta.
- Os valores são guardados em centavos (inteiros), então não há erro de arredondamento.

## Onde mexer no código

Tudo em `app.js`, dividido em blocos comentados:

| Bloco | O que tem |
|---|---|
| `util` | formatação de moeda pt-BR e datas |
| `estado` | `localStorage`, `put()`, `softDelete()` |
| `merge` | a regra de junção por `updatedAt` |
| `Google Drive` | OAuth e as chamadas REST |
| `cálculos` | saldos, faturas, totais |
| `view: *` | cada aba |
| `lançar / editar` | o fluxo de dois passos |

As cores e fontes estão nas variáveis CSS no topo do `index.html`.
