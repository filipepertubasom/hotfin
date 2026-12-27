/* Caderneta — guia Ajuda: manual com busca.
   Carregado antes do app.js. Nada aqui roda ao carregar: as funções do app
   (go, openShare, openLixeira...) só são chamadas quando a pessoa toca. */

const AJUDA_PASSOS = [
  { t: 'Instale na tela do celular', d: 'Assim ele abre como aplicativo, em tela cheia e sem internet.', b: 'Como instalar', ir: () => abrirTopico('instalar') },
  { t: 'Cadastre suas contas e cartões', d: 'Conta corrente, poupança e cada cartão com o dia que vira e o dia do pagamento.', b: 'Abrir Contas', ir: () => go('contas') },
  { t: 'Ajuste categorias e limites', d: 'O limite de cada categoria é quanto você pretende gastar nela por mês.', b: 'Abrir categorias', ir: () => openCats('out') },
  { t: 'Lance o que já está combinado', d: 'Salário, aluguel, escola, contas fixas e parcelas: pelo +, com "Todo mês" ou "Parcelado".', b: 'Lançar agora', ir: () => openEntry(null) },
  { t: 'Use em dois celulares', d: 'Em Ajustes › Compartilhar. Se você entrou por um convite, já está tudo ligado.', b: 'Compartilhar', ir: () => (CFG.scriptUrl ? openShare() : go('ajustes')) }
];

const MANUAL = [
  /* ---------------- o básico ---------------- */
  { id: 'como', s: 'O básico', t: 'Como a Caderneta funciona', k: 'ideia geral começar orçamento previsto realizado',
    h: `<p>Você anota o que <b>vai</b> acontecer no mês (previsto) e marca quando <b>aconteceu</b> (realizado). Com isso o app mostra quanto deve sobrar neste mês e nos próximos.</p>
      <ol class="passos"><li>No começo do mês, lance o que já está combinado: salário, contas fixas, parcelas.</li>
      <li>Ao longo do mês, lance os gastos do dia a dia e dê baixa nos previstos que aconteceram.</li>
      <li>Acompanhe a sobra na guia Mês e os próximos meses na Projeção.</li></ol>` },
  { id: 'instalar', s: 'O básico', t: 'Instalar na tela do celular', k: 'instalar ícone atalho tela inicial iphone android chrome safari aplicativo',
    h: `<p><b>iPhone (Safari):</b> abra o endereço da Caderneta, toque em Compartilhar (o quadrado com a seta) e em <b>Adicionar à Tela de Início</b>.</p>
      <p><b>Android (Chrome):</b> abra o endereço, toque no menu ⋮ e em <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>.</p>
      <p>Depois disso, abra sempre pelo ícone: o app fica em tela cheia e funciona sem internet.</p>` },
  { id: 'versao', s: 'O básico', t: 'Versão do app e atualização', k: 'versão atualizar atualização nova data número',
    h: `<p>O número e a data da versão aparecem na tela do PIN e em Ajustes. Quando há versão nova, o app baixa e recarrega sozinho, desde que nenhuma tela esteja aberta. Para procurar na hora, toque em <b>Versão</b>, em Ajustes.</p>`,
    ir: ['Abrir Ajustes', () => go('ajustes')] },
  { id: 'voltar', s: 'O básico', t: 'Voltar e sair no Android', k: 'voltar gesto botão sair fechar android tela anterior',
    h: `<p>O gesto ou botão de voltar do Android fecha a tela aberta ou leva à guia de antes. Na guia Mês, o app pergunta se você quer sair: volte mais uma vez para sair, ou toque em <b>Continuar no app</b>.</p>` },
  { id: 'guias', s: 'O básico', t: 'O que tem em cada guia', k: 'menu navegação barra abas guias telas engrenagem setas',
    h: `<ul class="passos"><li><b>Mês:</b> resumo do mês, avisos, cartões, projetos e para onde foi o dinheiro.</li>
      <li><b>Extrato:</b> todos os lançamentos do mês, com busca e filtros.</li>
      <li><b>Lançar</b> (o + no começo da barra): nova despesa, receita ou transferência.</li>
      <li><b>Projeção:</b> quanto deve haver nas contas no fim de cada um dos próximos 12 meses.</li>
      <li><b>Contas:</b> saldo e extrato de cada conta, conferência com o banco, faturas dos cartões e o botão Pagar.</li>
      <li><b>Ajuda:</b> este manual.</li></ul>
      <p>No topo, as setas trocam o mês e a engrenagem abre os <b>Ajustes</b>. Bolinha vermelha na engrenagem quer dizer que há pendências.</p>` },

  /* ---------------- lançar ---------------- */
  { id: 'lancar', s: 'Lançar', t: 'Lançar uma despesa ou receita', k: 'novo gasto compra salário entrada adicionar botão mais pago recebido',
    h: `<ol class="passos"><li>Toque em <b>Lançar</b>, o + no começo da barra de baixo.</li>
      <li>Escolha <b>Despesa</b>, <b>Receita</b> ou <b>Transferência</b> e digite o valor.</li>
      <li>Confira a data no topo (Hoje, Ontem ou outra), a categoria, a conta ou o cartão e quem lançou.</li>
      <li>Toque em <b>Revisar</b>, confira o resumo e salve.</li></ol>
      <p>Data de hoje ou passada entra como <b>Pago/Recebido</b>; data futura entra como <b>Previsto</b>. Dá para trocar na própria tela.</p>`,
    ir: ['Lançar agora', () => openEntry(null)] },
  { id: 'cartao', s: 'Lançar', t: 'Compra no cartão de crédito', k: 'cartão crédito fatura mês seguinte vira fechamento',
    h: `<p>Escolha o cartão em <b>Conta ou cartão</b>. O app mostra em qual fatura a compra cai e em qual mês do orçamento ela conta.</p>
      <p>A compra conta no <b>mês em que a fatura vence</b>, não no dia da compra. Por isso, uma compra feita depois do dia que vira aparece no orçamento do mês seguinte.</p>`,
    ir: ['Ver os cartões', () => go('contas')] },
  { id: 'parcelado', s: 'Lançar', t: 'Compra parcelada', k: 'parcelas prestação vezes parcela de carnê',
    h: `<ol class="passos"><li>No lançamento, em <b>Repetição</b>, escolha <b>Parcelado</b>.</li>
      <li>Informe a parcela atual e o total (ex.: 1 de 10).</li>
      <li>Digite o valor de <b>cada parcela</b>, não o total da compra.</li></ol>
      <p>O app cria uma parcela por mês. No cartão, cada parcela conta no mês da sua fatura.</p>` },
  { id: 'repetir', s: 'Lançar', t: 'Conta que se repete todo mês', k: 'fixa recorrente mensal aluguel escola assinatura salário repetição série repetir',
    h: `<p>Em <b>Repetição</b>, escolha <b>Todo mês</b> e quantas vezes (3, 6, 12 ou 24). O app cria um previsto por mês, na mesma data.</p>
      <p>Para mudar depois, edite um deles: o app pergunta se a mudança vale só para ele ou também para os próximos.</p>` },
  { id: 'transf', s: 'Lançar', t: 'Transferência entre contas', k: 'transferir poupança aplicação investimento mover dinheiro pix entre contas',
    h: `<p>No <b>+</b>, escolha <b>Transferência</b>, o valor, de onde sai e para onde entra. Ela muda o saldo das duas contas e não conta como gasto nem como receita.</p>` },
  { id: 'compor', s: 'Lançar', t: 'Detalhar um valor em itens', k: 'composição itens detalhe mercado nota principal dividir',
    h: `<p>Em <b>O que compõe este valor</b>, toque em <b>+ item</b> e anote cada parte com o seu valor (ex.: mercado, farmácia).</p>
      <p>Depois escolha se vale o <b>principal</b> (o valor digitado) ou o <b>detalhe</b> (a soma dos itens). O app mostra a diferença entre os dois.</p>` },
  { id: 'revisar', s: 'Lançar', t: 'Conferir antes de salvar', k: 'revisão resumo confirmar conferir',
    h: `<p>Todo lançamento novo passa pela tela <b>Confira antes de salvar</b>: valor, data, conta, mês do orçamento, se abate da reserva e, se for de projeto, quanto sobra no mês do projeto.</p>
      <p>Se algo estiver errado, toque em <b>Voltar</b> e corrija.</p>` },
  { id: 'baixar', s: 'Lançar', t: 'Dar baixa: marcar que aconteceu', k: 'baixa baixar pago recebido realizado previsto círculo bolinha valor diferente confirmar',
    h: `<ol class="passos"><li>Na lista, toque no <b>círculo à esquerda</b> do lançamento previsto.</li>
      <li>Confira o valor e a data reais e salve.</li></ol>
      <p>Se o valor real for diferente, o lançamento fica com o valor real e o app guarda o previsto original. Tocar no círculo de um realizado volta ele para previsto.</p>
      <p>Pagou a conta com o cartão de crédito? Veja <b>Paguei uma conta prevista no cartão</b>.</p>` },
  { id: 'baixa-cartao', s: 'Lançar', t: 'Paguei uma conta prevista no cartão', k: 'pagar conta boleto pix cartão crédito taxa juros fatura previsto baixa trocar cartão',
    h: `<ol class="passos"><li>Toque no <b>círculo à esquerda</b> da despesa prevista.</li>
      <li>Em <b>Como pagou?</b>, escolha <b>No cartão de crédito</b> e o cartão.</li>
      <li>Confira a taxa e o total. O app sugere o previsto mais 5%; troque pela taxa ou pelo total exato que o app de pagamento mostrar.</li>
      <li>Veja em que fatura a compra cai e toque em <b>Lançar no cartão</b>.</li></ol>
      <p>A despesa vira compra no cartão escolhido. Pelo dia que vira e pelo dia do pagamento do cartão, ela entra na fatura certa e passa para o orçamento do mês em que essa fatura vence. O valor previsto e a taxa ficam anotados no lançamento.</p>
      <p>A taxa de pagar boleto ou pix com cartão costuma ficar entre 3% e 5% à vista, conforme o app; parcelado custa mais. O app lembra a última taxa usada em cada cartão.</p>
      <p>Errou? Toque de novo no círculo: o lançamento volta para a conta de antes, como previsto, com o valor e a data de antes.</p>` },
  { id: 'editar', s: 'Lançar', t: 'Corrigir ou excluir um lançamento', k: 'editar alterar mudar apagar excluir errado corrigir',
    h: `<p>Toque no lançamento para abrir a edição, mude o que precisar e toque em <b>Salvar</b>.</p>
      <p>Para apagar, use <b>Excluir</b> no fim da tela. Numa série ou parcelado, o app pergunta se exclui só este ou também os próximos. Excluiu sem querer? Veja a <b>Lixeira</b>.</p>`,
    ir: ['Abrir a Lixeira', () => openLixeira()] },

  /* ---------------- mês ---------------- */
  { id: 'tresmeses', s: 'Guia Mês', t: 'Nas contas no fim do mês', k: 'projeção tela inicial mês passado fechou anterior próximo mês previsto saldo fim',
    h: `<p>No topo da guia <b>Mês</b> você vê quanto há nas contas no fim do mês escolhido, do anterior e do seguinte. Mês que já passou mostra como <b>fechou</b>; o atual e os próximos, o que está <b>previsto</b>.</p>
      <p>Embaixo de cada valor está quanto o saldo sobe ou desce no mês. O previsto é a mesma conta da guia Projeção: parte do saldo de hoje e aplica previstos, faturas, reserva, projetos e atrasados.</p>
      <p>Os meses que já fecharam dependem de as contas estarem conferidas. Toque num mês, ou use as setas do topo, para mudar.</p>` },
  { id: 'resumo', s: 'Guia Mês', t: 'Resumo do mês', k: 'realizado entrou saiu sobra prevista receitas despesas orçado topo',
    h: `<p>Na guia <b>Mês</b>, <b>Realizado</b> é o que já entrou menos o que já saiu. <b>Entrou</b> e <b>Saiu</b> mostram cada lado, e <b>Sobra prevista</b> conta também o que ainda está previsto.</p>
      <p><b>Saldo hoje nas contas</b> é quanto deveria haver no banco agora, somando as contas, qualquer que seja o mês escolhido. Toque para abrir Contas e conferir.</p>
      <p>Em <b>Receitas</b> e <b>Despesas</b> você vê o realizado contra o orçado do mês; logo abaixo, o que resta da reserva, a sobra e o fluxo + mensais.</p>` },
  { id: 'sobra', s: 'Guia Mês', t: 'Sobra para guardar ou investir', k: 'sobra guardar investir economizar livre saldo final',
    h: `<p>É o que fica livre no mês: receitas orçadas menos despesas orçadas, menos o que ainda está reservado para outras despesas e para projetos.</p>
      <p>Se ficar negativa, o mês está planejado para gastar mais do que entra.</p>` },
  { id: 'avisos', s: 'Guia Mês', t: 'A acontecer e Já aconteceu', k: 'atrasado vencido hoje próximos 7 dias aviso lembrete acontecer aconteceu',
    h: `<p>No início da guia Mês, <b>A acontecer</b> mostra os previstos vencidos (até 90 dias atrás) e os que vencem nos próximos 7 dias. <b>Já aconteceu</b> mostra os realizados recentes.</p>
      <p>Dá para dar baixa ou corrigir direto dali.</p>` },
  { id: 'dias', s: 'Guia Mês', t: 'Os dias do mês', k: 'colunas gráfico dia filtrar barras',
    h: `<p>Cada coluna é um dia do mês. Toque num dia para ver só os lançamentos dele, e em <b>ver o mês</b> para voltar.</p>` },
  { id: 'paraonde', s: 'Guia Mês', t: 'Para onde foi', k: 'categorias gastos porcentagem onde gastei',
    h: `<p>Lista as categorias do mês com o total gasto em cada uma e quanto ela representa dos gastos do mês. Toque numa categoria para ver no Extrato os lançamentos que formam o total.</p>` },

  /* ---------------- orçamento ---------------- */
  { id: 'categorias', s: 'Orçamento', t: 'Categorias e limites', k: 'limite teto orçamento categoria criar renomear entrada gasto',
    h: `<p>Em Ajustes › <b>Categorias e limites</b> você cria e renomeia categorias e define o <b>limite mensal</b> de cada categoria de gasto.</p>
      <p>Ali também escolhe se os lançamentos novos da categoria abatem da reserva de outras despesas.</p>`,
    ir: ['Abrir categorias', () => openCats('out')] },
  { id: 'reserva', s: 'Orçamento', t: 'Reserva de outras despesas', k: 'reserva outras despesas dia a dia ainda reservado abate padaria farmácia',
    h: `<p>É um valor separado por mês para os gastos do dia a dia que você não planeja um a um (padaria, farmácia, presentes).</p>
      <p>Toda despesa nova abate dessa reserva no mês em que conta, a não ser que você marque <b>Não</b> em <b>Abate das outras despesas</b> ou que ela seja de um projeto.</p>
      <p>Na guia Mês, seção <b>Outras despesas</b>: toque em <b>Ainda reservado</b> para ver o que já abateu, e em <b>reserva R$ …</b> para mudar o valor só daquele mês. O valor padrão fica em Ajustes › Outras despesas.</p>` },
  { id: 'projetos', s: 'Orçamento', t: 'Projetos: obra, viagem, festa', k: 'projeto obra reforma viagem festa orçamento mês a mês itens planejar meses',
    h: `<ol class="passos"><li>Crie o projeto em Mês › Projetos › <b>+ novo projeto</b> (ou em Ajustes › Projetos).</li>
      <li>Em <b>Planejar meses</b>, diga quanto pretende gastar em cada mês. Esse valor já sai da sobra do mês.</li>
      <li>Ao lançar uma despesa, escolha o projeto. Ela consome o mês em que conta (no cartão, cada parcela no seu mês).</li></ol>
      <p>Se o mês do projeto não tiver saldo, o app avisa e pede para aumentar o orçamento daquele mês antes de salvar.</p>`,
    ir: ['Abrir projetos', () => openProjList()] },
  { id: 'fluxo', s: 'Orçamento', t: 'Fluxo + mensais', k: 'fluxo mensais acumulado planilha ponto de partida',
    h: `<p>É o acumulado do planejado, como na planilha: parte de um saldo inicial e soma, mês a mês, o total orçado menos a reserva e os projetos que ainda restam.</p>
      <p>Por isso ele não é igual à <b>Sobra prevista</b>: a sobra é só do mês, e o fluxo + mensais carrega os meses anteriores. A conta é: fluxo + mensais do mês = o do mês anterior + a sobra prevista do mês.</p>
      <p>Ele também não bate com o saldo das contas no meio do mês: o saldo é o de hoje, e o fluxo + mensais já conta tudo o que ainda está previsto até o fim do mês.</p>
      <p>Aparece no resumo da guia Mês e em cada mês da Projeção. O ponto de partida fica em Ajustes › Outras despesas.</p>` },

  /* ---------------- contas e cartões ---------------- */
  { id: 'contas', s: 'Contas e cartões', t: 'Cadastrar conta ou cartão', k: 'banco conta corrente poupança novo cartão adicionar saldo inicial limite',
    h: `<p>Na guia <b>Contas</b>, toque em <b>Adicionar conta ou cartão</b>.</p>
      <p>Para conta, informe o <b>saldo inicial</b>. Para cartão, o <b>dia que vira</b>, o <b>dia do pagamento</b> e, se quiser, o limite.</p>
      <p>Não usa mais uma conta? Em <b>Editar conta</b>, marque <b>Não</b> em <b>Aparece ao lançar</b>.</p>`,
    ir: ['Abrir Contas', () => go('contas')] },
  { id: 'juntar', s: 'Contas e cartões', t: 'Juntar duas contas que são a mesma', k: 'juntar unir mesclar conta repetida duplicada mesma conta corrente banco',
    h: `<p>Se o app tem duas contas que no banco são uma só, junte em vez de remover: remover deixa os lançamentos dela fora do saldo.</p>
      <ol class="passos"><li>Em <b>Contas</b>, toque na conta que vai sair e em <b>Editar conta</b>.</li>
      <li>Toque em <b>É a mesma que outra conta: juntar</b> e escolha a que fica.</li>
      <li>Confira o saldo inicial e confirme.</li></ol>
      <p>Os lançamentos, inclusive os previstos, passam para a conta que fica. Transferências entre as duas são excluídas. Depois, use <b>Conferir com o banco</b>.</p>
      <p>Se juntou errado, abra a conta que ficou, toque em <b>Editar conta</b> e em <b>Desfazer a junção</b>.</p>`,
    ir: ['Abrir Contas', () => go('contas')] },
  { id: 'vira', s: 'Contas e cartões', t: 'Dia que vira e dia do pagamento', k: 'fechamento vencimento fatura vira melhor dia de compra',
    h: `<p><b>Dia que vira</b> é o fechamento da fatura: compras até esse dia entram na fatura atual; depois dele, na próxima. <b>Dia do pagamento</b> é o vencimento.</p>
      <p>Esses dois dias decidem em que mês do orçamento cada compra conta. Confira no app do banco e acerte em Contas, tocando no cartão.</p>
      <p>Mudar os dias vale para as compras lançadas pela data. As compras que vieram da planilha e as faturas já pagas continuam na fatura com o mesmo vencimento, sem pular de mês.</p>` },
  { id: 'pagar', s: 'Contas e cartões', t: 'Pagar a fatura', k: 'pagar fatura cartão boleto pagamento',
    h: `<ol class="passos"><li>Na guia <b>Contas</b>, toque em <b>Pagar</b> ao lado do cartão.</li>
      <li>Confira o valor pago, a conta de onde sai e a data.</li></ol>
      <p>O pagamento sai do saldo da conta. As compras já contaram no orçamento, então o pagamento não conta de novo como gasto.</p>` },
  { id: 'saldo', s: 'Contas e cartões', t: 'Saldo das contas', k: 'saldo conta quanto tenho depois de pagar',
    h: `<p>A guia Contas soma o saldo realizado das contas e mostra as faturas do mês e quanto fica <b>depois de pagar</b>.</p>
      <p>O saldo de cada conta é o saldo inicial mais tudo o que já foi realizado nela. Toque na conta para ver o extrato dela, com o saldo de cada dia.</p>` },
  { id: 'conferir', s: 'Contas e cartões', t: 'Conferir o saldo com o banco', k: 'conferir conciliar auditar bater saldo banco diferença errado não bate ajuste extrato da conta',
    h: `<ol class="passos"><li>Na guia <b>Contas</b>, toque na conta e em <b>Conferir com o banco</b>.</li>
      <li>Digite o saldo que aparece agora no app do banco, sem o limite do cheque especial nem investimentos.</li>
      <li>Se for igual, a conta fica marcada como conferida. Se não for, o app mostra a diferença e onde procurar.</li></ol>
      <p>Ele aponta previstos sem baixa, faturas vencidas sem pagamento, lançamentos com data futura, possíveis repetidos e os que têm o valor exato da diferença. São pistas: confirme no extrato do banco antes de mudar.</p>
      <p>Da segunda conferência em diante, você só precisa olhar o que mudou desde a última. Uma vez por semana costuma bastar.</p>
      <p>Não achou a causa? <b>Criar ajuste</b> iguala o saldo com um lançamento em "Ajuste de saldo", que conta no mês. Se descobrir o erro depois, exclua o ajuste.</p>`,
    ir: ['Abrir Contas', () => go('contas')] },

  /* ---------------- extrato e projeção ---------------- */
  { id: 'extrato', s: 'Extrato e Projeção', t: 'Buscar e filtrar no Extrato', k: 'buscar procurar pesquisar filtro previsto realizado pessoa lançamentos',
    h: `<p>Na guia <b>Extrato</b>, a busca procura em categoria, conta, observação e projeto. Os filtros mostram <b>Tudo</b>, só <b>Previsto</b> ou só <b>Realizado</b>, e o que cada pessoa lançou.</p>
      <p>Vale para o mês escolhido no topo. O filtro vale enquanto você está no Extrato: ao sair e voltar pela barra de baixo, ele abre limpo.</p>
      <p>Embaixo de cada lançamento aparece quando ele foi lançado e por quem. Nos mais antigos, aparece a primeira alteração conhecida.</p>` },
  { id: 'replanejar', s: 'Extrato e Projeção', t: 'Recebi ou paguei só uma parte', k: 'parcial restante falta receber pagar duplicar replanejar nova data copiar repetir lançamento',
    h: `<p>Dê baixa no previsto com o valor que de fato entrou ou saiu. Se for menor, o app pergunta se o resto ainda vai acontecer: escolha a nova data e ele cria um previsto só com o que falta.</p>
      <p>O mesmo vale ao editar um previsto e diminuir o valor. Para copiar um lançamento inteiro, abra-o e toque em <b>Duplicar para outra data</b>.</p>` },
  { id: 'projecao', s: 'Extrato e Projeção', t: 'Projeção dos próximos meses', k: 'futuro previsão saldo esperado pior mês 12 meses',
    h: `<p>Parte do saldo de hoje nas contas e aplica tudo o que está previsto, mês a mês, pelos próximos 12 meses. Mostra o <b>pior mês</b> e o saldo esperado no fim de cada mês.</p>
      <p>O mês atual inclui os <b>atrasados</b>: previstos sem baixa e faturas em aberto de meses anteriores, até 90 dias atrás.</p>
      <p>Toque num mês para abrir o extrato dele.</p>` },

  /* ---------------- compartilhar ---------------- */
  { id: 'sync', s: 'Compartilhar e sincronizar', t: 'Como funciona a sincronização', k: 'sincronizar nuvem google drive servidor automático internet fila enviar',
    h: `<p>Os dados ficam no celular e numa cópia no Google Drive de quem configurou a Caderneta. Com <b>Sincronizar sozinho</b> ligado, o app envia as alterações 15 segundos depois de cada mudança, ao abrir e ao voltar para o app.</p>
      <p>No orçamento separado, essa cópia vai embaralhada com a senha de quem usa: quem configurou a Caderneta guarda o arquivo, mas não lê.</p>
      <p>Sem internet, o que você lança fica numa fila e vai na próxima sincronização. Em Ajustes › Sincronizar você vê quantas alterações faltam enviar.</p>` },
  { id: 'mesmo', s: 'Compartilhar e sincronizar', t: 'Usar com marido ou esposa (mesmo orçamento)', k: 'compartilhar esposa marido casal mesmo orçamento qr code convite senha dividir',
    h: `<ol class="passos"><li>Em Ajustes › <b>Compartilhar</b>, aba <b>Mesmo orçamento</b>, escolha para quem é (ou toque em <b>+ outra pessoa</b>).</li>
      <li>No outro celular, aponte a câmera para o QR code ou abra o link.</li>
      <li>A pessoa digita a mesma senha, uma vez só.</li></ol>
      <p>Os dois veem e alteram tudo. A senha nunca vai no link: passe pessoalmente, nunca por mensagem.</p>`,
    ir: ['Compartilhar', () => (CFG.scriptUrl ? openShare('mesmo') : go('ajustes'))] },
  { id: 'separado', s: 'Compartilhar e sincronizar', t: 'Orçamento separado para pai, mãe, amigos', k: 'pai mãe amigos família parente separado próprio convite outro orçamento usar começar',
    h: `<ol class="passos"><li>Em Ajustes › Compartilhar, aba <b>Orçamento separado</b>, toque em <b>Gerar convite</b>.</li>
      <li>Envie o link ou mostre o QR code. A pessoa abre, escolhe o nome e <b>cria a senha dela</b>.</li></ol>
      <p>Ela começa com um orçamento vazio, só dela. Ela não vê o seu, e a sua senha não abre o dela.</p>
      <p>Para ela dividir com quem mora junto, ela mesma compartilha pelo app dela, em Ajustes › Compartilhar, e a outra pessoa entra com a mesma senha.</p>
      <p>Os dados dela saem do celular <b>embaralhados com a senha dela</b>: o arquivo fica no seu Google Drive, mas nem você consegue ler.
      Você também não sabe a senha dela e não consegue trocá-la: se ela esquecer, o jeito é um convite novo, com orçamento vazio.</p>`,
    ir: ['Gerar convite', () => (CFG.scriptUrl ? openShare(CFG.book ? 'mesmo' : 'novo') : go('ajustes'))] },
  { id: 'protegido', s: 'Compartilhar e sincronizar', t: 'Dados embaralhados no orçamento separado', k: 'criptografia embaralhado protegido privacidade ninguém ler drive dono trancado cadeado segurança acesso quem enviou convite vê',
    h: `<p>No orçamento separado (pai, mãe, amigos), cada lançamento sai do celular embaralhado com a senha do orçamento. O arquivo no Google Drive de quem enviou o convite guarda só números e letras sem sentido.</p>
      <p><b>Quem enviou o convite não tem acesso aos seus dados.</b> Não lê valores, nomes, categorias nem quem lançou, não sabe a sua senha e não consegue trocá-la nem recuperá-la.
      Na lista dele aparecem só o nome que ele deu ao convite, quando foi criado e o último acesso. Como o arquivo está no Drive dele, ele pode apagar o orçamento, mas não ler.</p>
      <p>Só abre quem tem a senha. Por isso: <b>guarde a senha</b>. Se ela for esquecida em todos os celulares, não há como recuperar os dados.</p>
      <p>Use uma senha longa, como uma frase de 3 ou 4 palavras: senha curta é mais fácil de descobrir.</p>
      <p>O que já estava lançado não se perde: na primeira sincronização depois da atualização, o app manda tudo de novo, já embaralhado.</p>
      <p>O orçamento principal, de quem configurou a Caderneta no próprio Drive, continua como sempre.</p>` },
  { id: 'juntos', s: 'Compartilhar e sincronizar', t: 'Dois celulares editando ao mesmo tempo', k: 'conflito ao mesmo tempo dois celulares simultâneo junta alteração perdida comparar',
    h: `<p>Se vocês dois mexem no mesmo lançamento, o app junta: o que só você mudou fica, e o que só a outra pessoa mudou entra.</p>
      <p>Se os dois mudaram o <b>mesmo campo</b> (o valor, por exemplo), fica a mudança mais recente e a outra aparece em <b>Pendências</b>, com <b>Comparar</b> para escolher qual manter.</p>
      <p>Se um excluiu e o outro alterou, continua excluído, com opção de restaurar.</p>` },
  { id: 'quem', s: 'Compartilhar e sincronizar', t: 'Pessoas e quem lançou', k: 'pessoas quem lançou nome padrão aparelho alterou última alteração',
    h: `<p>Em Ajustes › <b>Quem lança</b> ficam os nomes das pessoas e o padrão deste aparelho, que já vem marcado ao lançar.</p>
      <p>Ao editar um lançamento, o rodapé mostra quem fez a última alteração e quando.</p>` },

  /* ---------------- organização ---------------- */
  { id: 'pend', s: 'Organização e segurança', t: 'Pendências', k: 'pendências configurar bolinha vermelha aviso descartar ajustar',
    h: `<p>Lista o que falta ajustar para os números ficarem certos: dia que vira dos cartões, parcelas sem número, lançamentos sem categoria, projetos sem plano e alterações feitas ao mesmo tempo.</p>
      <p>Resolva pelo botão de cada item ou toque em <b>Descartar</b>.</p>`,
    ir: ['Abrir Pendências', () => openPendencias()] },
  { id: 'lixeira', s: 'Organização e segurança', t: 'Lixeira: restaurar o que foi excluído', k: 'lixeira excluído excluí apagado apaguei sumiu sem querer restaurar recuperar desfazer voltar',
    h: `<p>Em Ajustes › <b>Lixeira</b> ficam os lançamentos, contas, categorias e projetos excluídos nos últimos 60 dias, neste e no outro celular, com quem excluiu e quando.</p>
      <p><b>Restaurar</b> volta o item para os dois celulares.</p>`,
    ir: ['Abrir a Lixeira', () => openLixeira()] },
  { id: 'backup', s: 'Organização e segurança', t: 'Excel e cópia de segurança', k: 'backup excel planilha exportar json restaurar arquivo cópia',
    h: `<p>Em Ajustes › <b>Backup</b>: <b>Exportar para Excel</b> gera uma planilha com os lançamentos, o resumo de cada mês e os projetos.</p>
      <p><b>Baixar cópia em JSON</b> guarda tudo num arquivo. <b>Restaurar de um arquivo</b> traz de volta, sem duplicar contas e categorias de mesmo nome.</p>` },
  { id: 'trocar', s: 'Organização e segurança', t: 'Trocar de celular', k: 'celular novo trocar perdi aparelho reinstalar outro aparelho',
    h: `<p>Num celular que já usa a Caderneta (o antigo, ou o de quem divide com você), abra Ajustes › Compartilhar e escolha <b>Para mim (outro aparelho)</b>.</p>
      <p>No celular novo, aponte a câmera para o QR code e digite a senha. Tudo volta do servidor.</p>` },
  { id: 'apagar', s: 'Organização e segurança', t: 'Apagar os dados deste aparelho', k: 'apagar limpar zerar resetar',
    h: `<p>Ajustes › Backup › <b>Apagar tudo deste aparelho</b> limpa só este celular. Com a sincronização ligada, os dados voltam do servidor na próxima vez.</p>
      <p>Se ainda houver alterações não enviadas, o app avisa antes.</p>` },
  { id: 'pin', s: 'Organização e segurança', t: 'PIN ao abrir o app', k: 'pin senha bloqueio bloquear trancar abrir app código 4 números cadeado privacidade',
    h: `<ol class="passos"><li>Em Ajustes › Segurança, cadastre o <b>e-mail para recuperar o PIN</b>. Chega um código de 6 números para confirmar.</li>
      <li>Toque em <b>PIN ao abrir</b> e digite 4 números duas vezes.</li></ol>
      <p>O app pede o PIN ao abrir e quando você volta depois de 1 minuto fora. Cada celular tem o seu.</p>
      <p>Trocar ou desligar: Ajustes › Segurança › PIN ao abrir (pede o PIN atual).</p>
      <p>O PIN impede que alguém com o seu celular na mão abra o app. Errar 5 vezes faz esperar antes de tentar de novo.</p>`,
    ir: ['Abrir Ajustes', () => go('ajustes')] },
  { id: 'tema', s: 'Organização e segurança', t: 'Tema claro ou escuro', k: 'tema escuro claro cor aparência noite',
    h: `<p>Ajustes › Aparência › <b>Tema</b>: cada toque alterna entre automático (segue o celular), claro e escuro.</p>` },

  /* ---------------- perguntas ---------------- */
  { id: 'fq-senha', s: 'Perguntas frequentes', t: 'Esqueci a senha', k: 'senha esqueci perdi recuperar trocar quem enviou convite',
    h: `<p>Num celular que já entra, abra Ajustes › <b>Senha</b>: ela aparece ali.</p>
      <p>No orçamento separado, só quem usa conhece a senha, e é ela que embaralha os dados. Quem enviou o convite não sabe a senha, não vê os dados e não consegue trocar nem recuperar.
      Se ninguém lembrar, os dados não têm volta: o jeito é começar de novo com um convite novo, vazio.</p>
      <p>A senha não entra? Veja <b>Diz que a senha está errada</b>.</p>
      <p>Esqueceu o PIN de 4 números? Veja <b>Esqueci o PIN</b>.</p>` },
  { id: 'fq-senha-errada', s: 'Perguntas frequentes', t: 'Diz que a senha está errada', k: 'senha errada incorreta inválida não entra não aceita sincronização erro maiúscula acento script',
    h: `<p>No orçamento separado, a senha é a que foi criada no primeiro acesso a ele, e é a mesma em todos os celulares desse orçamento. A senha do orçamento principal (a do script de quem configurou a Caderneta) não abre.</p>
      <p>Num celular que já entra, Ajustes › <b>Senha</b> mostra a senha certa. Confira letras maiúsculas e minúsculas, acentos e se o corretor do teclado trocou alguma palavra. Espaço sobrando no começo ou no fim não atrapalha.</p>
      <p>Para corrigir: Ajustes › <b>Senha</b>, digite de novo e toque em <b>Sincronizar agora</b>.</p>`,
    ir: ['Abrir Ajustes', () => go('ajustes')] },
  { id: 'fq-pin', s: 'Perguntas frequentes', t: 'Esqueci o PIN', k: 'pin esqueci perdi recuperar código email bloqueado',
    h: `<p>Na tela do PIN, toque em <b>Esqueci o PIN</b> › <b>Enviar código</b>. Chega no seu e-mail um código de 6 números (olhe também no spam). Digite no app e crie um PIN novo.</p>
      <p>Sem acesso ao e-mail? Na mesma tela, use a <b>senha do orçamento</b> (a da sincronização).</p>` },
  { id: 'fq-cartao', s: 'Perguntas frequentes', t: 'Por que a compra no cartão foi para o mês seguinte?', k: 'cartão mês seguinte errado fatura',
    h: `<p>Porque ela conta no mês em que a fatura vence. Se a compra foi depois do dia que vira, ela entra na fatura seguinte.</p>
      <p>Confira o dia que vira do cartão na guia Contas.</p>` },
  { id: 'fq-offline', s: 'Perguntas frequentes', t: 'Funciona sem internet?', k: 'offline sem internet sinal avião',
    h: `<p>Sim. Depois de aberto uma vez (ou instalado), o app funciona sem internet. O que você lançar fica na fila e sobe quando a internet voltar.</p>` },
  { id: 'fq-dados', s: 'Perguntas frequentes', t: 'Onde ficam meus dados? Quem mais vê?', k: 'privacidade segurança dados quem vê google drive',
    h: `<p>No seu celular e num arquivo no Google Drive de quem configurou a Caderneta. No app, só entra quem tem o convite e a senha do orçamento.</p>
      <p>No orçamento separado, o arquivo guarda os dados embaralhados com a senha: quem configurou a Caderneta guarda o arquivo, mas não lê nem sabe a senha. Veja <b>Dados embaralhados no orçamento separado</b>.</p>
      <p>A senha nunca vai em link ou QR code. Para ninguém abrir o app no seu celular, ligue o <b>PIN ao abrir</b>.</p>` },
  { id: 'fq-negativa', s: 'Perguntas frequentes', t: 'A sobra do mês ficou negativa', k: 'negativo vermelho estourou faltando dinheiro',
    h: `<p>O mês está planejado para gastar mais do que entra. Veja em <b>Para onde foi</b> o que pesa mais, reduza limites ou a reserva do mês, ou adie despesas previstas.</p>
      <p>A Projeção mostra se algum mês à frente vai ficar no vermelho.</p>` },
  { id: 'fq-errado', s: 'Perguntas frequentes', t: 'Lancei com data, valor ou conta errada', k: 'errado engano corrigir data valor conta',
    h: `<p>Toque no lançamento, corrija e salve. Se ele for de uma série ou parcelado, o app pergunta se a correção vale também para os próximos.</p>` },

  /* ---------------- glossário ---------------- */
  { id: 'glossario', s: 'Glossário', t: 'O que quer dizer cada termo', k: 'glossário termos palavras significado',
    h: `<dl class="glos">
      <dt>Previsto</dt><dd>Lançamento que ainda vai acontecer. Fica com o círculo vazio.</dd>
      <dt>Realizado (pago ou recebido)</dt><dd>Já aconteceu. Mexe no saldo das contas.</dd>
      <dt>Dar baixa</dt><dd>Marcar um previsto como realizado, com o valor real.</dd>
      <dt>Mês do orçamento</dt><dd>O mês em que o lançamento conta. No cartão, é o mês em que a fatura vence.</dd>
      <dt>Dia que vira</dt><dd>Fechamento da fatura do cartão.</dd>
      <dt>Reserva (outras despesas)</dt><dd>Valor separado por mês para os gastos do dia a dia.</dd>
      <dt>Sobra</dt><dd>O que fica livre no mês depois do orçado, da reserva e dos projetos.</dd>
      <dt>Projeto</dt><dd>Orçamento separado, mês a mês, para um objetivo.</dd>
      <dt>Série</dt><dd>Lançamentos criados juntos com "Todo mês".</dd>
      <dt>Pendência</dt><dd>Algo a ajustar para os números ficarem certos.</dd>
      <dt>Fila de envio</dt><dd>Alterações deste celular que ainda não chegaram ao servidor.</dd>
      </dl>` }
];

/* ---------------- busca ---------------- */
/* compara sem acento e sem maiúscula; troca letra por letra para manter as posições */
const ajNorm = s => Array.from(String(s), c => (c.normalize('NFD')[0] || c).toLowerCase()).join('');
let AJ_IDX = null;
function ajIndice() {
  if (!AJ_IDX) AJ_IDX = MANUAL.map(m => ajNorm(`${m.t} ${m.s} ${m.k || ''} ${m.h.replace(/<[^>]+>/g, ' ')}`));
  return AJ_IDX;
}
function ajBuscar(q) {
  /* compara o começo das palavras: "parcelado" acha "parcela", "excluí" acha "excluído" */
  const PARE = new Set(['de', 'da', 'do', 'das', 'dos', 'em', 'no', 'na', 'um', 'uma', 'que', 'com', 'sem', 'para', 'por', 'como', 'meu', 'minha', 'eu',
    'quer', 'quero', 'fazer', 'faco', 'posso', 'consigo', 'onde', 'qual', 'ele', 'ela', 'isso', 'esse', 'essa', 'nao', 'mais', 'tem']);
  const ws = [...new Set(ajNorm(q).split(/[^a-z0-9]+/).filter(w => w.length > 1 && !PARE.has(w)).map(w => w.length > 5 ? w.slice(0, 5) : w))];
  if (!ws.length) return null;
  const idx = ajIndice();
  /* primeiro quem tem a palavra no título, depois nas palavras-chave, depois só no texto */
  const nota = i => ws.reduce((s, w) => s + (ajNorm(MANUAL[i].t).includes(w) ? 10 : ajNorm(MANUAL[i].k || '').includes(w) ? 4 : 1), 0);
  const ordem = l => l.map(i => [i, nota(i)]).sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(x => x[0]);
  const todas = MANUAL.map((m, i) => i).filter(i => ws.every(w => idx[i].includes(w)));
  if (todas.length || ws.length === 1) return { ws, itens: ordem(todas) };
  /* nenhum tópico tem todas as palavras: mostra os que têm mais delas */
  const qt = i => ws.filter(w => idx[i].includes(w)).length;
  const alguma = MANUAL.map((m, i) => i).filter(i => qt(i) > 0)
    .map(i => [i, qt(i) * 100 + nota(i)]).sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(x => x[0]).slice(0, 6);
  return { ws, itens: alguma, parecidos: true };
}
/* destaca as palavras buscadas nos textos já desenhados */
function ajDestacar(root, ws) {
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nos = [];
  while (tw.nextNode()) nos.push(tw.currentNode);
  for (const no of nos) {
    const txt = no.nodeValue, n = ajNorm(txt);
    const marcas = [];
    for (const w of ws) { let p = n.indexOf(w); while (p >= 0) { marcas.push([p, p + w.length]); p = n.indexOf(w, p + w.length); } }
    if (!marcas.length) continue;
    marcas.sort((a, b) => a[0] - b[0]);
    const frag = document.createDocumentFragment();
    let at = 0;
    for (const [i, f] of marcas) {
      if (i < at) continue;
      frag.append(txt.slice(at, i));
      const m = document.createElement('mark'); m.textContent = txt.slice(i, f); frag.append(m);
      at = f;
    }
    frag.append(txt.slice(at));
    no.parentNode.replaceChild(frag, no);
  }
}

/* ---------------- tela ---------------- */
let ajAbrir = null;   /* tópico para abrir e rolar até ele */
function abrirTopico(id) {
  ajAbrir = id; state.qa = '';
  if (state.tab === 'ajuda') renderAjuda(); else go('ajuda');
}
function ajTopico(m, i, aberto, comSecao) {
  return `<details class="aj" id="aj-${m.id}"${aberto ? ' open' : ''}>
    <summary>${comSecao ? `<span class="aj-s">${esc(m.s)}</span>` : ''}<span>${esc(m.t)}</span></summary>
    <div class="aj-b">${m.h}${m.ir ? `<button class="chip sm aj-ir" data-ir="${i}">${esc(m.ir[0])} ›</button>` : ''}</div>
  </details>`;
}
function renderAjuda() {
  if (!CFG.ajudaVista) { CFG.ajudaVista = true; saveCfg(); }
  document.querySelector('nav.tabs button[data-tab="ajuda"]')?.classList.remove('novo');
  const q = state.qa || '';
  const r = ajBuscar(q);
  let corpo;
  if (r) {
    corpo = r.itens.length
      ? `<p class="note" style="margin:2px 2px 10px">${r.parecidos ? 'Nenhum tópico tem todas as palavras. Os mais próximos:' : r.itens.length + ' resultado' + (r.itens.length > 1 ? 's' : '')}</p>
         <div class="aj-list">${r.itens.map(i => ajTopico(MANUAL[i], i, true, true)).join('')}</div>`
      : `<div class="empty"><div class="e1">Nada encontrado</div><div class="e2">Tente outra palavra, como "fatura", "parcela" ou "senha".</div></div>`;
  } else {
    const secoes = [...new Set(MANUAL.map(m => m.s))];
    corpo = `
      <div class="card aj-ini">
        <div class="aj-h">Primeiros passos</div>
        <p class="note" style="margin:2px 0 10px">Para quem está começando: faça nesta ordem.</p>
        <ol class="aj-passos">${AJUDA_PASSOS.map((p, i) => `<li><div><b>${esc(p.t)}</b><div class="aj-d">${esc(p.d)}</div></div>
          <button class="chip sm" data-passo="${i}">${esc(p.b)}</button></li>`).join('')}</ol>
      </div>
      <div class="chips wrap" style="margin:14px 0 4px">${secoes.map(s => `<button class="chip sm" data-sec="${esc(s)}">${esc(s)}</button>`).join('')}</div>
      ${secoes.map(s => `<div class="sect" data-secao="${esc(s)}">
        <div class="sect-h"><h2>${esc(s)}</h2></div>
        <div class="aj-list">${MANUAL.map((m, i) => m.s === s ? ajTopico(m, i, m.id === ajAbrir, false) : '').join('')}</div>
      </div>`).join('')}`;
  }
  $('#v-ajuda').innerHTML = `
    <div class="field" style="margin-top:5px">
      <input id="qa" type="search" placeholder="Pesquisar: fatura, parcela, senha…" value="${esc(q)}" autocomplete="off">
    </div>
    ${corpo}
    <p class="note" style="text-align:center;margin:18px 0 8px">Não achou? Pergunte a quem compartilhou a Caderneta com você.</p>`;

  const v = $('#v-ajuda');
  if (r) ajDestacar(v.querySelector('.aj-list') || v, r.ws);
  const qa = $('#qa');
  qa.oninput = () => { state.qa = qa.value; const p = qa.selectionStart; renderAjuda(); const n = $('#qa'); n.focus(); n.setSelectionRange(p, p); };
  v.querySelectorAll('[data-ir]').forEach(b => b.onclick = () => MANUAL[+b.dataset.ir].ir[1]());
  v.querySelectorAll('[data-passo]').forEach(b => b.onclick = () => AJUDA_PASSOS[+b.dataset.passo].ir());
  /* rola descontando o cabeçalho fixo do topo */
  const rolar = el => el && window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + scrollY - 84) });
  v.querySelectorAll('[data-sec]').forEach(b => b.onclick = () => rolar(v.querySelector(`[data-secao="${b.dataset.sec}"]`)));
  if (ajAbrir) {
    const el = $('#aj-' + ajAbrir); ajAbrir = null;
    if (el) setTimeout(() => rolar(el), 30);
  }
}
