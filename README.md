# Caderneta — planejamento e controle financeiro do casal

App web instalável no celular. Os dados moram no próprio aparelho (`localStorage`).
Um Google Apps Script publicado como aplicativo da web faz o correio entre os celulares.

## O modelo

Todo lançamento nasce **previsto** ou **realizado**. Você cadastra o planejamento
inteiro adiantado e depois só vai marcando o que aconteceu, tocando no círculo à
esquerda no extrato.

A regra que sustenta tudo: **saldo de conta conta só o realizado.** O previsto vive
na projeção. Sem isso, o saldo mostraria dinheiro que ainda não saiu.

### Cartão de crédito

Uma compra no cartão **não** mexe no saldo da conta. Ela entra na fatura da
competência certa, calculada pelo dia de fechamento: compra até o fechamento cai na
fatura daquele mês, depois disso cai na do mês seguinte.

Quem mexe na conta é o **pagamento da fatura**, em Contas → botão Pagar. Aí o valor
sai da conta que você escolher, uma vez só. Dá para pagar parcial: o resto continua
em aberto.

Na projeção, faturas futuras aparecem sozinhas como saída no mês do vencimento. Você
não cadastra nada — se lançar uma compra hoje, o saldo esperado dos próximos meses já
reflete.

### Recorrência

Ao criar um lançamento você escolhe repetir 3, 6 ou 12 vezes. O app cria lançamentos
de verdade, um por mês, amarrados por um id de série. Não é uma regra abstrata: são
registros independentes, então dá para editar só novembro quando a conta de luz vier
mais cara. Ao editar ou excluir um da série, ele pergunta se é só aquele ou também os
seguintes.

### Projeção

Parte do saldo real de hoje e aplica, mês a mês pelos próximos 12: entradas previstas,
saídas previstas e faturas a vencer. O mês atual inclui também os atrasados dos últimos
90 dias (previstos sem baixa e faturas em aberto de meses anteriores). Mostra o saldo esperado no fim de cada mês e
destaca o pior mês do período. Tocar num mês abre o extrato dele.

### Conferência com o banco

Em Contas, tocar numa conta abre o extrato dela, com o saldo de cada dia, e o botão
**Conferir com o banco**. Você digita o saldo do banco e o app compara com o realizado
até hoje. Igual: grava um registro `conf` (um por conta e por dia). Diferente: aponta os
suspeitos. Depois da primeira conferência, só entram na busca os lançamentos criados,
alterados ou excluídos desde a última.

O ajuste de saldo é um lançamento comum, na categoria "Ajuste de saldo", e conta no mês.

## Como os dados circulam

```
celular  --POST-->  Apps Script  -->  caderneta-dados-v2.json (Drive de quem publicou)
         <--------  o que os outros mudaram
```

Cada aparelho manda só o que mudou desde o último envio e recebe de volta o que os
outros mudaram. O merge acontece no servidor: por `id`, vence o maior `updatedAt`.
O transporte usa um contador `_seq` crescente, então não depende dos relógios dos
aparelhos estarem sincronizados.

Os celulares nunca tocam no arquivo do Drive. Só o script abre. É por isso que a
segunda pessoa não precisa de permissão nenhuma no Drive — basta a URL e a senha.

## Configurar

**No Apps Script** (`script.google.com`), um projeto com o `Code.gs` deste repositório:

1. Trocar a constante `PASS` por uma senha sua
2. Rodar a função `autorizar` uma vez e conceder o acesso ao Drive
3. Implantar → Novo → **App da Web**, com **Executar como: eu** e
   **Quem pode acessar: qualquer pessoa**
4. Copiar a URL que termina em `/exec`

**Em cada celular**, abrir o app e ir em Ajustes:

- **Endereço do script** → a URL `/exec`
- **Senha** → a mesma do `PASS`
- **Padrão neste aparelho** → o nome de quem usa aquele celular

Depois é automático: 15 segundos após qualquer alteração, e sempre que o app volta ao
primeiro plano.

> Ao mudar `PASS` ou `FILE_NAME` no script, é preciso **Implantar → Gerenciar
> implantações → editar → Nova versão**. Salvar o código não basta; a URL continua
> servindo a versão implantada.

## Coisas que vale saber

- **Versão do armazenamento.** A v2 usa a chave `caderneta.db.v2` no celular e o
  arquivo `caderneta-dados-v2.json` no Drive. Dados da v1 ficam intactos e ignorados.
- **Tema** em Ajustes: automático (segue o celular), claro ou escuro.
- **Cache.** O service worker guarda a versão anterior. Depois de publicar mudanças,
  feche e reabra o app; pode levar um ciclo para atualizar.
- **Backup.** O botão *Baixar cópia em JSON* não depende do Drive nem do script. Vale
  rodar de vez em quando — se os dois celulares e o arquivo do Drive sumirem juntos,
  não há de onde recuperar.
- Valores são guardados em centavos inteiros, então não há erro de arredondamento.

## Onde mexer

| Bloco em `app.js` | O que tem |
|---|---|
| `util` | moeda pt-BR, datas, competências |
| `estado` | `localStorage`, `put()`, `softDelete()` |
| `merge` | junção por `updatedAt` |
| `sincronização` | a chamada ao Apps Script |
| `cálculos` | saldos, faturas, `projetar()` |
| `view: *` | cada aba |
| `lançar / editar` | fluxo de dois passos, status e séries |
| `pagar fatura` | `openPay()` |

A conferência e o extrato por conta ficam em `conferir.js`; o PIN, em `trava.js`; o
manual da guia Ajuda, em `manual.js`.

Cores e tipografia ficam nas variáveis CSS no topo do `index.html`, com `:root` para o
tema claro e `html[data-theme="dark"]` para o escuro.
