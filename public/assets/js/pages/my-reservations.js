import { api, withQuery } from '../api.js';
import { icon } from '../icons.js';
import {
  bindPagination,
  bookCover,
  confirmDialog,
  emptyState,
  openBookDetail,
  pagination,
  skeletonRows,
  toast,
  toastError,
} from '../components.js';
import {
  escapeHtml,
  fmtDate,
  fmtDateCN,
  fmtDateTimeCN,
  reservationStatusMeta,
} from '../utils.js';

const TABS = [
  { key: 'active', label: '进行中' },
  { key: 'history', label: '历史记录' },
  { key: 'all', label: '全部' },
];

function cardHtml(item) {
  const meta = reservationStatusMeta(item.status);
  const waiting = item.status === 'waiting';
  const ready = item.status === 'ready';
  let note = '';
  if (waiting) {
    note = `<div class="reservation-note is-waiting">${icon('clock', 15)}<span>当前排队第 <strong>${item.queuePosition || '—'}</strong> 位。有复本归还时系统会按顺序为您保留，并通过站内消息通知。</span></div>`;
  } else if (ready) {
    note = `<div class="reservation-note is-ready">${icon('checkCircle', 15)}<span><strong>图书已到馆！</strong>请在 <strong>${fmtDateTimeCN(item.expiresAt, { year: true })}</strong> 前完成借阅，逾期未借将自动释放给下一位读者。</span></div>`;
  } else if (item.closedAt) {
    note = `<div class="reservation-note"><span>${item.status === 'fulfilled' ? `已于 ${fmtDateTimeCN(item.closedAt, { year: true })} 转为借阅` : `${fmtDateTimeCN(item.closedAt, { year: true })} 结束${item.status === 'expired' ? '（超过保留期限）' : ''}`}</span></div>`;
  }
  const actions = ready
    ? `<div class="my-res-actions">
         <button type="button" class="btn btn-primary btn-sm" data-action="borrow-ready" data-id="${item.id}">${icon('bookOpen', 15)} 立即借阅</button>
         <button type="button" class="btn btn-ghost btn-sm" data-action="cancel" data-id="${item.id}">取消预约</button>
       </div>`
    : waiting
      ? `<div class="my-res-actions">
           <button type="button" class="btn btn-ghost btn-sm" data-action="cancel" data-id="${item.id}">取消预约</button>
         </div>`
      : '';
  return `
    <article class="my-res-card ${ready ? 'is-ready' : ''}">
      <span class="my-res-cover">${bookCover(item.book, 'sm')}</span>
      <div class="my-res-main">
        <div class="my-res-top">
          <button type="button" class="loan-book-link" data-action="open-book" data-book-id="${item.bookId}">${escapeHtml(item.book.title)}</button>
          <span class="badge ${meta.className}">${meta.label}</span>
        </div>
        <p class="my-res-author">${escapeHtml(item.book.author)} · ${escapeHtml(item.book.category)} · ${escapeHtml(item.book.isbn)}</p>
        <div class="my-res-dates">
          <span>${icon('calendar', 14)} 预约于 ${fmtDate(item.createdAt)}</span>
          ${ready ? `<span class="text-warning">${icon('clock', 14)} 保留至 ${fmtDateTimeCN(item.expiresAt, { year: true })}</span>` : ''}
        </div>
        ${note}
      </div>
      ${actions}
    </article>`;
}

function listHtml(data, scope) {
  if (!data.items.length) {
    if (scope === 'history') {
      return emptyState({
        iconName: 'bookmark',
        title: '还没有已结束的预约',
        text: '借出、取消或过期的预约会保留在这里，方便你回顾。',
        action: '<a class="btn btn-secondary" href="#/reader/catalog">浏览馆藏</a>',
      });
    }
    return emptyState({
      iconName: 'bookmark',
      title: scope === 'all' ? '还没有预约记录' : '当前没有进行中的预约',
      text: '热门图书的复本全部借出时，可以在图书详情中预约排队。到书后系统会优先为你保留。',
      action: `<a class="btn btn-primary" href="#/reader/catalog?availability=out">${icon('search', 16)} 看看热门图书</a>`,
    });
  }
  return `<div class="my-res-list">${data.items.map(cardHtml).join('')}</div>`;
}

export async function mount(root, ctx, params = {}) {
  const state = {
    scope: TABS.some((tab) => tab.key === params.scope) ? params.scope : 'active',
    page: Math.max(1, Number(params.page) || 1),
    pageSize: 6,
  };
  const holdDays = ctx.settings.reservationHoldDays || 3;
  let loadSeq = 0;
  let lastData = null;

  root.innerHTML = `
    <div class="page my-reservations-page">
      <div class="page-head">
        <div class="page-head-text">
          <p class="eyebrow">预约服务</p>
          <h1>我的预约</h1>
          <p class="page-sub">热门图书暂时借完时可以先预约排队。到书后系统会为你保留 ${holdDays} 天，并通过站内消息提醒。</p>
        </div>
        <div class="page-head-actions">
          <a class="btn btn-secondary" href="#/reader/catalog">${icon('search', 16)} 继续找书</a>
        </div>
      </div>
      <div class="card my-reservations-card">
        <div class="table-toolbar">
          <div class="table-toolbar-left"><div class="tabs" id="my-res-tabs" role="tablist" aria-label="预约范围"></div></div>
          <div class="table-toolbar-right" id="my-res-counts"></div>
        </div>
        <div id="my-res-list">${skeletonRows(4)}</div>
        <div id="my-res-pagination"></div>
      </div>
    </div>`;

  const tabsEl = root.querySelector('#my-res-tabs');
  const countsEl = root.querySelector('#my-res-counts');
  const listEl = root.querySelector('#my-res-list');
  const paginationEl = root.querySelector('#my-res-pagination');

  function renderTabs(counts = {}) {
    tabsEl.innerHTML = TABS.map((tab) => {
      const count = counts[tab.key] ?? 0;
      return `<button type="button" class="tab ${state.scope === tab.key ? 'is-active' : ''}" role="tab" aria-selected="${state.scope === tab.key}" data-scope="${tab.key}">${tab.label}<span class="tab-count">${count}</span></button>`;
    }).join('');
    countsEl.innerHTML = `
      <span class="res-count-pill"><i class="pill-dot waiting"></i>排队中 <strong>${counts.waiting ?? 0}</strong></span>
      <span class="res-count-pill"><i class="pill-dot ready"></i>待取书 <strong>${counts.ready ?? 0}</strong></span>`;
  }

  function syncQuery() {
    ctx.setQuery({
      scope: state.scope === 'active' ? '' : state.scope,
      page: state.page > 1 ? state.page : '',
    });
  }

  async function load() {
    const seq = ++loadSeq;
    listEl.innerHTML = skeletonRows(4);
    try {
      const data = await api(withQuery('/api/reservations', {
        scope: state.scope,
        page: state.page,
        pageSize: state.pageSize,
      }));
      if (seq !== loadSeq || !ctx.isActive()) return;
      lastData = data;
      state.page = data.pagination.page;
      renderTabs(data.counts);
      listEl.innerHTML = listHtml(data, state.scope);
      paginationEl.innerHTML = data.items.length ? pagination(data.pagination, { unit: '条预约' }) : '';
      syncQuery();
    } catch (error) {
      if (seq !== loadSeq || !ctx.isActive()) return;
      listEl.innerHTML = emptyState({
        iconName: 'alertTriangle',
        title: '预约记录暂时没有加载出来',
        text: error.message || '请稍后重试',
        action: `<button type="button" class="btn btn-secondary" data-action="retry">${icon('refresh', 16)} 重新加载</button>`,
      });
      paginationEl.innerHTML = '';
    }
  }

  bindPagination(root, (page) => {
    state.page = page;
    load();
  });

  root.addEventListener('click', async (event) => {
    const tab = event.target.closest('[data-scope]');
    if (tab) {
      const next = tab.dataset.scope;
      if (next === state.scope) return;
      state.scope = next;
      state.page = 1;
      renderTabs(lastData?.counts || {});
      load();
      return;
    }
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'retry') {
      load();
      return;
    }
    if (action === 'open-book') {
      openBookDetail(ctx, Number(button.dataset.bookId), { onChanged: () => load() });
      return;
    }
    const reservation = lastData?.items?.find((item) => item.id === Number(button.dataset.id));
    if (!reservation) return;
    if (action === 'borrow-ready') {
      button.disabled = true;
      button.classList.add('is-loading');
      try {
        const data = await api('/api/loans', { method: 'POST', body: { bookId: reservation.book.id } });
        toast(`《${data.loan.book.title}》借阅成功，请于 ${fmtDateCN(data.loan.dueDate, { year: true })} 前归还`, 'success');
        ctx.refreshNotifications?.();
        await load();
      } catch (error) {
        toastError(error, '借阅未完成');
        button.disabled = false;
        button.classList.remove('is-loading');
      }
      return;
    }
    if (action === 'cancel') {
      const ready = reservation.status === 'ready';
      const confirmed = await confirmDialog({
        title: '确认取消预约？',
        message: `将取消你对《${escapeHtml(reservation.book.title)}》的预约。${ready ? '<br /><span class="text-warning">这本书已为你保留，取消后会立即顺延给下一位排队读者。</span>' : '<br /><span class="muted">取消后如果还想预约，需要重新排队。</span>'}`,
        confirmText: '确认取消',
        danger: true,
        iconName: 'bookmark',
      });
      if (!confirmed) return;
      button.disabled = true;
      try {
        await api(`/api/reservations/${reservation.id}/cancel`, { method: 'POST', body: {} });
        toast('预约已取消', 'success');
        ctx.refreshNotifications?.();
        await load();
      } catch (error) {
        toastError(error, '取消预约失败');
        button.disabled = false;
      }
    }
  });

  renderTabs({});
  await load();
}
