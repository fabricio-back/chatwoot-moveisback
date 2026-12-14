# Kanban: 30 por coluna + "Carregar mais" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cada coluna do Kanban busca no servidor só seus 30 contatos mais recentes e ganha um botão "Carregar mais" que busca os próximos 30.

**Architecture:** A lógica de paginação por coluna sai do componente para um módulo JS puro e testável (`kanbanColumnPager.js`), que pede páginas da API até juntar 30 conversas cuja última etiqueta é a da coluna, guardando a sobra. O `KanbanIndex.vue` cria um pager por coluna e só cuida de estado e tela.

**Tech Stack:** Vue 3 (`<script setup>`), axios global, Vitest (rodado no checkout upstream v4.20.3-fazer-ai.156), Docker multi-stage.

**Spec:** `docs/superpowers/specs/2026-12-14-kanban-carregar-mais-design.md`

## Global Constraints

- Lote por coluna: **30** cards (`COLUMN_BATCH = 30`).
- Página da API: **25** conversas (fixa no servidor, `CONVERSATION_RESULTS_PER_PAGE`); não mudar o backend.
- Busca por coluna: `GET /api/v1/accounts/:id/conversations` com `labels: [coluna]`, `status: 'open'`, `assignee_type: 'all'`, `page`; ordem padrão da API (atividade mais recente).
- No máximo **6** colunas buscando ao mesmo tempo na carga inicial/atualizar.
- Card só aparece na coluna da sua **última** etiqueta; nunca duplicado na coluna.
- Contador: carregados + `+` quando há mais (`30+`); com filtro ativo `filtrados/carregados`.
- Textos em pt-BR: botão `Carregar mais`, carregando `Carregando…`, erro `Erro ao carregar. Tentar de novo`.

## Review Focus

- Coluna cuja etiqueta quase sempre não é a última (ex.: etiqueta antiga "Lead" seguida de outras): o pager não pode varrer centenas de páginas num clique — limite de **8 páginas por chamada**, `hasMore` continua `true`. (teste na Task 1)
- Duplo clique em "Carregar mais": segunda chamada enquanto a primeira está em andamento não pode buscar a mesma página duas vezes nem duplicar cards. (teste na Task 1)
- Falha de rede no meio de um lote: nenhum card perdido; tentar de novo continua da mesma página. (teste na Task 1)
- Card arrastado para uma coluna e depois a coluna carregar mais trazendo a mesma conversa: não duplicar. (Task 2, dedupe ao anexar)
- "Atualizar" durante um "Carregar mais" em andamento: resultado do pager antigo não pode cair na coluna nova. (Task 2, token de geração)

---

### Task 1: Módulo `kanbanColumnPager`

**Files:**
- Create: `custom/kanbanColumnPager.js`
- Test: `custom/specs/kanbanColumnPager.spec.js`

**Interfaces:**
- Produces:
  - `export const COLUMN_BATCH = 30`
  - `export const MAX_PAGES_PER_LOAD = 8`
  - `export const createColumnPager({ label: string, fetchPage: (page: number) => Promise<Conversation[]>, batchSize?: number = COLUMN_BATCH, pageSize?: number = 25, maxPagesPerLoad?: number = MAX_PAGES_PER_LOAD })` → `{ loadMore(): Promise<{ items: Conversation[], hasMore: boolean }>, get hasMore(): boolean }`
  - Conversa pertence à coluna quando `Array.isArray(c.labels) && c.labels[c.labels.length - 1] === label`.

- [ ] **Step 1: Escrever os testes que falham** (`fetchPage` falso gerando páginas de conversas `{ id, labels }`)

```js
import { createColumnPager } from '../kanbanColumnPager';

const conv = (id, labels) => ({ id, labels });
const pagesOf = (list, size = 25) => page => Promise.resolve(list.slice((page - 1) * size, page * size));

it('junta 30 da coluna em páginas de 25 e guarda a sobra', async () => {
  const list = Array.from({ length: 60 }, (_, i) => conv(i + 1, ['A']));
  const fetchPage = vi.fn(pagesOf(list));
  const pager = createColumnPager({ label: 'A', fetchPage });
  const r1 = await pager.loadMore();
  expect(r1.items.map(c => c.id)).toEqual(list.slice(0, 30).map(c => c.id));
  expect(r1.hasMore).toBe(true);
  expect(fetchPage.mock.calls.map(c => c[0])).toEqual([1, 2]);
  const r2 = await pager.loadMore();
  expect(r2.items.map(c => c.id)).toEqual(list.slice(30, 60).map(c => c.id));
  expect(fetchPage.mock.calls.map(c => c[0])).toEqual([1, 2, 3]); // página 2 não é rebaixada
});
it('ignora conversas cuja última etiqueta é de outra coluna', ...); // [A,B] fica fora de A, [B,A] entra
it('hasMore=false quando a lista acaba com menos de 30', ...); // 10 itens → items.length 10, hasMore false, só page 1 chamada (10 < 25)
it('não repete conversa que volta em página seguinte', ...); // id 25 na página 1 e 2 → aparece uma vez
it('erro mantém estado: tentar de novo busca a mesma página', ...); // page 2 rejeita 1x → loadMore rejeita; próxima chamada pede page 2 de novo e retorna os 30
it('para em MAX_PAGES_PER_LOAD páginas e mantém hasMore', ...); // 300 itens com label [A,B], maxPagesPerLoad 8 → items [], 8 chamadas, hasMore true
it('chamada concorrente reaproveita a mesma promessa', ...); // p1 = loadMore(); p2 = loadMore(); expect(p2).toBe(p1)
```

- [ ] **Step 2: Rodar e ver falhar**

Run (no checkout upstream, com o módulo e spec copiados para `app/javascript/dashboard/routes/dashboard/kanban/`):
`pnpm exec vitest run app/javascript/dashboard/routes/dashboard/kanban/specs/kanbanColumnPager.spec.js`
Expected: FAIL (módulo não existe)

- [ ] **Step 3: Implementar `createColumnPager` em `custom/kanbanColumnPager.js`**

Estado interno: `nextPage = 1`, `buffer = []`, `exhausted = false`, `seen = Set`, `inFlight = null`. `loadMore`: se `inFlight` retorna-o; senão consome `buffer` e busca páginas (até `maxPagesPerLoad`) até ter `batchSize` itens; página vazia ou com `< pageSize` itens marca `exhausted`; `nextPage` só avança após a página chegar; itens além do lote vão para `buffer`; `hasMore = buffer.length > 0 || !exhausted`. Erro: devolve ao `buffer` os itens já coletados nesta chamada e rejeita. `inFlight` é limpo no `finally`.

- [ ] **Step 4: Rodar e ver passar** — mesmo comando, Expected: 7 passed

- [ ] **Step 5: Commit**

```bash
git add custom/kanbanColumnPager.js custom/specs/kanbanColumnPager.spec.js
git commit -m "feat(kanban): pager por coluna com lote de 30"
```

### Task 2: Ligar o pager no `KanbanIndex.vue` + botão "Carregar mais"

**Files:**
- Modify: `custom/KanbanIndex.vue`
- Modify: `Dockerfile.full` (COPY do módulo para `/build/app/javascript/dashboard/routes/dashboard/kanban/kanbanColumnPager.js`, logo após o COPY do `KanbanIndex.vue`)
- Modify: `AGENTE_IA.md` (linha da tabela de arquivos + seção Kanban: "30 por coluna, Carregar mais")

**Interfaces:**
- Consumes: `createColumnPager`, `COLUMN_BATCH` (Task 1), importados com `import { createColumnPager } from './kanbanColumnPager';`
- Produces (estado por coluna em `columns.value[title]`): `pager`, `hasMore: boolean`, `loadingMore: boolean`, `loadError: boolean`, `generation: number`; funções `loadColumn(title: string, { reset: boolean }) : Promise<void>` e `loadMoreColumn(title: string): Promise<void>`.

- [ ] **Step 1: Substituir a busca combinada** — remover `PAGE_SIZE`, `MAX_PAGES`, `PAGE_CONCURRENCY` de páginas; `fetchLabels(titles)` passa a rodar `loadColumn(t, { reset: true })` para cada título com no máximo 6 em paralelo. `loadColumn` com `reset` cria pager novo (`fetchPage` = axios com os params da Global Constraints, retorna `res.data?.data?.payload || []`), incrementa `generation`, `loading = true`, chama `loadMore`, e só aplica o resultado se `generation` não mudou. Em erro: `conversations = []`, `fetched = true`, `loadError = true` (mantém o comportamento anti-loop atual).
- [ ] **Step 2: `loadMoreColumn(title)`** — ignora se `loadingMore` ou `!hasMore`; anexa ao final `items` que ainda não estão em `col.conversations` (por `id`); atualiza `hasMore`; erro → `loadError = true` sem perder cards.
- [ ] **Step 3: Datas de entrada na etiqueta** — aplicar o registro de `labelEnteredAt` aos itens de cada lote carregado; a limpeza por TTL (90 dias) passa a apagar só entradas com mais de 90 dias que não estão em nenhuma coluna carregada.
- [ ] **Step 4: `syncColumns`** — preservar `pager`, `hasMore`, `loadingMore`, `loadError`, `generation` das colunas existentes; novas começam com `hasMore: false`.
- [ ] **Step 5: Template** — no fim da área de cards (dentro do `v-else`, depois do `v-for`), botão largura total com o estilo dos botões do topo, visível quando `col.hasMore || col.loadError`; texto conforme Global Constraints; `@click.stop="loadMoreColumn(col.title)"`; desabilitado com spinner durante `loadingMore`. Mostrar também quando a lista filtrada estiver vazia mas houver `hasMore`. Contador do cabeçalho conforme Global Constraints (`total` passa a ser o número carregado e ganha `+` se `col.hasMore`).
- [ ] **Step 6: Verificar build** — copiar `KanbanIndex.vue` e `kanbanColumnPager.js` para `app/javascript/dashboard/routes/dashboard/kanban/` no checkout upstream e rodar `NODE_ENV=production pnpm exec vite build`. Expected: `✓ built`, exit 0. Rodar também os testes da Task 1: 7 passed.
- [ ] **Step 7: Verificar na tela** — Playwright com a rota do Kanban montada contra API falsa não é viável sem o Rails; checagem manual após deploy: coluna mostra 30, `30+`, "Carregar mais" traz +30, arrastar não duplica.
- [ ] **Step 8: Commit**

```bash
git add custom/KanbanIndex.vue Dockerfile.full AGENTE_IA.md
git commit -m "feat(kanban): 30 contatos por coluna com botão Carregar mais"
```
