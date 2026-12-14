# Kanban: 30 contatos por coluna + "Carregar mais" (design curto)

## Intenção
O Kanban de etiquetas (`custom/KanbanIndex.vue`) demora para abrir porque baixa todas as
conversas abertas com etiqueta (até ~1.000, em lotes de 25) antes de mostrar o quadro.
Objetivo: abrir rápido mostrando só os 30 contatos mais recentes de cada coluna, com um
botão "Carregar mais" abaixo do último card que busca os próximos no servidor.

## Metas / não-metas
- Meta: carregamento inicial leve (poucas requisições por coluna, em paralelo).
- Meta: "Carregar mais" por coluna, independente das outras.
- Não-meta: mudar o backend ou o tamanho de página global da API.
- Anti-meta: card aparecer em coluna errada ou duplicado entre colunas.

## Abordagens consideradas
1. Limitar só o que aparece na tela (continua baixando tudo). Mantém busca/filtros/contagem
   exatos, mas não acelera o download.
2. **Buscar no servidor só 30 por coluna (escolhida pelo usuário).** Carregamento inicial muito
   mais rápido; busca e filtros passam a valer só para o que já foi carregado.

## Design
- **Busca por coluna:** cada coluna visível faz sua própria busca
  (`labels=[coluna]`, `status=open`, ordem padrão = atividade mais recente). Colunas buscadas em
  paralelo, no máximo 6 ao mesmo tempo.
- **Regra da última etiqueta (mantida):** o card só aparece na coluna da sua última etiqueta.
  Como a API devolve conversas com a etiqueta em qualquer posição, a coluna continua pedindo
  páginas (25 por página, tamanho fixo da API) até juntar 30 cards que são dela ou acabar a
  lista. O que sobrar da última página fica guardado para o próximo "Carregar mais".
- **"Carregar mais":** botão abaixo do último card; traz mais 30 (mesma regra). Mostra
  carregando enquanto busca; some quando a coluna acabou. Erro: mantém o botão para tentar
  de novo.
- **Ordem:** atividade mais recente primeiro (horário mostrado no card); cards carregados
  depois entram no final. Card arrastado entra no topo da coluna destino (como hoje).
- **Contador no topo da coluna:** número de cards carregados, com "+" quando há mais no
  servidor (ex.: `30+`). Com filtro ativo: `filtrados/carregados`. *(Decisão do builder: o
  total exato não é obtenível barato, porque a contagem da API inclui conversas cuja última
  etiqueta é de outra coluna.)*
- **Filtros (busca, responsável, data na etiqueta):** continuam no navegador e valem para os
  cards já carregados. O botão "Carregar mais" continua disponível com filtro ativo.
- **Atualizar:** volta cada coluna visível para os primeiros 30. Coluna oculta é buscada ao
  ser reexibida (como hoje).
- **Duplicatas:** ao carregar mais, ignora conversa que já está na coluna.

## Deixado para o builder
- Estrutura interna do estado por coluna (página atual, sobra, `hasMore`).
- Visual do botão seguindo o estilo existente dos botões do Kanban.
