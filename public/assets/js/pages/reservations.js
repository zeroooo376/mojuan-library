import { api, withQuery } from '../api.js';
import { icon } from '../icons.js';
import {
  avatar,
  bindPagination,
  bookCover,
  confirmDialog,
  emptyState,
  pagination,
  skeletonRows,
  toast,
  toastError,
} from '../components.js';
import {
  debounce,
  escapeHtml,
  fmtDate,
  fmtDateCN,
  fmtDateTime,
  reservationStatusMeta,
} from '../utils.js';

const TABS = [
  { key: 'active', label: '进行中' },
  { key: 'history', label: '历史记录' },
  { key: 'all', label: '全部' },
];

function tableHtml(items, state) {
  if (!items.length) {
    return emptyState({
      iconName: 'bookmark',
      title: state.scope === 'history' ? '还没有已结束的预约记录' : '当前没有读者预约',
      text: '当馆藏复本全部借出时，读者可以在图书详情中预约排队；归还后系统会自动为队首读者保留。',
    });
  }
  const rows = items
    .map((reservation) => {
      const meta = reservationStatusMeta(reservation.status);
      const waiting = reservation.status === 'waiting';
      const ready = reservation.status === 'ready';
      const active = waiting || ready;
      let dueInfo = '<span class="muted">—</span>';
      if (ready) dueInfo = `<span class="text-warning">${fmtDateTime(reservation.expiresAt)}</span>`;
      else if (reservation.closedAt) dueInfo = fmtDateTime(reservation.closedAt);
      let actions;
      if (ready) {
        actions = `
          <button type="button" class="btn btn-xs btn-primary" data-action="borrow-ready" data-id="${reservation.id}">${icon('swap', 13)} 借出</button>
          <button type="button" class="btn btn-xs btn-ghost" data-action="cancel" data-id="${reservation.id}">取消</button>`;
      } else if (waiting) {
        actions = `<button type="button" class="btn btn-xs btn-ghost" data-action="cancel" data-id="${reservation.id}">取消预约</button>`;
      } else {
        actions = `<span class="action-muted">已结束</span>`;
      }
      return `
        <tr>
          <td>
            <div class="user-inline">
              ${avatar(reservation.reader.name, 'sm')}
              <div class="user-inline-text">
                <span class="user-inline-name">${escapeHtml(reservation.reader.name)}</span>
                <span class="user-inline-sub">${escapeHtml(reservation.reader.cardNumber || reservation.reader.username)}</span>
              </div>
            </div>
          </td>
          <td>
            <div class="book-cell">
              ${bookCover(reservation.book, 'xs')}
              <div class="book-cell-text">
                <span class="table-primary">${escapeHtml(reservation.book.title)}</span>
                <span class="table-secondary">${escapeHtml(reservation.book.author)} · 馆藏 ${reservation.book.totalCopies} 册</span>
              </div>
            </div>
          </td>
          <td class="nowrap">${fmtDate(reservation.createdAt)}</td>
          <td>
            <span class="badge ${meta.className}">${meta.label}</span>
            ${waiting ? `<span class="table-secondary">当前排队第 ${reservation.queuePosition || '—'} 位</span>` : ready ? '<span class="table-secondary text-warning">已到书，等待借阅</span>' : ''}
          </td>
          <td class="nowrap">${dueInfo}</td>
          <td class="col-actions"><div class="row-actions">${actions}</div></td>
        </tr>`;
    })
    .join('');
  return `
    <div class="table-scroll">
      <table class="data-table reservations-table">
        <thead>
          <tr>
            <th>读者</th>
            <th>图书</th>
            <th>预约时间</th>
            <th>状态 / 队列</th>
            <th>保留截止 / 办结时间</th>
            <th class="col-actions">操作</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

export async function mount(root, ctx, params = {}) {
  const state = {
    scope: ['active', 'history', 'all'].includes(params.scope) ? params.scope : 'active',
    q: params.q || '',
    page: Math.max(1, Number(params.page) || 1),
    pageSize: 8,
    data: null,
  };
  let loadSeq = 0;
  const holdDays = ctx.settings.reservationHoldDays || 3;

  root.innerHTML = `
    <div class="page reservations-page">
      <div class="page-head">
        <div class="page-head-text">
          <p class="eyebrow">预约服务</p>
          <h1>预约管理</h1>
          <p class="page-sub">预约按提交时间自动排队。图书归还或新增复本时，系统会优先为队首读者保留 ${holdDays} 天，并发送站内通知。</p>
        </div>
      </div>
      <div class="rule-strip">
        <span>${icon('bookmark', 16)} 排队规则</span>
        <p>同一种图书同一读者仅可存在一条进行中的预约；保留到期未借阅将自动释放并顺延给下一位读者。</p>
      </div>
      <div class="card table-card">
        <div class="table-toolbar">
          <div class="table-toolbar-left"><div class="tabs" id="reservation-tabs" role="tablist" aria-label="预约范围"></div></div>
          <div class="table-toolbar-right">
            <div class="input-wrap">
              ${icon('search', 17)}
              <input class="input input-sm" id="reservation-search" type="search" placeholder="搜索读者、书名或证号" aria-label="搜索预约记录" value="${escapeHtml(state.q)}" />
            </div>
          </div>
        </div>
        <div class="table-summary-bar reservation-summary" id="reservation-summary">
          <span>正在加载预约数据…</span>
        </div>
        <div id="reservations-table">${skeletonRows(5)}</div>
        <div id="reservations-pagination"></div>
      </div>
    </div>`;

  const tabsEl = root.querySelector('#reservation-tabs');
  const tableEl = root.querySelector('#reservations-table');
  const paginationEl = root.querySelector('#reservations-pagination');
  const summaryEl = root.querySelector('#reservation-summary');
  const searchInput = root.querySelector('#reservation-search');

  function renderTabs(counts = {}) {
    tabsEl.innerHTML = TABS.map((tab) => {
      const count = counts[tab.key] ?? 0;
      return `<button type="button" class="tab ${state.scope === tab.key ? 'is-active' : ''}" role="tab" aria-selected="${state.scope === tab.key}" data-scope="${tab.key}">${tab.label}<span class="tab-count">${count}</span></button>`;
    }).join('');
  }

  function syncQuery() {
    ctx.setQuery({
      scope: state.scope === 'active' ? '' : state.scope,
      q: state.q,
      page: state.page > 1 ? state.page : '',
    });
  }

  async function load({ keepTable = false } = {}) {
    const seq = ++loadSeq;
    if (!keepTable) tableEl.innerHTML = skeletonRows(5);
    try {
      const data = await api(withQuery('/api/reservations', {
        scope: state.scope,
        q: state.q,
        page: state.page,
        pageSize: state.pageSize,
      }));
      if (seq !== loadSeq || !ctx.isActive()) return;
      state.data = data;
      state.page = data.pagination.page;
      renderTabs(data.counts);
      summaryEl.innerHTML = `
        <span><strong>${data.counts.waiting}</strong> 位读者正在排队</span>
        <span><strong class="text-warning">${data.counts.ready}</strong> 本已到书等待借阅</span>
        <span class="summary-note">${icon('clock', 14)} 到书后保留 ${holdDays} 天</span>`;
      tableEl.innerHTML = tableHtml(data.items, state);
      paginationEl.innerHTML = pagination(data.pagination, { unit: '条预约' });
      syncQuery();
    } catch (error) {
      if (seq !== loadSeq || !ctx.isActive()) return;
      tableEl.innerHTML = emptyState({
        iconName: 'alertTriangle',
        title: '预约列表暂时没有加载出来',
        text: error.message || '请稍后重试',
        action: `<button type="button" class="btn btn-secondary" data-action="retry">${icon('refresh', 16)} 重新加载</button>`,
      });
      paginationEl.innerHTML = '';
    }
  }

  const handleSearch = debounce(() => {
    state.q = searchInput.value.trim();
    state.page = 1;
    load();
  }, 280);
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
      renderTabs(state.data?.counts || {});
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
    const reservation = state.data?.items?.find((item) => item.id === Number(button.dataset.id));
    if (!reservation) return;
    if (action === 'cancel') {
      const ready = reservation.status === 'ready';
      const confirmed = await confirmDialog({
        title: '确认取消这条预约？',
        message: `将取消 <strong>${escapeHtml(reservation.reader.name)}</strong> 对《${escapeHtml(reservation.book.title)}》的预约。${ready ? '<br /><span class="text-warning">该复本当前已为读者保留，取消后会立即顺延给下一位排队读者。</span>' : ''}`,
        confirmText: '确认取消预约',
        danger: true,
        iconName: 'bookmark',
      });
      if (!confirmed) return;
      button.disabled = true;
      try {
        await api(`/api/reservations/${reservation.id}/cancel`, { method: 'POST', body: {} });
        toast('预约已取消', 'success');
        await load({ keepTable: true });
      } catch (error) {
        toastError(error, '取消预约失败');
        button.disabled = false;
      }
      return;
    }
    if (action === 'borrow-ready') {
      const confirmed = await confirmDialog({
        title: '确认为读者办理借阅？',
        message: `将为 <strong>${escapeHtml(reservation.reader.name)}</strong> 借出已预约保留的《${escapeHtml(reservation.book.title)}》，借期 ${ctx.settings.loanDays} 天。系统仍会校验该读者的逾期、欠费与借阅上限。`,
        confirmText: '确认借出',
        iconName: 'swap',
      });
      if (!confirmed) return;
      button.disabled = true;
      try {
        const data = await api('/api/loans', {
          method: 'POST',
          body: { userId: reservation.reader.id, bookId: reservation.book.id },
        });
        toast(
          `《${data.loan.book.title}》已借给 ${data.loan.reader.name}，应还日期 ${fmtDateCN(data.loan.dueDate, { year: true })}`,
          'success',
          '借阅办理成功',
        );
        await load({ keepTable: true });
      } catch (error) {
        toastError(error, '借阅办理失败');
        button.disabled = false;
      }
    }
  });

  renderTabs({});
  await load();
}
