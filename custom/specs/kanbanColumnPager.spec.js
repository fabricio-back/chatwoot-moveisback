import { createColumnPager } from '../kanbanColumnPager';

const conv = (id, labels) => ({ id, labels });
const pagesOf =
  (list, size = 25) =>
  page =>
    Promise.resolve(list.slice((page - 1) * size, page * size));
const ids = items => items.map(c => c.id);
const pagesCalled = fetchPage => fetchPage.mock.calls.map(c => c[0]);

describe('createColumnPager', () => {
  it('junta 30 da coluna em páginas de 25 e guarda a sobra', async () => {
    const list = Array.from({ length: 60 }, (_, i) => conv(i + 1, ['A']));
    const fetchPage = vi.fn(pagesOf(list));
    const pager = createColumnPager({ label: 'A', fetchPage });

    const r1 = await pager.loadMore();
    expect(ids(r1.items)).toEqual(ids(list.slice(0, 30)));
    expect(r1.hasMore).toBe(true);
    expect(pagesCalled(fetchPage)).toEqual([1, 2]);

    const r2 = await pager.loadMore();
    expect(ids(r2.items)).toEqual(ids(list.slice(30, 60)));
    expect(pagesCalled(fetchPage)).toEqual([1, 2, 3]);
  });

  it('ignora conversas cuja última etiqueta é de outra coluna', async () => {
    const list = [conv(1, ['A', 'B']), conv(2, ['B', 'A']), conv(3, [])];
    const pager = createColumnPager({ label: 'A', fetchPage: pagesOf(list) });

    const r = await pager.loadMore();
    expect(ids(r.items)).toEqual([2]);
  });

  it('hasMore=false quando a lista acaba com menos de 30', async () => {
    const list = Array.from({ length: 10 }, (_, i) => conv(i + 1, ['A']));
    const fetchPage = vi.fn(pagesOf(list));
    const pager = createColumnPager({ label: 'A', fetchPage });

    const r = await pager.loadMore();
    expect(r.items).toHaveLength(10);
    expect(r.hasMore).toBe(false);
    expect(pager.hasMore).toBe(false);
    expect(pagesCalled(fetchPage)).toEqual([1]);
  });

  it('não repete conversa que volta em página seguinte', async () => {
    const page1 = Array.from({ length: 25 }, (_, i) => conv(i + 1, ['A']));
    const page2 = [conv(25, ['A']), conv(26, ['A'])];
    const fetchPage = page => Promise.resolve(page === 1 ? page1 : page === 2 ? page2 : []);
    const pager = createColumnPager({ label: 'A', fetchPage });

    const r = await pager.loadMore();
    expect(ids(r.items).filter(id => id === 25)).toHaveLength(1);
    expect(r.items).toHaveLength(26);
  });

  it('erro mantém estado: tentar de novo busca a mesma página', async () => {
    const list = Array.from({ length: 60 }, (_, i) => conv(i + 1, ['A']));
    const ok = pagesOf(list);
    let failed = false;
    const fetchPage = vi.fn(page => {
      if (page === 2 && !failed) {
        failed = true;
        return Promise.reject(new Error('rede'));
      }
      return ok(page);
    });
    const pager = createColumnPager({ label: 'A', fetchPage });

    await expect(pager.loadMore()).rejects.toThrow('rede');
    const r = await pager.loadMore();
    expect(ids(r.items)).toEqual(ids(list.slice(0, 30)));
    expect(pagesCalled(fetchPage)).toEqual([1, 2, 2]);
  });

  it('para em MAX_PAGES_PER_LOAD páginas e mantém hasMore', async () => {
    const list = Array.from({ length: 300 }, (_, i) => conv(i + 1, ['A', 'B']));
    const fetchPage = vi.fn(pagesOf(list));
    const pager = createColumnPager({ label: 'A', fetchPage, maxPagesPerLoad: 8 });

    const r = await pager.loadMore();
    expect(r.items).toEqual([]);
    expect(fetchPage).toHaveBeenCalledTimes(8);
    expect(r.hasMore).toBe(true);
  });

  it('chamada concorrente reaproveita a mesma promessa', async () => {
    const list = Array.from({ length: 60 }, (_, i) => conv(i + 1, ['A']));
    const fetchPage = vi.fn(pagesOf(list));
    const pager = createColumnPager({ label: 'A', fetchPage });

    const p1 = pager.loadMore();
    const p2 = pager.loadMore();
    expect(p2).toBe(p1);
    await p1;
    expect(pagesCalled(fetchPage)).toEqual([1, 2]);
  });
});
