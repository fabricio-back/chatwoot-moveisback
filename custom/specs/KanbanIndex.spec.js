import { mount, flushPromises } from '@vue/test-utils';
import { ref } from 'vue';
import KanbanIndex from '../Index.vue';

const labels = ref([]);
vi.mock('dashboard/composables/store.js', () => ({ useMapGetter: () => labels }));
vi.mock('dashboard/composables/useAccount', () => ({ useAccount: () => ({ accountId: ref(1) }) }));
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('vuex', () => ({ useStore: () => ({ dispatch: vi.fn() }) }));

const conv = (id, lbls) => ({ id, labels: lbls, meta: { sender: { name: `C${id}` } }, timestamp: 1000 - id });

// 60 conversas na etiqueta "A"; API responde em páginas de 25
const serverConvs = { A: Array.from({ length: 60 }, (_, i) => conv(i + 1, ['A'])), B: [] };
const serverGet = (url, { params } = {}) => {
  if (url.endsWith('/conversations')) {
    const list = serverConvs[params.labels[0]] || [];
    const payload = list.slice((params.page - 1) * 25, params.page * 25);
    return Promise.resolve({ data: { data: { payload, meta: {} } } });
  }
  return Promise.resolve({ data: { payload: [] } });
};
const getMock = vi.fn(serverGet);

const cardsIn = (wrapper, title) => {
  const col = wrapper.findAll('[title="Ocultar coluna"]').find(b =>
    b.element.closest('.min-w-\\[272px\\]').textContent.includes(title)
  ).element.closest('.min-w-\\[272px\\]');
  return {
    col,
    count: col.querySelectorAll('[draggable="true"].rounded-lg.bg-n-solid-1').length,
    button: [...col.querySelectorAll('button')].find(b => /Carregar mais|Tentar de novo|Carregando/.test(b.textContent)),
    badge: col.querySelector('span.rounded-full').textContent.trim(),
  };
};

describe('Kanban — 30 por coluna e Carregar mais', () => {
  beforeEach(() => {
    localStorage.clear();
    getMock.mockClear();
    window.axios = { get: getMock, post: vi.fn(() => Promise.resolve({})) };
    labels.value = [];
  });

  const mountBoard = async () => {
    const wrapper = mount(KanbanIndex, { attachTo: document.body, global: { stubs: { Teleport: true } } });
    labels.value = [{ id: 1, title: 'A', color: '#f00' }, { id: 2, title: 'B', color: '#0f0' }];
    await flushPromises();
    await flushPromises();
    return wrapper;
  };

  it('mostra 30 cards, contador 30+ e botão Carregar mais', async () => {
    const wrapper = await mountBoard();
    const a = cardsIn(wrapper, 'A');
    expect(a.count).toBe(30);
    expect(a.badge).toBe('30+');
    expect(a.button.textContent).toContain('Carregar mais');
    const b = cardsIn(wrapper, 'B');
    expect(b.button).toBeUndefined();
    wrapper.unmount();
  });

  it('Carregar mais traz os próximos 30 e some quando acaba', async () => {
    const wrapper = await mountBoard();
    cardsIn(wrapper, 'A').button.click();
    await flushPromises();
    await flushPromises();
    const a = cardsIn(wrapper, 'A');
    expect(a.count).toBe(60);
    expect(a.badge).toBe('60'); // a página 3 veio com menos de 25: acabou
    expect(a.button).toBeUndefined();
    wrapper.unmount();
  });

  it('não duplica card arrastado que volta ao carregar mais', async () => {
    const wrapper = await mountBoard();
    // conversa 45 (ainda não carregada) aparece na coluna B, como se tivesse sido arrastada
    const bTitle = 'B';
    wrapper.vm.$.setupState.columns.B.conversations.unshift(conv(45, ['B']));
    cardsIn(wrapper, 'A').button.click();
    await flushPromises();
    await flushPromises();
    expect(cardsIn(wrapper, 'A').count).toBe(59);
    expect(cardsIn(wrapper, bTitle).count).toBe(1);
    wrapper.unmount();
  });

  it('Atualizar durante Carregar mais descarta a resposta antiga', async () => {
    const wrapper = await mountBoard();
    let release;
    const gate = new Promise(r => { release = r; });
    getMock.mockImplementation((url, opts) =>
      opts?.params?.page === 3 ? gate.then(() => serverGet(url, opts)) : serverGet(url, opts)
    );
    cardsIn(wrapper, 'A').button.click(); // pede a página 3, que fica pendurada
    await flushPromises();
    await wrapper.vm.$.setupState.fetchAll(); // Atualizar: volta aos primeiros 30
    await flushPromises();
    release();
    await flushPromises();
    await flushPromises();
    expect(cardsIn(wrapper, 'A').count).toBe(30);
    getMock.mockImplementation(serverGet);
    wrapper.unmount();
  });

  it('Tentar de novo refaz a carga quando a primeira busca da coluna falhou', async () => {
    let failOnce = true;
    getMock.mockImplementation((url, opts) => {
      if (failOnce && opts?.params?.labels?.[0] === 'A') {
        failOnce = false;
        return Promise.reject(new Error('rede'));
      }
      return serverGet(url, opts);
    });
    const wrapper = await mountBoard();
    const failed = cardsIn(wrapper, 'A');
    expect(failed.count).toBe(0);
    expect(failed.button.textContent).toContain('Tentar de novo');
    failed.button.click();
    await flushPromises();
    await flushPromises();
    expect(cardsIn(wrapper, 'A').count).toBe(30);
    getMock.mockImplementation(serverGet);
    wrapper.unmount();
  });

  it('não apaga a data de etiqueta de card antigo ainda não carregado', async () => {
    const old = Math.floor(Date.now() / 1000) - 100 * 24 * 3600;
    // conversa 45 está na coluna A, depois dos 30 primeiros
    localStorage.setItem('kanban-labelEnteredAt-1', JSON.stringify({ 45: old }));
    const wrapper = await mountBoard();
    expect(cardsIn(wrapper, 'A').count).toBe(30);
    expect(JSON.parse(localStorage.getItem('kanban-labelEnteredAt-1'))['45']).toBe(old);
    wrapper.unmount();
  });
});

describe('Kanban: etiquetas de sistema nascem ocultas', () => {
  const sysLabels = [
    { id: 1, title: 'A', color: '#f00' },
    { id: 2, title: 'B', color: '#0f0' },
    { id: 3, title: 'estado-triagem', color: '#00f' },
    { id: 4, title: 'acao-agendar', color: '#00f' },
    { id: 5, title: 'visita-confirmar-data', color: '#00f' },
  ];
  const SYS = ['estado-triagem', 'acao-agendar', 'visita-confirmar-data'];
  const columnTitles = wrapper =>
    wrapper.findAll('[title="Ocultar coluna"]').map(b =>
      b.element.closest('.min-w-\\[272px\\]').textContent
    );
  const fetchedLabels = () => [
    ...new Set(getMock.mock.calls.filter(([url]) => url.endsWith('/conversations')).map(([, o]) => o.params.labels[0])),
  ];

  beforeEach(() => {
    localStorage.clear();
    getMock.mockClear();
    getMock.mockImplementation(serverGet);
    window.axios = { get: getMock, post: vi.fn(() => Promise.resolve({})) };
    labels.value = [];
  });

  const mountWith = async list => {
    const wrapper = mount(KanbanIndex, { attachTo: document.body, global: { stubs: { Teleport: true } } });
    labels.value = list;
    await flushPromises();
    await flushPromises();
    return wrapper;
  };

  it('oculta as de sistema na primeira vez, sem buscar conversas delas, e mantém as escolhas do usuário', async () => {
    localStorage.setItem('kanban-hidden-1', JSON.stringify(['B']));
    const wrapper = await mountWith(sysLabels);
    const titles = columnTitles(wrapper);
    expect(titles.some(t => t.includes('A'))).toBe(true);
    SYS.forEach(s => expect(titles.some(t => t.includes(s))).toBe(false));
    expect(fetchedLabels()).toEqual(['A']);
    expect(JSON.parse(localStorage.getItem('kanban-hidden-1')).sort()).toEqual(['B', ...SYS].sort());
    expect(JSON.parse(localStorage.getItem('kanban-defaulted-1')).sort()).toEqual([...SYS].sort());
    wrapper.unmount();
  });

  it('reexibida pelo usuário continua visível nas próximas aberturas', async () => {
    const first = await mountWith(sysLabels);
    first.vm.$.setupState.toggleHidden('estado-triagem'); // usuário reexibe no gerenciador
    await flushPromises();
    expect(fetchedLabels()).toContain('estado-triagem');
    first.unmount();

    labels.value = [];
    getMock.mockClear();
    const second = await mountWith([...sysLabels]);
    expect(columnTitles(second).some(t => t.includes('estado-triagem'))).toBe(true);
    expect(columnTitles(second).some(t => t.includes('acao-agendar'))).toBe(false);
    expect(fetchedLabels().sort()).toEqual(['A', 'B', 'estado-triagem'].sort());
    second.unmount();
  });

  it('etiqueta de sistema criada depois da abertura também nasce oculta', async () => {
    const wrapper = await mountWith(sysLabels.slice(0, 2));
    labels.value = [...sysLabels.slice(0, 2), { id: 9, title: 'estado-venda', color: '#000' }];
    await flushPromises();
    expect(columnTitles(wrapper).some(t => t.includes('estado-venda'))).toBe(false);
    expect(fetchedLabels()).not.toContain('estado-venda');
    wrapper.unmount();
  });
});
