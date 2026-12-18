// Etiquetas de sistema da plataforma (gatilhos `acao-*`, estados `estado-*` e
// `visita-confirmar-data`). Elas existem para a automação, não para o quadro: na primeira vez
// que o Kanban vê cada uma, a coluna nasce oculta. O conjunto "já tratadas" fica salvo, então
// se o usuário reexibir a coluna no gerenciador ela não volta a ser ocultada.

const SYSTEM_PREFIXES = ['acao-', 'estado-'];
const SYSTEM_TITLES = ['visita-confirmar-data'];

export const isSystemLabel = title => {
  if (typeof title !== 'string') return false;
  const t = title.toLowerCase();
  return (
    SYSTEM_TITLES.includes(t) || SYSTEM_PREFIXES.some(p => t.startsWith(p))
  );
};

// Recebe os títulos atuais e os conjuntos salvos; devolve conjuntos novos (não altera os
// recebidos) e `changed` indicando se há algo a salvar.
export const applySystemLabelDefaults = ({ titles, hidden, defaulted }) => {
  const nextHidden = new Set(hidden);
  const nextDefaulted = new Set(defaulted);
  let changed = false;
  titles.forEach(title => {
    if (!isSystemLabel(title) || nextDefaulted.has(title)) return;
    nextDefaulted.add(title);
    nextHidden.add(title);
    changed = true;
  });
  return { hidden: nextHidden, defaulted: nextDefaulted, changed };
};
