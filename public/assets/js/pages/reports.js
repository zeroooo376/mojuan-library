import { api, withQuery } from '../api.js';
import { icon } from '../icons.js';
import {
  avatar,
  bookCover,
  emptyState,
  runDownload,
  skeletonRows,
} from '../components.js';
import { CHART_COLORS, lineChart } from '../charts.js';
import {
  escapeHtml,
  fmtDateCN,
  fmtNumber,
  fmtYuan,
  pct,
} from '../utils.js';

function skeletonHtml() {
  return `
    <div class="report-stats-grid">${Array.from({ length: 4 }, () => '<div class="skeleton" style="height:118px;border-radius:20px"></div>').join('')}</div>
    <div class="skeleton" style="height:364px;border-radius:20px;margin-top:22px"></div>
    <div class="report-grid" style="margin-top:22px">
      <div class="skeleton" style="height:390px;border-radius:20px"></div>
      <div class="skeleton" style="height:390px;border-radius:20px"></div>
    </div>`;
}

function reportHtml(data, ctx) {
  const s = data.stats;
  const totalCopies = data.categories.reduce((sum, item) => sum + item.copies, 0) || 1;
  const summary = [
    { label: '馆藏规模', value: fmtNumber(s.totalCopies), unit: '册', sub: `${fmtNumber(s.totalTitles)} 种图书 · ${fmtNumber(s.availableCopies)} 册在架`, iconName: 'library', tone: 'green' },
    { label: '历史借阅总量', value: fmtNumber(s.totalLoans), unit: '册次', sub: `已归还 ${fmtNumber(s.returnedLoans)} 册次 · 当前在借 ${fmtNumber(s.activeLoans)} 册`, iconName: 'swap', tone: 'amber' },
    { label: '注册读者', value: fmtNumber(s.totalReaders), unit: '位', sub: `${fmtNumber(s.activeReaders)} 位账号状态正常 · 待取预约 ${fmtNumber(s.readyReservations)} 本`, iconName: 'users', tone: 'blue' },
    { label: '待缴罚金', value: fmtYuan(s.unpaidFinesCents), unit: '', sub: `${fmtNumber(s.unpaidFineCount)} 笔待处理 · 逾期未还 ${fmtNumber(s.overdueLoans)} 册`, iconName: 'wallet', tone: 'red' },
  ];
  const categoryMax = Math.max(1, ...data.categories.map((item) => item.copies));
  const readerMax = Math.max(1, ...data.topReaders.map((item) => item.loanCount));
  return `
    <div class="report-stats-grid">
      ${summary
        .map(
          (item) => `
            <div class="report-stat-card card">
              <span class="icon-tile ${item.tone}">${icon(item.iconName, 21)}</span>
              <div class="report-stat-main">
                <span class="report-stat-label">${item.label}</span>
                <div class="report-stat-value">${item.value}<small>${item.unit}</small></div>
                <span class="report-stat-sub">${escapeHtml(item.sub)}</span>
              </div>
            </div>`,
        )
        .join('')}
    </div>

    <div class="card card-pad chart-card report-chart-card">
      <div class="section-head compact">
        <div>
          <h3 class="section-title">${icon('chart', 19, 'title-icon')} 借阅流通趋势</h3>
          <p class="section-sub">近 ${data.rangeMonths} 个月借出与归还册次 · 统计截止 ${fmtDateCN(data.generatedAt, { year: true })}</p>
        </div>
        <div class="chart-legend">
          <span><i style="background:#2e6d56"></i>借出</span>
          <span><i style="background:#d39b55"></i>归还</span>
        </div>
      </div>
      <div class="chart-wrap">${lineChart(data.trend)}</div>
    </div>

    <div class="report-grid">
      <section class="card card-pad report-card">
        <div class="section-head compact">
          <div>
            <h3 class="section-title">${icon('library', 19, 'title-icon')} 分类馆藏结构</h3>
            <p class="section-sub">各分类的馆藏册数、品种与当前在借</p>
          </div>
        </div>
        ${
          data.categories.length
            ? `<div class="category-bars">${data.categories
                .map(
                  (item, index) => `
                    <div class="category-bar-row">
                      <div class="category-bar-top">
                        <span><i class="legend-dot" style="background:${CHART_COLORS[index % CHART_COLORS.length]}"></i><strong>${escapeHtml(item.category)}</strong><em>${item.titles} 种 · 在借 ${item.activeLoans} 册</em></span>
                        <span>${fmtNumber(item.copies)} 册 <em>${pct(item.copies, totalCopies)}%</em></span>
                      </div>
                      <div class="category-bar-track"><span style="width:${Math.max(4, Math.round((item.copies / categoryMax) * 100))}%;background:${CHART_COLORS[index % CHART_COLORS.length]}"></span></div>
                    </div>`,
                )
                .join('')}</div>`
            : emptyState({ iconName: 'library', title: '暂无馆藏分类数据' })
        }
      </section>

      <section class="card card-pad report-card">
        <div class="section-head compact">
          <div>
            <h3 class="section-title">${icon('users', 19, 'title-icon')} 读者借阅榜</h3>
            <p class="section-sub">按历史累计借阅册次排名</p>
          </div>
        </div>
        ${
          data.topReaders.length
            ? `<ol class="reader-rank-list">${data.topReaders
                .map(
                  (reader, index) => `
                    <li class="reader-rank-row">
                      <span class="rank-num rank-${index + 1}">${String(index + 1).padStart(2, '0')}</span>
                      ${avatar(reader.name, 'sm')}
                      <span class="rank-reader">
                        <strong>${escapeHtml(reader.name)}</strong>
                        <span>${escapeHtml(reader.cardNumber || '')}</span>
                      </span>
                      <span class="rank-bar"><i style="width:${Math.max(8, Math.round((reader.loanCount / readerMax) * 100))}%"></i></span>
                      <span class="rank-value"><strong>${fmtNumber(reader.loanCount)}</strong><small>册次</small></span>
                    </li>`,
                )
                .join('')}</ol>`
            : emptyState({ iconName: 'users', title: '暂无读者借阅数据' })
        }
      </section>
    </div>

    <section class="card card-pad report-card report-popular-card">
      <div class="section-head compact">
        <div>
          <h3 class="section-title">${icon('star', 19, 'title-icon')} 热门图书排行</h3>
          <p class="section-sub">按历史累计借阅次数统计 · TOP 6</p>
        </div>
        <a class="link" href="#/books?sort=popular">查看馆藏 <span aria-hidden="true">→</span></a>
      </div>
      ${
        data.popularBooks.length
          ? `<div class="popular-rank-grid">${data.popularBooks
              .map(
                (book, index) => `
                  <div class="popular-rank-item">
                    <span class="popular-rank-num">${String(index + 1).padStart(2, '0')}</span>
                    <span class="popular-rank-cover">${bookCover(book, 'sm')}</span>
                    <div class="popular-rank-text">
                      <strong>${escapeHtml(book.title)}</strong>
                      <span>${escapeHtml(book.author)} · ${escapeHtml(book.category)}</span>
                      <div class="popular-rank-meta"><span>${icon('swap', 13)} 借阅 ${fmtNumber(book.loanCount)} 次</span><span class="badge ${book.availableCopies > 0 ? 'badge-success' : 'badge-neutral'}">${book.availableCopies > 0 ? `在架 ${book.availableCopies}/${book.totalCopies}` : '已借完'}</span></div>
                    </div>
                  </div>`,
              )
              .join('')}</div>`
          : `<div>${emptyState({ iconName: 'star', title: '暂无借阅排行数据' })}</div>`
      }
    </section>`;
}

export async function mount(root, ctx, params = {}) {
  const allowedMonths = [3, 6, 12];
  const state = {
    months: allowedMonths.includes(Number(params.months)) ? Number(params.months) : 6,
    data: null,
  };
  let loadSeq = 0;

  root.innerHTML = `
    <div class="page reports-page">
      <div class="page-head">
        <div class="page-head-text">
          <p class="eyebrow">统计分析</p>
          <h1>数据报表</h1>
          <p class="page-sub">从馆藏结构到借阅热度，一页读懂图书馆的运行情况。可将馆藏、借阅与用户清单导出为 CSV 进一步分析。</p>
        </div>
        <div class="page-head-actions report-actions">
          <select class="select select-sm report-range" id="report-months" aria-label="统计周期">
            <option value="3" ${state.months === 3 ? 'selected' : ''}>近 3 个月</option>
            <option value="6" ${state.months === 6 ? 'selected' : ''}>近 6 个月</option>
            <option value="12" ${state.months === 12 ? 'selected' : ''}>近 12 个月</option>
          </select>
          <button type="button" class="btn btn-secondary btn-sm" data-export="books">${icon('download', 15)} 导出馆藏</button>
          <button type="button" class="btn btn-secondary btn-sm" data-export="loans">${icon('download', 15)} 导出借阅</button>
          ${ctx.user.role === 'admin' ? `<button type="button" class="btn btn-secondary btn-sm" data-export="readers">${icon('download', 15)} 导出用户</button>` : ''}
        </div>
      </div>
      <div id="reports-content">${skeletonHtml()}</div>
    </div>`;

  const content = root.querySelector('#reports-content');
  const monthSelect = root.querySelector('#report-months');
  const exportMap = {
    books: ['/api/export/books.csv', '图书目录.csv'],
    loans: ['/api/export/loans.csv', '借阅记录.csv'],
    readers: ['/api/export/readers.csv', '用户清单.csv'],
  };

  async function load() {
    const seq = ++loadSeq;
    content.innerHTML = skeletonHtml();
    try {
      const data = await api(withQuery('/api/stats/overview', { months: state.months }));
      if (seq !== loadSeq || !ctx.isActive()) return;
      state.data = data;
      content.innerHTML = reportHtml(data, ctx);
      ctx.setQuery({ months: state.months === 6 ? '' : state.months });
    } catch (error) {
      if (seq !== loadSeq || !ctx.isActive()) return;
      content.innerHTML = `<div class="card">${emptyState({
        iconName: 'alertTriangle',
        title: '报表数据暂时没有加载出来',
        text: error.message || '请稍后重试',
        action: `<button type="button" class="btn btn-secondary" data-action="retry">${icon('refresh', 16)} 重新加载</button>`,
      })}</div>`;
    }
  }

  monthSelect.addEventListener('change', () => {
    state.months = Number(monthSelect.value) || 6;
    load();
  });

  root.addEventListener('click', (event) => {
    const exportButton = event.target.closest('[data-export]');
    if (exportButton) {
      const target = exportMap[exportButton.dataset.export];
      if (target) runDownload(target[0], target[1]);
      return;
    }
    if (event.target.closest('[data-action="retry"]')) load();
  });

  await load();
}
