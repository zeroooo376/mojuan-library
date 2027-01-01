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
  fineStatusMeta,
  fmtDate,
  fmtDateCN,
  fmtYuan,
  loanStatusMeta,
} from '../utils.js';

const TABS = [
  { key: 'borrowed', label: '在借' },
  { key: 'returned', label: '已归还' },
  { key: 'all', label: '全部' },
];

function summaryHtml(data) {
  const c = data.counts;
  const cards = [
    { label: '当前在借', value: String(c.borrowed), unit: '册', iconName: 'swap', tone: 'green', hint: '包含即将到期与逾期' },
    { label: '三天内到期', value: String(c.due_soon), unit: '册', iconName: 'clock', tone: 'amber', hint: c.due_soon ? '记得及时归还或续借' : '暂时没有临期图书' },
    { label: '已逾期', value: String(c.overdue), unit: '册', iconName: 'alertTriangle', tone: 'red', hint: c.overdue ? '逾期部分按日计收罚金' : '当前没有逾期图书' },
    { label: '待缴罚金', value: fmtYuan(data.unpaidFinesCents), unit: '', iconName: 'wallet', tone: 'blue', hint: data.unpaidFinesCents ? '请到服务台结清' : '没有待缴费用' },
  ];
  return cards
    .map(
      (card) => `
        <div class="reader-loan-stat ${card.tone}">
          <span class="icon-tile ${card.tone}">${icon(card.iconName, 20)}</span>
          <div><em>${card.label}</em><strong>${card.value}<small>${card.unit}</small></strong><span>${card.hint}</span></div>
        </div>`,
    )
    .join('');
}

function loanCardHtml(loan) {
  const status = loanStatusMeta(loan.status);
  const returned = loan.status === 'returned';
  const fineMeta = fineStatusMeta(loan.fineStatus);
  let note = '';
  if (returned && loan.fineCents > 0) {
    note = `
      <div class="loan-note ${loan.fineStatus === 'unpaid' ? 'is-danger' : ''}">
        ${icon(loan.fineStatus === 'unpaid' ? 'alertCircle' : 'info', 15)}
        <span>逾期 ${loan.overdueDays} 天 · 逾期费 <strong>${fmtYuan(loan.fineCents)}</strong> <span class="badge ${fineMeta.className}">${fineMeta.label}</span>${loan.fineStatus === 'unpaid' ? ' · 结清前暂时无法借阅或续借' : ''}</span>
      </div>`;
  } else if (!returned && loan.status === 'overdue') {
    note = `
      <div class="loan-note is-danger">
        ${icon('alertCircle', 15)}
        <span>已逾期 ${loan.overdueDays} 天，当前预计逾期费 <strong>${fmtYuan(loan.fineCents)}</strong>。请尽快归还，归还时按实际逾期天数结算。</span>
      </div>`;
  } else if (!returned && loan.status === 'due_soon') {
    note = `
      <div class="loan-note is-warning">
        ${icon('clock', 15)}
        <span>即将到期，请于 ${fmtDateCN(loan.dueDate, { year: true })} 前归还${loan.canRenew ? '，也可以办理一次续借' : ''}。</span>
      </div>`;
  }
  const actions = returned
    ? ''
    : `<div class="my-loan-actions">
         <button type="button" class="btn btn-secondary btn-sm" data-action="renew" data-id="${loan.id}" ${loan.canRenew ? '' : 'disabled'} title="${escapeHtml(loan.renewBlockedReason || '续借本图书')}">${icon('refresh', 15)} 续借</button>
         <button type="button" class="btn btn-primary btn-sm" data-action="return" data-id="${loan.id}">${icon('check', 15)} 自助归还</button>
       </div>`;
  return `
    <article class="my-loan-card">
      <span class="my-loan-cover">${bookCover(loan.book, 'sm')}</span>
      <div class="my-loan-main">
        <div class="my-loan-top">
          <button type="button" class="loan-book-link" data-action="open-book" data-book-id="${loan.bookId}">${escapeHtml(loan.book.title)}</button>
          <span class="badge ${status.className}">${status.label}</span>
        </div>
        <p class="my-loan-author">${escapeHtml(loan.book.author)} · ${escapeHtml(loan.book.category)}${loan.renewedCount > 0 ? ` · 已续借 ${loan.renewedCount} 次` : ''}</p>
        <div class="my-loan-dates">
          <span>${icon('calendar', 14)} 借出 ${fmtDate(loan.borrowedAt)}</span>
          <span class="${loan.status === 'overdue' ? 'text-danger' : loan.status === 'due_soon' ? 'text-warning' : ''}">${icon('clock', 14)} 应还 ${fmtDate(loan.dueDate)}</span>
          ${returned ? `<span>${icon('checkCircle', 14)} 已于 ${fmtDate(loan.returnedAt)} 归还</span>` : ''}
        </div>
        ${note}
      </div>
      ${actions}
    </article>`;
}

function listHtml(data, state) {
  if (!data.items.length) {
    const map = {
      borrowed: {
        iconName: 'bookOpen',
        title: '当前没有在借图书',
        text: '去馆藏里发现一本好书吧，借阅后可以在这里查看应还日期与续借。',
        action: '<a class="btn btn-primary" href="#/reader/catalog">去发现好书</a>',
      },
      returned: {
        iconName: 'checkCircle',
        title: '还没有归还记录',
        text: '归还过的图书会保留在这里，方便你回顾阅读足迹与罚金状态。',
        action: '<a class="btn btn-secondary" href="#/reader/catalog">浏览馆藏</a>',
      },
      all: {
        iconName: 'swap',
        title: '还没有借阅记录',
        text: '第一本借阅的图书，会成为你阅读旅程的起点。',
        action: '<a class="btn btn-primary" href="#/reader/catalog">去发现好书</a>',
      },
    };
    return emptyState(map[state.status] || map.all);
  }
  return `<div class="my-loan-list">${data.items.map(loanCardHtml).join('')}</div>`;
}

export async function mount(root, ctx, params = {}) {
  const state = {
    status: TABS.some((tab) => tab.key === params.status) ? params.status : 'borrowed',
    page: Math.max(1, Number(params.page) || 1),
    pageSize: 6,
  };
  let loadSeq = 0;
  let lastData = null;

  root.innerHTML = `
    <div class="page my-loans-page">
      <div class="page-head">
        <div class="page-head-text">
          <p class="eyebrow">阅读记录</p>
          <h1>我的借阅</h1>
          <p class="page-sub">查看当前在借与历史借阅，在线续借或自助归还。应还日期按图书馆所在时区计算。</p>
        </div>
        <div class="page-head-actions">
          <a class="btn btn-secondary" href="#/reader/catalog">${icon('search', 16)} 继续找书</a>
        </div>
      </div>
      <div class="reader-loan-summary" id="reader-loan-summary">
        ${'<div class="skeleton" style="height:100px;border-radius:18px"></div>'.repeat(4)}
      </div>
      <div id="reader-loan-alerts"></div>
      <div class="card my-loans-card">
        <div class="table-toolbar">
          <div class="table-toolbar-left"><div class="tabs" id="reader-loan-tabs" role="tablist" aria-label="借阅记录范围"></div></div>
        </div>
        <div id="my-loans-list">${skeletonRows(4)}</div>
        <div id="my-loans-pagination"></div>
      </div>
    </div>`;

  const summaryEl = root.querySelector('#reader-loan-summary');
  const alertsEl = root.querySelector('#reader-loan-alerts');
  const tabsEl = root.querySelector('#reader-loan-tabs');
  const listEl = root.querySelector('#my-loans-list');
  const paginationEl = root.querySelector('#my-loans-pagination');

  function renderTabs(counts = {}) {
    tabsEl.innerHTML = TABS.map((tab) => {
      const count = tab.key === 'all' ? counts.all ?? 0 : counts[tab.key] ?? 0;
      return `<button type="button" class="tab ${state.status === tab.key ? 'is-active' : ''}" role="tab" aria-selected="${state.status === tab.key}" data-tab-status="${tab.key}">${tab.label}<span class="tab-count">${count}</span></button>`;
    }).join('');
  }

  function syncQuery() {
    ctx.setQuery({ status: state.status, page: state.page > 1 ? state.page : '' });
  }

  async function load() {
    const seq = ++loadSeq;
    listEl.innerHTML = skeletonRows(4);
    try {
      const data = await api(withQuery('/api/loans', { status: state.status, page: state.page, pageSize: state.pageSize }));
      if (seq !== loadSeq || !ctx.isActive()) return;
      lastData = data;
      state.page = data.pagination.page;
      summaryEl.innerHTML = summaryHtml(data);
      alertsEl.innerHTML = data.unpaidFinesCents > 0
        ? `<div class="alert-banner danger reader-alert">${icon('wallet', 18)}<div class="alert-content"><strong>有 ${fmtYuan(data.unpaidFinesCents)} 逾期费待缴。</strong>请到图书馆服务台结清，否则暂时无法借阅或续借。归还逾期图书后也会继续产生罚金。</div></div>`
        : '';
      renderTabs(data.counts);
      listEl.innerHTML = listHtml(data, state);
      paginationEl.innerHTML = data.items.length ? pagination(data.pagination, { unit: '条借阅' }) : '';
      syncQuery();
    } catch (error) {
      if (seq !== loadSeq || !ctx.isActive()) return;
      listEl.innerHTML = emptyState({
        iconName: 'alertTriangle',
        title: '借阅记录暂时没有加载出来',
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
    const tab = event.target.closest('[data-tab-status]');
    if (tab) {
      const next = tab.dataset.tabStatus;
      if (next === state.status) return;
      state.status = next;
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
    const loan = lastData?.items?.find((item) => item.id === Number(button.dataset.id));
    if (!loan) return;
    if (action === 'renew') {
      if (button.disabled) return;
      button.disabled = true;
      button.classList.add('is-loading');
      try {
        const data = await api(`/api/loans/${loan.id}/renew`, { method: 'POST', body: {} });
        toast(`《${data.loan.book.title}》已续借，新的应还日期为 ${fmtDateCN(data.loan.dueDate, { year: true })}`, 'success', '续借成功');
        await load();
      } catch (error) {
        toastError(error, '续借未完成');
        button.disabled = false;
        button.classList.remove('is-loading');
      }
      return;
    }
    if (action === 'return') {
      const fineText = loan.fineCents > 0
        ? `<br /><span class="text-danger">当前已逾期 ${loan.overdueDays} 天，预计产生逾期费 <strong>${fmtYuan(loan.fineCents)}</strong>，归还后会记为待缴，需要到服务台结清。</span>`
        : '<br /><span class="muted">归还后系统会通知正在排队预约这本书的读者。</span>';
      const confirmed = await confirmDialog({
        title: '确认自助归还这本书？',
        message: `确认归还《${escapeHtml(loan.book.title)}》吗？${fineText}`,
        confirmText: '确认归还',
        iconName: 'swap',
      });
      if (!confirmed) return;
      button.disabled = true;
      button.classList.add('is-loading');
      try {
        const data = await api(`/api/loans/${loan.id}/return`, { method: 'POST', body: {} });
        toast(
          data.loan.fineCents > 0
            ? `《${data.loan.book.title}》已归还，产生逾期费 ${fmtYuan(data.loan.fineCents)}，请到服务台结清`
            : `《${data.loan.book.title}》已归还，感谢爱护图书`,
          'success',
          '归还成功',
        );
        ctx.refreshNotifications?.();
        await load();
      } catch (error) {
        toastError(error, '归还失败');
        button.disabled = false;
        button.classList.remove('is-loading');
      }
    }
  });

  renderTabs({});
  await load();
}
