import { api, withQuery } from '../api.js';
import { icon } from '../icons.js';
import {
  avatar,
  bindPagination,
  bookCover,
  confirmDialog,
  emptyState,
  fineCell,
  openModal,
  pagination,
  skeletonRows,
  toast,
  toastError,
} from '../components.js';
import {
  debounce,
  escapeHtml,
  fineStatusMeta,
  fmtDate,
  fmtDateCN,
  fmtYuan,
  loanStatusMeta,
} from '../utils.js';

const TAB_DEFS = [
  { key: 'borrowed', label: '借阅中' },
  { key: 'due_soon', label: '即将到期' },
  { key: 'overdue', label: '已逾期' },
  { key: 'returned', label: '已归还' },
  { key: 'all', label: '全部' },
];

/* --------------------------------------------------------------------------
   Borrow modal
   -------------------------------------------------------------------------- */

export function openBorrowModal(ctx, { onDone } = {}) {
  const settings = ctx.settings || {};
  const state = { reader: null, book: null, readerResults: [], bookResults: [], busy: false };
  let readersSeq = 0;
  let booksSeq = 0;
  const modal = openModal({
    title: '办理借阅',
    kicker: 'Circulation',
    subtitle: `选择读者与图书，借期 ${settings.loanDays || 30} 天；系统会自动校验借阅资格、库存与预约保留。`,
    size: 'xl',
    body: `
      <div class="borrow-modal">
        <div class="borrow-steps">
          <section class="borrow-panel">
            <div class="borrow-panel-head">
              <span class="step-badge">1</span>
              <div><h3>选择读者</h3><p>支持姓名、读者证号或用户名搜索</p></div>
            </div>
            <div class="input-wrap borrow-search">
              ${icon('search', 17)}
              <input class="input" id="borrow-reader-search" type="search" placeholder="搜索读者…" autocomplete="off" aria-label="搜索读者" />
            </div>
            <div class="pick-list" id="borrow-reader-results"></div>
          </section>
          <section class="borrow-panel">
            <div class="borrow-panel-head">
              <span class="step-badge">2</span>
              <div><h3>选择图书</h3><p>优先展示当前可借的馆藏</p></div>
            </div>
            <div class="input-wrap borrow-search">
              ${icon('search', 17)}
              <input class="input" id="borrow-book-search" type="search" placeholder="搜索书名、作者或 ISBN…" autocomplete="off" aria-label="搜索图书" />
            </div>
            <div class="pick-list" id="borrow-book-results"></div>
          </section>
        </div>
        <div class="borrow-summary" id="borrow-summary"></div>
      </div>`,
    footer: `
      <button type="button" class="btn btn-secondary" data-modal-close>取消</button>
      <button type="button" class="btn btn-primary" id="borrow-submit" disabled>${icon('swap', 16)} 确认借出</button>`,
  });

  const readerInput = modal.body.querySelector('#borrow-reader-search');
  const bookInput = modal.body.querySelector('#borrow-book-search');
  const readerResults = modal.body.querySelector('#borrow-reader-results');
  const bookResults = modal.body.querySelector('#borrow-book-results');
  const summary = modal.body.querySelector('#borrow-summary');
  const submitButton = modal.overlay.querySelector('#borrow-submit');

  const loadingHtml = '<div class="pick-loading">' +
    '<div class="skeleton skeleton-row" style="height:52px"></div>'.repeat(3) +
    '</div>';

  function readerItemHtml(item) {
    const selected = state.reader?.id === item.id;
    return `
      <button type="button" class="pick-item ${selected ? 'is-selected' : ''}" data-pick-reader="${item.id}">
        ${avatar(item.name, 'sm')}
        <span class="pick-text">
          <strong>${escapeHtml(item.name)}</strong>
          <span>${escapeHtml(item.cardNumber || item.username)} · 在借 ${item.activeLoans || 0} / ${settings.maxBorrow || 5}</span>
        </span>
        <span class="pick-side">
          ${item.overdueLoans > 0 ? `<span class="pick-warn">逾期 ${item.overdueLoans}</span>` : ''}
          ${item.unpaidFinesCents > 0 ? `<span class="pick-warn">欠费 ${fmtYuan(item.unpaidFinesCents)}</span>` : ''}
          ${selected ? `<span class="pick-check">${icon('check', 14)}</span>` : ''}
        </span>
      </button>`;
  }

  function bookItemHtml(item) {
    const selected = state.book?.id === item.id;
    const unavailable = item.availableCopies <= 0;
    return `
      <button type="button" class="pick-item pick-book ${selected ? 'is-selected' : ''}" data-pick-book="${item.id}" ${unavailable ? 'disabled' : ''}>
        <span class="pick-cover">${bookCover(item, 'xs')}</span>
        <span class="pick-text">
          <strong>${escapeHtml(item.title)}</strong>
          <span>${escapeHtml(item.author)} · ${escapeHtml(item.category)}</span>
        </span>
        <span class="pick-side">
          <span class="pick-avail ${unavailable ? 'is-out' : ''}">${unavailable ? '已借完' : `可借 ${item.availableCopies}/${item.totalCopies}`}</span>
          ${item.availableCopies > 0 && item.availableCopies - item.borrowableCopies > 0 ? '<span class="pick-note">含预约保留</span>' : ''}
          ${selected ? `<span class="pick-check">${icon('check', 14)}</span>` : ''}
        </span>
      </button>`;
  }

  function renderReaders() {
    readerResults.innerHTML = state.readerResults.length
      ? state.readerResults.map(readerItemHtml).join('')
      : '<div class="pick-empty">没有找到符合条件的读者</div>';
  }

  function renderBooks() {
    bookResults.innerHTML = state.bookResults.length
      ? state.bookResults.map(bookItemHtml).join('')
      : '<div class="pick-empty">没有找到符合条件的图书</div>';
  }

  function renderSummary() {
    if (!state.reader && !state.book) {
      summary.innerHTML = `<div class="borrow-hint">${icon('info', 16)} 请先选择读者，再选择要借出的图书。</div>`;
    } else if (state.reader && !state.book) {
      summary.innerHTML = `
        <div class="borrow-hint">${icon('info', 16)} 已选择读者 <strong>${escapeHtml(state.reader.name)}</strong>，继续选择一本图书。</div>`;
    } else if (!state.reader && state.book) {
      summary.innerHTML = `
        <div class="borrow-hint">${icon('info', 16)} 已选择《${escapeHtml(state.book.title)}》，请选择借阅读者。</div>`;
    } else {
      const due = new Date();
      due.setDate(due.getDate() + Number(settings.loanDays || 30));
      summary.innerHTML = `
        <div class="borrow-preview">
          <span class="borrow-preview-label">即将办理</span>
          <span class="borrow-preview-main"><strong>${escapeHtml(state.reader.name)}</strong> 借阅《${escapeHtml(state.book.title)}》</span>
          <span class="borrow-preview-due">借期 ${settings.loanDays || 30} 天 · 预计应还 ${fmtDateCN(due, { year: true })}</span>
        </div>
        <div class="form-alert hidden" id="borrow-error" role="alert">${icon('alertCircle', 16)}<span></span></div>`;
    }
    submitButton.disabled = !(state.reader && state.book) || state.busy;
  }

  function showError(message) {
    const box = summary.querySelector('#borrow-error');
    if (box) {
      box.querySelector('span').textContent = message;
      box.classList.remove('hidden');
    } else {
      summary.innerHTML = `<div class="form-alert" role="alert">${icon('alertCircle', 16)}<span>${escapeHtml(message)}</span></div>`;
    }
  }

  async function loadReaders(q = '') {
    const seq = ++readersSeq;
    readerResults.innerHTML = loadingHtml;
    try {
      const data = await api(withQuery('/api/users', { role: 'reader', status: 'active', q, page: 1, pageSize: 8 }));
      if (seq !== readersSeq || !modal.overlay.isConnected) return;
      state.readerResults = data.items;
      renderReaders();
    } catch (error) {
      if (seq !== readersSeq || !modal.overlay.isConnected) return;
      readerResults.innerHTML = `<div class="pick-empty">${escapeHtml(error.message || '加载失败')}</div>`;
    }
  }

  async function loadBooks(q = '') {
    const seq = ++booksSeq;
    bookResults.innerHTML = loadingHtml;
    try {
      const data = await api(withQuery('/api/books', { q, sort: 'available', page: 1, pageSize: 8 }));
      if (seq !== booksSeq || !modal.overlay.isConnected) return;
      state.bookResults = data.items;
      renderBooks();
    } catch (error) {
      if (seq !== booksSeq || !modal.overlay.isConnected) return;
      bookResults.innerHTML = `<div class="pick-empty">${escapeHtml(error.message || '加载失败')}</div>`;
    }
  }

  const searchReaders = debounce(() => {
    if (modal.overlay.isConnected) loadReaders(readerInput.value.trim());
  }, 260);
  const searchBooks = debounce(() => {
    if (modal.overlay.isConnected) loadBooks(bookInput.value.trim());
  }, 260);
  readerInput.addEventListener('input', searchReaders);
  bookInput.addEventListener('input', searchBooks);

  modal.body.addEventListener('click', (event) => {
    const readerButton = event.target.closest('[data-pick-reader]');
    if (readerButton) {
      const item = state.readerResults.find((entry) => entry.id === Number(readerButton.dataset.pickReader));
      if (!item) return;
      state.reader = item;
      renderReaders();
      renderSummary();
      return;
    }
    const bookButton = event.target.closest('[data-pick-book]');
    if (bookButton && !bookButton.disabled) {
      const item = state.bookResults.find((entry) => entry.id === Number(bookButton.dataset.pickBook));
      if (!item) return;
      state.book = item;
      renderBooks();
      renderSummary();
    }
  });

  submitButton.addEventListener('click', async () => {
    if (!state.reader || !state.book || state.busy) return;
    state.busy = true;
    submitButton.classList.add('is-loading');
    submitButton.disabled = true;
    const errorBox = summary.querySelector('#borrow-error');
    if (errorBox) errorBox.classList.add('hidden');
    try {
      const data = await api('/api/loans', {
        method: 'POST',
        body: { userId: state.reader.id, bookId: state.book.id },
      });
      modal.close();
      toast(
        `《${data.loan.book.title}》已借给 ${data.loan.reader.name}，请于 ${fmtDateCN(data.loan.dueDate, { year: true })} 前归还`,
        'success',
        '借阅办理成功',
      );
      onDone?.();
    } catch (error) {
      state.busy = false;
      submitButton.classList.remove('is-loading');
      submitButton.disabled = false;
      showError(error.message || '借阅办理失败');
      loadBooks(bookInput.value.trim());
    }
  });

  renderSummary();
  loadReaders('');
  loadBooks('');
  return modal;
}

/* --------------------------------------------------------------------------
   Circulation page
   -------------------------------------------------------------------------- */

function tableHtml(items, ctx) {
  if (!items.length) {
    return emptyState({
      iconName: 'swap',
      title: '当前筛选条件下没有借阅记录',
      text: '可以切换上方状态或清空搜索关键词，也可以直接办理一笔新的借阅。',
      action: `<button type="button" class="btn btn-primary" data-action="open-borrow">${icon('plus', 16)} 办理借阅</button>`,
    });
  }
  const rows = items
    .map((loan) => {
      const status = loanStatusMeta(loan.status);
      let actions;
      if (loan.status === 'returned') {
        if (loan.fineStatus === 'unpaid' && loan.fineCents > 0) {
          actions = `
            <button type="button" class="btn btn-xs btn-soft" data-action="pay-fine" data-id="${loan.id}">${icon('wallet', 13)} 收费</button>
            <button type="button" class="btn btn-xs btn-ghost" data-action="waive-fine" data-id="${loan.id}">免除</button>`;
        } else {
          actions = `<span class="action-muted">已办结</span>`;
        }
      } else {
        actions = `
          ${loan.canRenew ? `<button type="button" class="btn btn-xs btn-secondary" data-action="renew" data-id="${loan.id}" title="延长 ${ctx.settings.renewDays} 天">${icon('refresh', 13)} 续借</button>` : ''}
          <button type="button" class="btn btn-xs btn-primary" data-action="return" data-id="${loan.id}">${icon('check', 13)} 归还</button>`;
      }
      const dueClass = loan.status === 'overdue' ? 'text-danger' : loan.status === 'due_soon' ? 'text-warning' : '';
      return `
        <tr>
          <td>
            <div class="user-inline">
              ${avatar(loan.reader.name, 'sm')}
              <div class="user-inline-text">
                <span class="user-inline-name">${escapeHtml(loan.reader.name)}</span>
                <span class="user-inline-sub">${escapeHtml(loan.reader.cardNumber || loan.reader.username)}</span>
              </div>
            </div>
          </td>
          <td>
            <div class="book-cell">
              ${bookCover(loan.book, 'xs')}
              <div class="book-cell-text">
                <span class="table-primary">${escapeHtml(loan.book.title)}</span>
                <span class="table-secondary">${escapeHtml(loan.book.author)}</span>
              </div>
            </div>
          </td>
          <td class="nowrap">${fmtDate(loan.borrowedAt)}</td>
          <td class="nowrap ${dueClass}">${fmtDate(loan.dueDate)}${loan.overdueDays > 0 && loan.status !== 'returned' ? `<span class="table-secondary text-danger">已逾期 ${loan.overdueDays} 天</span>` : loan.renewedCount > 0 ? `<span class="table-secondary">已续借 ${loan.renewedCount} 次</span>` : ''}</td>
          <td><span class="badge ${status.className}">${status.label}</span></td>
          <td>${fineCell(loan)}</td>
          <td class="col-actions"><div class="row-actions">${actions}</div></td>
        </tr>`;
    })
    .join('');
  return `
    <div class="table-scroll">
      <table class="data-table loans-table">
        <thead>
          <tr>
            <th>读者</th>
            <th>图书</th>
            <th>借出日期</th>
            <th>应还日期</th>
            <th>状态</th>
            <th>罚金</th>
            <th class="col-actions">操作</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

export async function mount(root, ctx, params = {}) {
  const allowedStatuses = TAB_DEFS.map((tab) => tab.key);
  const state = {
    status: allowedStatuses.includes(params.status) ? params.status : 'borrowed',
    q: params.q || '',
    page: Math.max(1, Number(params.page) || 1),
    pageSize: 8,
    data: null,
  };
  let loadSeq = 0;

  root.innerHTML = `
    <div class="page circulation-page">
      <div class="page-head">
        <div class="page-head-text">
          <p class="eyebrow">流通管理</p>
          <h1>借阅流通</h1>
          <p class="page-sub">办理借阅、归还、续借与罚金结算。借期 ${ctx.settings.loanDays} 天 · 最多可借 ${ctx.settings.maxBorrow} 册 · 可续借 ${ctx.settings.maxRenews} 次 · 逾期费 ${fmtYuan(ctx.settings.finePerDayCents)} / 册 / 天。</p>
        </div>
        <div class="page-head-actions">
          <button type="button" class="btn btn-primary" data-action="open-borrow">${icon('swap', 17)} 办理借阅</button>
        </div>
      </div>
      <div class="card table-card">
        <div class="table-toolbar">
          <div class="table-toolbar-left"><div class="tabs" id="loan-tabs" role="tablist" aria-label="借阅状态"></div></div>
          <div class="table-toolbar-right">
            <div class="input-wrap">
              ${icon('search', 17)}
              <input class="input input-sm" id="loan-search" type="search" placeholder="搜索读者、书名或 ISBN" aria-label="搜索借阅记录" value="${escapeHtml(state.q)}" />
            </div>
          </div>
        </div>
        <div id="loans-table">${skeletonRows(5)}</div>
        <div id="loans-pagination"></div>
      </div>
    </div>`;

  const tabsEl = root.querySelector('#loan-tabs');
  const tableEl = root.querySelector('#loans-table');
  const paginationEl = root.querySelector('#loans-pagination');
  const searchInput = root.querySelector('#loan-search');

  function renderTabs(counts = {}) {
    tabsEl.innerHTML = TAB_DEFS.map((tab) => {
      const count = counts[tab.key] ?? 0;
      const alert = tab.key === 'overdue' && count > 0 ? 'is-alert' : '';
      return `<button type="button" class="tab ${state.status === tab.key ? 'is-active' : ''}" role="tab" aria-selected="${state.status === tab.key}" data-tab-status="${tab.key}">${tab.label}<span class="tab-count ${alert}">${count}</span></button>`;
    }).join('');
  }

  function syncQuery() {
    ctx.setQuery({ status: state.status, q: state.q, page: state.page > 1 ? state.page : '' });
  }

  async function load({ keepTable = false } = {}) {
    const seq = ++loadSeq;
    if (!keepTable) tableEl.innerHTML = skeletonRows(5);
    try {
      const data = await api(withQuery('/api/loans', {
        status: state.status,
        q: state.q,
        page: state.page,
        pageSize: state.pageSize,
      }));
      if (seq !== loadSeq || !ctx.isActive()) return;
      state.data = data;
      state.page = data.pagination.page;
      renderTabs(data.counts);
      tableEl.innerHTML = tableHtml(data.items, ctx);
      paginationEl.innerHTML = pagination(data.pagination);
      syncQuery();
    } catch (error) {
      if (seq !== loadSeq || !ctx.isActive()) return;
      tableEl.innerHTML = emptyState({
        iconName: 'alertTriangle',
        title: '借阅记录暂时没有加载出来',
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

  async function doReturn(loan) {
    const fineText = loan.fineCents > 0
      ? `<br /><span class="text-danger">当前已逾期 ${loan.overdueDays} 天，预计产生逾期费 <strong>${fmtYuan(loan.fineCents)}</strong>，归还后将记为待缴。</span>`
      : '<br /><span class="muted">归还后复本将重新开放借阅，并自动通知排队中的预约读者。</span>';
    const message = `确认将 <strong>${escapeHtml(loan.reader.name)}</strong> 借阅的《${escapeHtml(loan.book.title)}》办理归还吗？${fineText}`;
    const confirmed = await confirmDialog({
      title: '确认归还图书？',
      message,
      confirmText: '确认归还',
      iconName: 'swap',
    });
    if (!confirmed) return;
    try {
      const data = await api(`/api/loans/${loan.id}/return`, { method: 'POST', body: {} });
      const fine = data.loan.fineCents;
      toast(
        fine > 0
          ? `《${data.loan.book.title}》已归还，产生逾期费 ${fmtYuan(fine)}，已记入读者待缴罚金`
          : `《${data.loan.book.title}》已归还，复本已重新上架`,
        'success',
        '归还成功',
      );
      await load({ keepTable: true });
    } catch (error) {
      toastError(error, '归还失败');
    }
  }

  async function doRenew(loan) {
    try {
      const data = await api(`/api/loans/${loan.id}/renew`, { method: 'POST', body: {} });
      toast(`《${data.loan.book.title}》已续借，新的应还日期为 ${fmtDateCN(data.loan.dueDate, { year: true })}`, 'success', '续借成功');
    } catch (error) {
      toastError(error, '续借未完成');
    }
    await load({ keepTable: true });
  }

  async function doSettle(loan, action) {
    const isPay = action === 'pay';
    const confirmed = await confirmDialog({
      title: isPay ? '确认收取逾期费？' : '确认免除逾期费？',
      message: isPay
        ? `确认已向 <strong>${escapeHtml(loan.reader.name)}</strong> 收取《${escapeHtml(loan.book.title)}》的逾期费 <strong>${fmtYuan(loan.fineCents)}</strong>？此操作会记为已缴。`
        : `确认免除 <strong>${escapeHtml(loan.reader.name)}</strong> 在《${escapeHtml(loan.book.title)}》上的逾期费 <strong>${fmtYuan(loan.fineCents)}</strong>？免除后不可撤销。`,
      confirmText: isPay ? '确认已收取' : '确认免除',
      danger: !isPay,
      iconName: 'wallet',
    });
    if (!confirmed) return;
    try {
      await api(`/api/loans/${loan.id}/fine`, { method: 'POST', body: { action } });
      toast(isPay ? '逾期费已标记为已缴' : '逾期费已免除', 'success');
      await load({ keepTable: true });
    } catch (error) {
      toastError(error, '罚金处理失败');
    }
  }

  root.addEventListener('click', async (event) => {
    const tab = event.target.closest('[data-tab-status]');
    if (tab) {
      const next = tab.dataset.tabStatus;
      if (next === state.status) return;
      state.status = next;
      state.page = 1;
      renderTabs(state.data?.counts || {});
      await load();
      return;
    }
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'retry') {
      load();
      return;
    }
    if (action === 'open-borrow') {
      openBorrowModal(ctx, { onDone: () => load({ keepTable: true }) });
      return;
    }
    const loan = state.data?.items?.find((item) => item.id === Number(button.dataset.id));
    if (!loan) return;
    if (action === 'return') {
      if (button.disabled) return;
      button.disabled = true;
      await doReturn(loan);
    } else if (action === 'renew') {
      if (button.disabled) return;
      button.disabled = true;
      await doRenew(loan);
    } else if (action === 'pay-fine' || action === 'waive-fine') {
      button.disabled = true;
      await doSettle(loan, action === 'pay-fine' ? 'pay' : 'waive');
    }
  });

  renderTabs({});
  await load();
}
