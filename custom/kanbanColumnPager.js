// Paginação de uma coluna do Kanban de etiquetas.
//
// A API devolve conversas que têm a etiqueta em QUALQUER posição, em páginas fixas de 25,
// mas o card só pertence à coluna da sua ÚLTIMA etiqueta. Por isso o pager pede páginas até
// juntar `batchSize` conversas da coluna, guarda a sobra para a próxima chamada e limita
// quantas páginas cada chamada pode varrer.

export const COLUMN_BATCH = 30;
export const MAX_PAGES_PER_LOAD = 8;

const belongsTo = (conversation, label) =>
  Array.isArray(conversation.labels) &&
  conversation.labels[conversation.labels.length - 1] === label;

export const createColumnPager = ({
  label,
  fetchPage,
  batchSize = COLUMN_BATCH,
  pageSize = 25,
  maxPagesPerLoad = MAX_PAGES_PER_LOAD,
}) => {
  let nextPage = 1;
  let buffer = [];
  let exhausted = false;
  const seen = new Set();
  let inFlight = null;

  const hasMore = () => buffer.length > 0 || !exhausted;

  const run = async () => {
    const items = buffer.splice(0, batchSize);
    let pagesFetched = 0;
    try {
      while (items.length < batchSize && !exhausted && pagesFetched < maxPagesPerLoad) {
        // eslint-disable-next-line no-await-in-loop
        const payload = (await fetchPage(nextPage)) || [];
        nextPage += 1;
        pagesFetched += 1;
        if (payload.length < pageSize) exhausted = true;
        payload.forEach(conversation => {
          if (seen.has(conversation.id) || !belongsTo(conversation, label)) return;
          seen.add(conversation.id);
          if (items.length < batchSize) items.push(conversation);
          else buffer.push(conversation);
        });
      }
    } catch (error) {
      // Nada se perde: o que já foi coletado volta para a frente da fila, e a página que
      // falhou não avançou `nextPage`, então tentar de novo pede a mesma página.
      buffer = items.concat(buffer);
      throw error;
    }
    return { items, hasMore: hasMore() };
  };

  return {
    loadMore() {
      if (!inFlight) {
        inFlight = run().finally(() => {
          inFlight = null;
        });
      }
      return inFlight;
    },
    get hasMore() {
      return hasMore();
    },
  };
};
