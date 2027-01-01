import { api, withQuery } from '../api.js';
import { icon } from '../icons.js';
import {
  bindPagination,
  emptyState,
  handleBookCardInteraction,
  pagination,
  readerBookCard,
  skeletonGrid,
} from '../components.js';
import { debounce, escapeHtml, fmtNumber } from '../utils.js';

function createBrowser({ favoritesMode }) {
  return async function mount(root, ctx, params = {}) {
    const categories = ctx.settings.categories || [];
    const state = {
      q: params.q || '',
      category: categories.includes(params.category) ? params.category : '',
      availability: ['available', 'reserved', 'out'].includes(params.availability) ? params.availability : 'all',
      sort: ['newest', 'title', 'popular', 'available'].includes(params.sort) ? params.sort : 'newest',
      page: Math.max(1, Number(params.page) || 1),
      pageSize: 10,
    };
    let loadSeq = 0;
    const eyebrow = favoritesMode ? '我的阅读空间' : '馆藏检索';
    const title = favoritesMode ? '我的书架' : '图书检索';
    const subtitle = favoritesMode
      ? '把想读的书收藏在这里，随时回来看看。点击封面可以查看馆藏状态、借阅或预约。'
      : '发现馆藏中的好书。按书名、作者、ISBN 或分类筛选，点击封面查看详情并借阅或预约。';

    root.innerHTML = `
      <div class="page catalog-page ${favoritesMode ? 'favorites-page' : 'search-page'}">
        <div class="page-head">
          <div class="page-head-text">
            <p class="eyebrow">${eyebrow}</p>
            <h1>${title}</h1>
            <p class="page-sub">${subtitle}</p>
          </div>
        </div>
        <div class="card catalog-toolbar">
          <div class="catalog-search-row">
            <div class="filter-search-box input-wrap">
              ${icon('search', 18)}
              <input class="input" id="catalog-search" type="search" placeholder="搜索书名、作者、出版社或 ISBN…" aria-label="搜索图书" autocomplete="off" value="${escapeHtml(state.q)}" />
            </div>
            <div class="catalog-selects">
              <select class="select select-sm" id="catalog-availability" aria-label="可借状态">
                <option value="all" ${state.availability === 'all' ? 'selected' : ''}>全部状态</option>
                <option value="available" ${state.availability === 'available' ? 'selected' : ''}>现在可借</option>
                <option value="reserved" ${state.availability === 'reserved' ? 'selected' : ''}>预约保留</option>
                <option value="out" ${state.availability === 'out' ? 'selected' : ''}>已借完</option>
              </select>
              <select class="select select-sm" id="catalog-sort" aria-label="排序方式">
                <option value="newest" ${state.sort === 'newest' ? 'selected' : ''}>最新入藏</option>
                <option value="popular" ${state.sort === 'popular' ? 'selected' : ''}>最受欢迎</option>
                <option value="available" ${state.sort === 'available' ? 'selected' : ''}>可借最多</option>
                <option value="title" ${state.sort === 'title' ? 'selected' : ''}>按书名排序</option>
              </select>
            </div>
          </div>
          <div class="catalog-chip-row">
            <div class="category-chips" id="category-chips" role="group" aria-label="图书分类"></div>
            <button type="button" class="btn btn-ghost btn-sm catalog-reset" data-action="reset-filters">${icon('refresh', 14)} 重置筛选</button>
          </div>
        </div>
        <div class="catalog-result-bar">
          <span id="catalog-summary">正在整理馆藏…</span>
          <span class="catalog-tip">${icon('info', 14)} ${favoritesMode ? '点击红心可移出书架' : '借阅状态实时更新'}</span>
        </div>
        <div id="catalog-grid">${skeletonGrid(10)}</div>
        <div id="catalog-pagination"></div>
      </div>`;

    const searchInput = root.querySelector('#catalog-search');
    const availabilitySelect = root.querySelector('#catalog-availability');
    const sortSelect = root.querySelector('#catalog-sort');
    const chipsEl = root.querySelector('#category-chips');
    const summaryEl = root.querySelector('#catalog-summary');
    const gridEl = root.querySelector('#catalog-grid');
    const paginationEl = root.querySelector('#catalog-pagination');

    function renderChips() {
      chipsEl.innerHTML = [
        `<button type="button" class="category-chip ${state.category === '' ? 'is-active' : ''}" data-category="">全部</button>`,
        ...categories.map(
          (category) =>
            `<button type="button" class="category-chip ${state.category === category ? 'is-active' : ''}" data-category="${escapeHtml(category)}">${escapeHtml(category)}</button>`,
        ),
      ].join('');
    }

    function hasFilters() {
      return Boolean(state.q || state.category || state.availability !== 'all');
    }

    function syncQuery() {
      ctx.setQuery({
        q: state.q,
        category: state.category,
        availability: state.availability === 'all' ? '' : state.availability,
        sort: state.sort === 'newest' ? '' : state.sort,
        page: state.page > 1 ? state.page : '',
      });
    }

    function emptyHtml() {
      if (favoritesMode && !hasFilters()) {
        return `<div class="card">${emptyState({
          iconName: 'heart',
          title: '书架还是空的',
          text: '看到喜欢的书，点击封面右上角的小红心，就能把它收藏到自己的书架里。',
          action: `<a class="btn btn-primary" href="#/reader/catalog">${icon('bookOpen', 16)} 去发现好书</a>`,
        })}</div>`;
      }
      return `<div class="card">${emptyState({
        iconName: 'search',
        title: favoritesMode ? '没有找到符合筛选的收藏' : '没有找到匹配的图书',
        text: '试试更换关键词、分类或可借状态，也许会有新的发现。',
        action: `<button type="button" class="btn btn-secondary" data-action="reset-filters">${icon('refresh', 16)} 清空筛选</button>`,
      })}</div>`;
    }

    async function load({ keepGrid = false } = {}) {
      const seq = ++loadSeq;
      if (!keepGrid) {
        gridEl.innerHTML = skeletonGrid(10);
        paginationEl.innerHTML = '';
      }
      const endpoint = favoritesMode ? '/api/favorites' : '/api/books';
      try {
        const data = await api(withQuery(endpoint, {
          q: state.q,
          category: state.category,
          availability: state.availability,
          sort: state.sort,
          page: state.page,
          pageSize: state.pageSize,
        }));
        if (seq !== loadSeq || !ctx.isActive()) return;
        state.page = data.pagination.page;
        const total = data.pagination.total;
        const noun = favoritesMode ? '本收藏' : '本图书';
        summaryEl.innerHTML = `${state.q ? '搜索' : '共找到'} <strong>${fmtNumber(total)}</strong> ${noun}${state.q ? `，关键词“${escapeHtml(state.q)}”` : ''}${state.category ? ` · ${escapeHtml(state.category)}` : ''}`;
        if (!data.items.length) {
          gridEl.innerHTML = emptyHtml();
          paginationEl.innerHTML = '';
        } else {
          gridEl.innerHTML = `<div class="book-grid">${data.items.map(readerBookCard).join('')}</div>`;
          paginationEl.innerHTML = pagination(data.pagination, { unit: noun });
        }
        syncQuery();
      } catch (error) {
        if (seq !== loadSeq || !ctx.isActive()) return;
        gridEl.innerHTML = `<div class="card">${emptyState({
          iconName: 'alertTriangle',
          title: '馆藏暂时没有加载出来',
          text: error.message || '请稍后重试',
          action: `<button type="button" class="btn btn-secondary" data-action="retry">${icon('refresh', 16)} 重新加载</button>`,
        })}</div>`;
        paginationEl.innerHTML = '';
      }
    }

    function resetFilters() {
      state.q = '';
      state.category = '';
      state.availability = 'all';
      state.sort = 'newest';
      state.page = 1;
      searchInput.value = '';
      availabilitySelect.value = 'all';
      sortSelect.value = 'newest';
      renderChips();
      load();
    }

    const handleSearch = debounce(() => {
      state.q = searchInput.value.trim();
      state.page = 1;
      load();
    }, 300);
    searchInput.addEventListener('input', handleSearch);
    searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        handleSearch.cancel();
        state.q = searchInput.value.trim();
        state.page = 1;
        load();
      }
    });
    availabilitySelect.addEventListener('change', () => {
      state.availability = availabilitySelect.value;
      state.page = 1;
      load();
    });
    sortSelect.addEventListener('change', () => {
      state.sort = sortSelect.value;
      state.page = 1;
      load();
    });
    bindPagination(root, (page) => {
      state.page = page;
      load();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    root.addEventListener('click', async (event) => {
      if (event.target.closest('.book-card')) {
        await handleBookCardInteraction(event, ctx, { onChanged: () => load({ keepGrid: true }) });
        return;
      }
      const chip = event.target.closest('[data-category]');
      if (chip) {
        state.category = chip.dataset.category || '';
        state.page = 1;
        renderChips();
        load();
        return;
      }
      if (event.target.closest('[data-action="reset-filters"]')) {
        resetFilters();
        return;
      }
      if (event.target.closest('[data-action="retry"]')) {
        load();
      }
    });

    renderChips();
    await load();
  };
}

export const mountCatalog = createBrowser({ favoritesMode: false });
export const mountFavorites = createBrowser({ favoritesMode: true });
