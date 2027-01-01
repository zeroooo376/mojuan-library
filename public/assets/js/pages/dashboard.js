import { api } from '../api.js';
import { icon } from '../icons.js';
import { bookCover, emptyState, skeletonRows } from '../components.js';
import { CHART_COLORS, donutChart, lineChart } from '../charts.js';
import {
  auditActionLabel,
  auditEntityMeta,
  escapeHtml,
  fmtDateCN,
  fmtNumber,
  fmtYuan,
  greetingForNow,
  timeAgo,
  todayCN,
} from '../utils.js';
import { openBorrowModal } from './circulation.js';

function skeletonHtml() {
  return `
    <div class="skeleton" style="height:224px;border-radius:26px;margin-bottom:22px"></div>
    <div class="stats-grid">
      ${Array.from({ length: 4 }, () => '<div class="skeleton" style="height:148px;border-radius:20px"></div>').join('')}
    </div>
    <div class="dash-charts">
      <div class="skeleton" style="height:372px;border-radius:20px"></div>
      <div class="skeleton" style="height:372px;border-radius:20px"></div>
    </div>
    <div class="dash-lower">
      <div class="skeleton" style="height:350px;border-radius:20px"></div>
      <div class="skeleton" style="height:350px;border-radius:20px"></div>
    </div>`;
}

function aggregateCategories(categories) {
  const head = categories.slice(0, 7).map((item, index) => ({ ...item, color: CHART_COLORS[index] }));
  const rest = categories.slice(7);
  if (rest.length) {
    const copies = rest.reduce((sum, item) => sum + item.copies, 0);
    const titles = rest.reduce((sum, item) => sum + item.titles, 0);
    const activeLoans = rest.reduce((sum, item) => sum + item.activeLoans, 0);
    head.push({
      category: '其他分类',
      copies,
      titles,
      activeLoans,
      color: CHART_COLORS[head.length % CHART_COLORS.length],
    });
  }
  return head;
}

function statCardsHtml(data, ctx) {
  const s = data.stats;
  const readerLink = ctx.user.role === 'admin' ? '#/readers' : '#/reports';
  const cards = [
    {
      href: '#/books',
      label: '馆藏规模',
      value: fmtNumber(s.totalCopies),
      unit: '册',
      sub: `${fmtNumber(s.totalTitles)} 种图书 · 在架可借 ${fmtNumber(s.availableCopies)} 册`,
      icon: 'book',
      tone: 'green',
    },
    {
      href: '#/circulation?status=borrowed',
      label: '当前在借',
      value: fmtNumber(s.activeLoans),
      unit: '册',
      sub: `其中 ${fmtNumber(s.dueSoonLoans)} 册将在 3 天内到期`,
      icon: 'swap',
      tone: 'amber',
    },
    {
      href: readerLink,
      label: '注册读者',
      value: fmtNumber(s.totalReaders),
      unit: '位',
      sub: `${fmtNumber(s.activeReaders)} 位账号状态正常 · 待取预约 ${fmtNumber(s.readyReservations)} 本`,
      icon: 'users',
      tone: 'blue',
    },
    {
      href: '#/circulation?status=overdue',
      label: '逾期未还',
      value: fmtNumber(s.overdueLoans),
      unit: '册',
      sub: `待缴罚金 ${fmtYuan(s.unpaidFinesCents)} · 共 ${fmtNumber(s.unpaidFineCount)} 笔`,
      icon: 'alertTriangle',
      tone: 'red',
    },
  ];
  return cards
    .map(
      (card) => `
        <a class="stat-card stat-card--${card.tone}" href="${card.href}">
          <div class="stat-card-top">
            <span class="stat-card-label">${card.label}</span>
            <span class="stat-icon icon-tile ${card.tone}">${icon(card.icon, 21)}</span>
          </div>
          <div class="stat-value">${card.value}<span>${card.unit}</span></div>
          <div class="stat-sub">${escapeHtml(card.sub)}</div>
          <span class="stat-arrow">${icon('arrowUpRight', 15)}</span>
        </a>`,
    )
    .join('');
}

function attentionHtml(loans) {
  if (!loans.length) {
    return emptyState({
      iconName: 'checkCircle',
      title: '没有需要立即处理的借阅',
      text: '目前没有逾期或三天内到期的图书，馆务运行顺畅。',
    });
  }
  return `<div class="attention-list">${loans
    .map((loan) => {
      const overdue = loan.status === 'overdue';
      return `
        <a class="attention-row" href="#/circulation?status=${overdue ? 'overdue' : 'due_soon'}">
          <span class="attention-cover">${bookCover(loan.book, 'xs')}</span>
          <span class="attention-text">
            <strong>${escapeHtml(loan.book.title)}</strong>
            <span>${escapeHtml(loan.reader.name)} · ${escapeHtml(loan.reader.cardNumber || '')}</span>
          </span>
          <span class="attention-meta">
            <span class="badge ${overdue ? 'badge-danger' : 'badge-warning'}">${overdue ? `逾期 ${loan.overdueDays} 天` : '即将到期'}</span>
            <span class="attention-date">应还 ${fmtDateCN(loan.dueDate, { year: true })}</span>
          </span>
        </a>`;
    })
    .join('')}</div>`;
}

function activityHtml(items) {
  if (!items.length) {
    return emptyState({
      iconName: 'activity',
      title: '还没有操作记录',
      text: '日常借还、图书维护与公告发布都会记录在这里。',
    });
  }
  return `<div class="activity-list">${items
    .slice(0, 7)
    .map((item) => {
      const meta = auditEntityMeta(item.entity);
      return `
        <div class="activity-item">
          <span class="activity-icon">${icon(meta.icon, 15)}</span>
          <div class="activity-text">
            <p><strong>${escapeHtml(item.actorName)}</strong> · ${escapeHtml(auditActionLabel(item.action))}<span>${timeAgo(item.createdAt)}</span></p>
            <span>${escapeHtml(item.detail)}</span>
          </div>
        </div>`;
    })
    .join('')}</div>`;
}

function pageHtml(data, ctx) {
  const s = data.stats;
  const greeting = greetingForNow();
  const totalCopies = data.categories.reduce((sum, item) => sum + item.copies, 0);
  const donutCategories = aggregateCategories(data.categories);
  const heroText =
    s.overdueLoans > 0
      ? `今天有 <strong>${s.overdueLoans}</strong> 本图书已逾期，还有 <strong>${s.dueSoonLoans}</strong> 本将在三天内到期。及时提醒读者，让每本书顺利回到书架。`
      : s.dueSoonLoans > 0
        ? `今天没有逾期图书，有 <strong>${s.dueSoonLoans}</strong> 本将在三天内到期。可以提前提醒读者续借或归还。`
        : '今天没有逾期或临期的图书，馆务运行顺畅。可以趁此整理馆藏，或者为读者推荐几本好书。';
  const heroBooks = [
    { title: '活着', author: '余华', category: '文学', coverStyle: 0 },
    { title: '人类简史', author: '尤瓦尔·赫拉利', category: '历史', coverStyle: 2 },
    { title: '三体', author: '刘慈欣', category: '文学', coverStyle: 3 },
  ];
  const activityLink = ctx.user.role === 'admin'
    ? '<a class="link" href="#/logs">全部日志 <span aria-hidden="true">→</span></a>'
    : '';
  return `
    <section class="dash-hero">
      <div class="dash-hero-copy">
        <p class="eyebrow">工作台 · ${todayCN()}</p>
        <h2>${greeting}，${escapeHtml(ctx.user.name)}</h2>
        <p class="dash-hero-text">${heroText}</p>
        <div class="dash-hero-actions">
          <button type="button" class="btn btn-amber" data-action="quick-borrow">${icon('swap', 17)} 办理借阅</button>
          <button type="button" class="btn btn-hero-ghost" data-action="quick-add">${icon('plus', 17)} 新增图书</button>
          <button type="button" class="btn btn-hero-ghost" data-action="quick-reports">${icon('chart', 17)} 查看报表</button>
        </div>
      </div>
      <div class="dash-hero-art" aria-hidden="true">
        <span class="hero-orbit orbit-one"></span>
        <span class="hero-orbit orbit-two"></span>
        <div class="hero-books">
          ${heroBooks.map((book, index) => `<div class="hero-book hero-book-${index + 1}">${bookCover(book, 'lg')}</div>`).join('')}
        </div>
        <div class="hero-float-card">
          <span class="hero-float-icon">${icon('bookOpen', 16)}</span>
          <div><strong>${fmtNumber(s.totalLoans)}</strong><span>累计借阅册次</span></div>
        </div>
      </div>
    </section>

    <section class="stats-grid" aria-label="馆务数据概览">
      ${statCardsHtml(data, ctx)}
    </section>

    <section class="dash-charts">
      <div class="card card-pad chart-card">
        <div class="section-head compact">
          <div>
            <h3 class="section-title">${icon('chart', 19, 'title-icon')} 借阅趋势</h3>
            <p class="section-sub">近 6 个月借出与归还册次 · 统计截止 ${fmtDateCN(data.generatedAt, { year: true })}</p>
          </div>
          <div class="chart-legend">
            <span><i style="background:#2e6d56"></i>借出</span>
            <span><i style="background:#d39b55"></i>归还</span>
          </div>
        </div>
        <div class="chart-wrap">${lineChart(data.trend)}</div>
      </div>
      <div class="card card-pad chart-card">
        <div class="section-head compact">
          <div>
            <h3 class="section-title">${icon('library', 19, 'title-icon')} 馆藏分类</h3>
            <p class="section-sub">按馆藏册数统计的馆藏结构</p>
          </div>
        </div>
        ${
          data.categories.length
            ? `<div class="donut-layout">
                <div class="donut-wrap">${donutChart(donutCategories)}</div>
                <ul class="donut-legend">
                  ${donutCategories
                    .map(
                      (item) => `
                        <li>
                          <span class="legend-dot" style="background:${item.color}"></span>
                          <span class="legend-name">${escapeHtml(item.category)}</span>
                          <span class="legend-value">${fmtNumber(item.copies)} 册 <em>${totalCopies ? Math.round((item.copies / totalCopies) * 100) : 0}%</em></span>
                        </li>`,
                    )
                    .join('')}
                </ul>
              </div>`
            : emptyState({ iconName: 'library', title: '暂无馆藏分类数据', text: '添加图书后，这里会自动展示馆藏结构。' })
        }
      </div>
    </section>

    <section class="dash-lower">
      <div class="card card-pad attention-card">
        <div class="section-head compact">
          <div>
            <h3 class="section-title">${icon('clock', 19, 'title-icon')} 需要关注</h3>
            <p class="section-sub">逾期与三天内到期的借阅</p>
          </div>
          <a class="link" href="#/circulation?status=overdue">去处理 <span aria-hidden="true">→</span></a>
        </div>
        ${attentionHtml(data.attentionLoans)}
      </div>
      <div class="card card-pad activity-card">
        <div class="section-head compact">
          <div>
            <h3 class="section-title">${icon('activity', 19, 'title-icon')} 最近动态</h3>
            <p class="section-sub">馆务操作与系统记录</p>
          </div>
          ${activityLink}
        </div>
        ${activityHtml(data.recentActivity)}
      </div>
    </section>`;
}

export async function mount(root, ctx) {
  root.innerHTML = `<div class="page dashboard-page"><div id="dashboard-content">${skeletonHtml()}</div></div>`;
  const content = root.querySelector('#dashboard-content');
  let loading = false;

  async function load(silent = false) {
    if (loading) return;
    loading = true;
    if (!silent) content.innerHTML = skeletonHtml();
    try {
      const data = await api('/api/stats/overview?months=6');
      if (!ctx.isActive()) return;
      content.innerHTML = pageHtml(data, ctx);
    } catch (error) {
      if (!ctx.isActive()) return;
      content.innerHTML = `<div class="card">${emptyState({
        iconName: 'alertTriangle',
        title: '概览数据暂时没有加载出来',
        text: error.message || '请稍后重试',
        action: '<button type="button" class="btn btn-secondary" data-action="retry">' + icon('refresh', 16) + ' 重新加载</button>',
      })}</div>`;
    } finally {
      loading = false;
    }
  }

  root.addEventListener('click', (event) => {
    const actionButton = event.target.closest('[data-action]');
    const action = actionButton?.dataset.action;
    if (action === 'retry') {
      load();
      return;
    }
    if (action === 'quick-borrow') {
      openBorrowModal(ctx, { onDone: () => load(true) });
      return;
    }
    if (action === 'quick-add') {
      ctx.navigate('/books?action=new');
      return;
    }
    if (action === 'quick-reports') {
      ctx.navigate('/reports');
    }
  });

  await load();
}
