import { api } from '../api.js';
import { icon } from '../icons.js';
import {
  bookCover,
  emptyState,
  handleBookCardInteraction,
  readerBookCard,
} from '../components.js';
import { CHART_COLORS } from '../charts.js';
import {
  escapeHtml,
  fmtDateCN,
  fmtNumber,
  fmtYuan,
  greetingForNow,
  loanStatusMeta,
  timeAgo,
  todayCN,
} from '../utils.js';

function skeletonHtml() {
  return `
    <div class="skeleton" style="height:310px;border-radius:28px;margin-bottom:22px"></div>
    <div class="reader-stat-grid">${'<div class="skeleton" style="height:96px;border-radius:20px"></div>'.repeat(4)}</div>
    <div class="reader-home-grid">
      <div class="skeleton" style="height:360px;border-radius:20px"></div>
      <div class="skeleton" style="height:360px;border-radius:20px"></div>
    </div>`;
}

function currentLoansHtml(loans) {
  if (!loans.length) {
    return emptyState({
      iconName: 'bookOpen',
      title: '现在还没有在借图书',
      text: '去馆藏里挑一本喜欢的书吧，借阅后会在这里看到应还日期。',
      action: '<a class="btn btn-primary" href="#/reader/catalog">去发现好书</a>',
    });
  }
  return `<div class="home-loan-list">${loans
    .slice(0, 3)
    .map((loan) => {
      const meta = loanStatusMeta(loan.status);
      return `
        <a class="home-loan-row" href="#/reader/loans">
          <span class="home-loan-cover">${bookCover(loan.book, 'sm')}</span>
          <span class="home-loan-text">
            <strong>${escapeHtml(loan.book.title)}</strong>
            <span>${escapeHtml(loan.book.author)}</span>
            <em>借于 ${fmtDateCN(loan.borrowedAt)}</em>
          </span>
          <span class="home-loan-meta">
            <span class="badge ${meta.className}">${meta.label}</span>
            <span>应还 ${fmtDateCN(loan.dueDate, { year: true })}</span>
          </span>
        </a>`;
    })
    .join('')}</div>`;
}

function pageHtml(data, ctx) {
  const s = data.stats;
  const now = new Date();
  const left = Math.ceil((new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now) / 3600000);
  const activeReservations = s.reservationsWaiting + s.reservationsReady;
  const loanDays = data.rules?.loanDays || ctx.settings.loanDays;
  const heroBooks = data.recommendedBooks.length
    ? data.recommendedBooks.slice(0, 3)
    : [
        { title: '活着', author: '余华', category: '文学', coverStyle: 0 },
        { title: '人类简史', author: '尤瓦尔·赫拉利', category: '历史', coverStyle: 2 },
        { title: '三体', author: '刘慈欣', category: '文学', coverStyle: 3 },
      ];
  const alerts = [];
  if (s.unpaidFinesCents > 0) {
    alerts.push(`
      <div class="alert-banner danger reader-alert">
        ${icon('wallet', 18)}
        <div class="alert-content"><strong>有 ${fmtYuan(s.unpaidFinesCents)} 逾期费待缴</strong>，结清后才能继续借阅与续借。请到图书馆服务台处理。</div>
        <div class="alert-actions"><a class="btn btn-sm btn-secondary" href="#/reader/loans">查看借阅</a></div>
      </div>`);
  }
  if (s.reservationsReady > 0) {
    alerts.push(`
      <div class="alert-banner warning reader-alert">
        ${icon('bookmark', 18)}
        <div class="alert-content"><strong>有 ${s.reservationsReady} 本预约图书已到馆</strong>，请尽快在保留期内完成借阅，逾期将自动释放给下一位读者。</div>
        <div class="alert-actions"><a class="btn btn-sm btn-amber" href="#/reader/reservations">去借阅</a></div>
      </div>`);
  }
  return `
    <section class="reader-hero">
      <span class="reader-hero-orbit orbit-a"></span>
      <span class="reader-hero-orbit orbit-b"></span>
      <div class="reader-hero-copy">
        <p class="eyebrow">发现首页 · ${todayCN()}</p>
        <h1>${greetingForNow()}，${escapeHtml(ctx.user.name)}</h1>
        <p class="reader-hero-text">今天想读点什么？从一本好书开始，让思绪慢下来。</p>
        <form class="hero-search" id="home-search" role="search">
          ${icon('search', 20)}
          <input id="home-search-input" type="search" placeholder="搜索书名、作者或 ISBN…" aria-label="搜索馆藏图书" autocomplete="off" />
          <button type="submit" class="btn btn-amber">搜索馆藏</button>
        </form>
        <div class="hero-tags">
          <span>热门分类</span>
          ${data.categories.slice(0, 4).map((item) => `<button type="button" data-home-category="${escapeHtml(item.category)}">${escapeHtml(item.category)}</button>`).join('')}
        </div>
      </div>
      <div class="reader-hero-art" aria-hidden="true">
        <div class="reader-hero-shelf">
          ${heroBooks.map((book, index) => `<div class="reader-hero-book book-${index + 1}">${bookCover(book, 'lg')}</div>`).join('')}
        </div>
        <div class="reader-hero-caption">
          <span>${icon('bookOpen', 15)}</span>
          <div><strong>可借上限 ${fmtNumber(s.maxBorrow)} 册</strong><span>每册借期 ${loanDays} 天</span></div>
        </div>
      </div>
    </section>

    ${alerts.length ? `<div class="reader-alert-stack">${alerts.join('')}</div>` : ''}

    <section class="reader-stat-grid" aria-label="我的阅读概况">
      <a class="reader-mini-stat" href="#/reader/loans">
        <span class="icon-tile">${icon('swap', 20)}</span>
        <span><em>当前在借</em><strong>${fmtNumber(s.activeLoans)}<small> / ${fmtNumber(s.maxBorrow)} 册</small></strong></span>
        <i>${icon('chevronRight', 16)}</i>
      </a>
      <a class="reader-mini-stat" href="#/reader/loans">
        <span class="icon-tile amber">${icon('clock', 20)}</span>
        <span><em>三天内到期</em><strong>${fmtNumber(s.dueSoonLoans)}<small> 册</small></strong></span>
        <i>${icon('chevronRight', 16)}</i>
      </a>
      <a class="reader-mini-stat" href="#/reader/favorites">
        <span class="icon-tile red">${icon('heart', 20)}</span>
        <span><em>我的书架</em><strong>${fmtNumber(s.favoritesCount)}<small> 本收藏</small></strong></span>
        <i>${icon('chevronRight', 16)}</i>
      </a>
      <a class="reader-mini-stat" href="#/reader/reservations">
        <span class="icon-tile violet">${icon('bookmark', 20)}</span>
        <span><em>预约进行中</em><strong>${fmtNumber(activeReservations)}<small> 本</small></strong></span>
        <i>${icon('chevronRight', 16)}</i>
      </a>
    </section>

    <div class="reader-home-grid">
      <section class="card card-pad home-panel">
        <div class="section-head compact">
          <div>
            <h2 class="section-title">${icon('bookOpen', 19, 'title-icon')} 我的借阅</h2>
            <p class="section-sub">${s.overdueLoans > 0 ? `有 ${s.overdueLoans} 本已逾期，请尽快归还` : s.dueSoonLoans > 0 ? `有 ${s.dueSoonLoans} 本将在三天内到期` : '当前在借图书状态良好'}</p>
          </div>
          <a class="link" href="#/reader/loans">全部借阅 <span aria-hidden="true">→</span></a>
        </div>
        ${currentLoansHtml(data.currentLoans)}
      </section>
      <section class="card card-pad home-panel">
        <div class="section-head compact">
          <div>
            <h2 class="section-title">${icon('megaphone', 19, 'title-icon')} 最新公告</h2>
            <p class="section-sub">图书馆的新鲜事与温馨提醒</p>
          </div>
          <a class="link" href="#/reader/announcements">全部公告 <span aria-hidden="true">→</span></a>
        </div>
        ${
          data.announcements.length
            ? `<div class="home-news-list">${data.announcements
                .map(
                  (item) => `
                    <a class="home-news-item" href="#/reader/announcements">
                      <span class="home-news-dot ${item.pinned ? 'is-pinned' : ''}">${icon(item.pinned ? 'pin' : 'megaphone', 15)}</span>
                      <span class="home-news-text">
                        <strong>${escapeHtml(item.title)}${item.pinned ? '<em>置顶</em>' : ''}</strong>
                        <span>${escapeHtml(item.content)}</span>
                        <small>${timeAgo(item.createdAt)}</small>
                      </span>
                    </a>`,
                )
                .join('')}</div>`
            : emptyState({ iconName: 'megaphone', title: '暂时没有公告', text: '有新动态时会发布在这里。' })
        }
      </section>
    </div>

    <section class="home-section">
      <div class="section-head">
        <div>
          <h2 class="section-title">${icon('star', 19, 'title-icon')} 为你推荐</h2>
          <p class="section-sub">根据馆藏借阅热度精选，或许下一本就在这里</p>
        </div>
        <a class="link" href="#/reader/catalog">浏览全部馆藏 <span aria-hidden="true">→</span></a>
      </div>
      ${
        data.recommendedBooks.length
          ? `<div class="book-grid cols-6">${data.recommendedBooks.map(readerBookCard).join('')}</div>`
          : `<div class="card">${emptyState({ iconName: 'book', title: '馆藏正在整理中', text: '稍后再来看看吧。' })}</div>`
      }
    </section>

    <section class="home-section">
      <div class="section-head">
        <div>
          <h2 class="section-title">${icon('library', 19, 'title-icon')} 按分类探索</h2>
          <p class="section-sub">从感兴趣的主题出发，遇见更多好书</p>
        </div>
      </div>
      <div class="home-category-grid">
        ${data.categories
          .slice(0, 8)
          .map(
            (item, index) => `
              <button type="button" class="home-category-tile" data-home-category="${escapeHtml(item.category)}" style="--cat-color:${CHART_COLORS[index % CHART_COLORS.length]}">
                <span class="home-category-icon">${icon('bookOpen', 19)}</span>
                <span class="home-category-text"><strong>${escapeHtml(item.category)}</strong><em>${item.titles} 种 · ${fmtNumber(item.copies)} 册</em></span>
                <span class="home-category-arrow">${icon('arrowUpRight', 15)}</span>
              </button>`,
          )
          .join('')}
      </div>
    </section>`;
}

export async function mount(root, ctx) {
  root.innerHTML = `<div class="page reader-home-page"><div id="reader-home-content">${skeletonHtml()}</div></div>`;
  const content = root.querySelector('#reader-home-content');
  let loading = false;

  async function load() {
    if (loading) return;
    loading = true;
    try {
      const data = await api('/api/reader/overview');
      if (!ctx.isActive()) return;
      content.innerHTML = pageHtml(data, ctx);
    } catch (error) {
      if (!ctx.isActive()) return;
      content.innerHTML = `<div class="card">${emptyState({
        iconName: 'alertTriangle',
        title: '首页暂时没有加载出来',
        text: error.message || '请稍后重试',
        action: `<button type="button" class="btn btn-secondary" data-action="retry">${icon('refresh', 16)} 重新加载</button>`,
      })}</div>`;
    } finally {
      loading = false;
    }
  }

  root.addEventListener('click', async (event) => {
    const cardHandled = event.target.closest('.book-card');
    if (cardHandled) {
      await handleBookCardInteraction(event, ctx, { onChanged: load });
      return;
    }
    const category = event.target.closest('[data-home-category]');
    if (category) {
      ctx.navigate(`/reader/catalog?category=${encodeURIComponent(category.dataset.homeCategory)}`);
      return;
    }
    if (event.target.closest('[data-action="retry"]')) load();
  });
  root.addEventListener('submit', (event) => {
    const form = event.target.closest('#home-search');
    if (!form) return;
    event.preventDefault();
    const q = form.querySelector('#home-search-input').value.trim();
    ctx.navigate(q ? `/reader/catalog?q=${encodeURIComponent(q)}` : '/reader/catalog');
  });

  await load();
}
