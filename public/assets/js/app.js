import { api } from './api.js';
import { icon } from './icons.js';
import {
  avatar,
  closeAllModals,
  confirmDialog,
  errorBlock,
  toast,
} from './components.js';
import {
  escapeHtml,
  roleLabel,
  timeAgo,
} from './utils.js';
import { mountAuth } from './pages/auth.js';

const state = {
  user: null,
  settings: null,
  notifications: { items: [], unreadCount: 0 },
  routeSeq: 0,
  currentPath: '',
  shellReady: false,
};

let shellParts = null;
let appRoot = document.getElementById('app');

const STAFF_NAV = [
  {
    label: '总览',
    items: [{ path: '/dashboard', label: '工作台', icon: 'dashboard' }],
  },
  {
    label: '馆藏与流通',
    items: [
      { path: '/books', label: '图书管理', icon: 'book' },
      { path: '/circulation', label: '借阅流通', icon: 'swap' },
      { path: '/reservations', label: '预约管理', icon: 'bookmark' },
    ],
  },
  {
    label: '服务与数据',
    items: [
      { path: '/announcements', label: '公告管理', icon: 'megaphone' },
      { path: '/reports', label: '数据报表', icon: 'chart' },
    ],
  },
  {
    label: '系统管理',
    adminOnly: true,
    items: [
      { path: '/readers', label: '读者管理', icon: 'users' },
      { path: '/logs', label: '操作日志', icon: 'activity' },
      { path: '/settings', label: '系统设置', icon: 'settings' },
    ],
  },
];

const READER_NAV = [
  {
    label: '阅读服务',
    items: [
      { path: '/reader/home', label: '发现首页', icon: 'home' },
      { path: '/reader/catalog', label: '图书检索', icon: 'search' },
      { path: '/reader/loans', label: '我的借阅', icon: 'swap' },
      { path: '/reader/favorites', label: '我的书架', icon: 'heart' },
      { path: '/reader/reservations', label: '我的预约', icon: 'bookmark' },
    ],
  },
  {
    label: '更多',
    items: [
      { path: '/reader/announcements', label: '通知公告', icon: 'megaphone' },
      { path: '/reader/profile', label: '个人中心', icon: 'user' },
    ],
  },
];

const routeTable = {};

async function loadPages() {
  const [
    dashboard,
    books,
    circulation,
    reservations,
    readers,
    announcements,
    reports,
    logs,
    settings,
    readerHome,
    catalog,
    myLoans,
    myReservations,
    profile,
  ] = await Promise.all([
    import('./pages/dashboard.js'),
    import('./pages/books.js'),
    import('./pages/circulation.js'),
    import('./pages/reservations.js'),
    import('./pages/readers.js'),
    import('./pages/announcements.js'),
    import('./pages/reports.js'),
    import('./pages/logs.js'),
    import('./pages/settings.js'),
    import('./pages/reader-home.js'),
    import('./pages/catalog.js'),
    import('./pages/my-loans.js'),
    import('./pages/my-reservations.js'),
    import('./pages/profile.js'),
  ]);
  Object.assign(routeTable, {
    '/dashboard': { title: '工作台', roles: ['admin', 'librarian'], mount: dashboard.mount },
    '/books': { title: '图书管理', roles: ['admin', 'librarian'], mount: books.mount },
    '/circulation': { title: '借阅流通', roles: ['admin', 'librarian'], mount: circulation.mount },
    '/reservations': { title: '预约管理', roles: ['admin', 'librarian'], mount: reservations.mount },
    '/announcements': { title: '公告管理', roles: ['admin', 'librarian'], mount: announcements.mountStaff },
    '/reports': { title: '数据报表', roles: ['admin', 'librarian'], mount: reports.mount },
    '/readers': { title: '读者管理', roles: ['admin'], mount: readers.mount },
    '/logs': { title: '操作日志', roles: ['admin'], mount: logs.mount },
    '/settings': { title: '系统设置', roles: ['admin'], mount: settings.mount },
    '/reader/home': { title: '发现首页', roles: ['reader'], mount: readerHome.mount },
    '/reader/catalog': { title: '图书检索', roles: ['reader'], mount: catalog.mountCatalog },
    '/reader/loans': { title: '我的借阅', roles: ['reader'], mount: myLoans.mount },
    '/reader/favorites': { title: '我的书架', roles: ['reader'], mount: catalog.mountFavorites },
    '/reader/reservations': { title: '我的预约', roles: ['reader'], mount: myReservations.mount },
    '/reader/announcements': { title: '通知公告', roles: ['reader'], mount: announcements.mountReader },
    '/reader/profile': { title: '个人中心', roles: ['reader'], mount: profile.mountReaderProfile },
  });
  routeTable.__profileModal = profile.openProfileModal;
}

function defaultRoute(user) {
  return user?.role === 'reader' ? '/reader/home' : '/dashboard';
}

function libraryName() {
  return state.settings?.libraryName || '墨卷图书馆';
}

function navigate(path) {
  const normalized = `#${String(path).replace(/^#/, '')}`;
  if (window.location.hash === normalized) return;
  window.location.hash = normalized;
}

function closeMobileNav() {
  document.body.classList.remove('nav-open');
  shellParts?.sidebar?.classList.remove('is-open');
  shellParts?.overlay?.classList.remove('is-visible');
}

function openMobileNav() {
  document.body.classList.add('nav-open');
  shellParts?.sidebar?.classList.add('is-open');
  shellParts?.overlay?.classList.add('is-visible');
}

function closePopovers() {
  if (!shellParts) return;
  shellParts.notifPanel.classList.add('hidden');
  shellParts.userMenu.classList.add('hidden');
  shellParts.bellBtn.setAttribute('aria-expanded', 'false');
  shellParts.userChip.setAttribute('aria-expanded', 'false');
}

function syncUserUI() {
  if (!shellParts || !state.user) return;
  const user = state.user;
  shellParts.userChipAvatar.innerHTML = avatar(user.name);
  shellParts.userChipName.textContent = user.name;
  shellParts.userChipRole.textContent = roleLabel(user.role);
  shellParts.userMenu.innerHTML = `
    <div class="user-menu-head">
      ${avatar(user.name)}
      <div><strong>${escapeHtml(user.name)}</strong><span>${escapeHtml(user.email || '')}</span></div>
    </div>
    <button type="button" class="menu-item" role="menuitem" data-menu-action="profile">${icon('user', 17)} 个人资料${user.role === 'reader' ? '' : '与密码'}</button>
    ${user.role === 'reader' ? `<a class="menu-item" role="menuitem" href="#/reader/loans">${icon('swap', 17)} 我的借阅</a>` : `<a class="menu-item" role="menuitem" href="#/dashboard">${icon('dashboard', 17)} 工作台</a>`}
    <div class="menu-sep"></div>
    <button type="button" class="menu-item danger" role="menuitem" data-menu-action="logout">${icon('logout', 17)} 退出登录</button>`;
  shellParts.userMenu.classList.add('hidden');
  shellParts.userChip.setAttribute('aria-expanded', 'false');
}

function applyBrand() {
  if (!shellParts) return;
  shellParts.crumbRoot.textContent = libraryName();
  const def = routeTable[state.currentPath];
  document.title = def ? `${def.title} · ${libraryName()}` : libraryName();
}

function renderNotifPanel() {
  if (!shellParts) return;
  const { items, unreadCount } = state.notifications;
  const typeIcons = { reservation: 'bookmark', fine: 'wallet', reader: 'user', welcome: 'bookOpen' };
  const body = items.length
    ? `<div class="notif-list">${items
        .map(
          (item) => `
            <button type="button" class="notif-item ${item.isRead ? '' : 'is-unread'}" data-notif-id="${item.id}" data-notif-link="${escapeHtml(item.link || '')}">
              <span class="notif-icon ${escapeHtml(item.type)}">${icon(typeIcons[item.type] || 'bell', 17)}</span>
              <span class="notif-content">
                <span class="notif-title-row"><strong>${escapeHtml(item.title)}</strong>${item.isRead ? '' : '<span class="notif-unread-dot"></span>'}</span>
                <p>${escapeHtml(item.message)}</p>
                <span class="notif-time">${timeAgo(item.createdAt)}</span>
              </span>
            </button>`,
        )
        .join('')}</div>`
    : `<div class="notif-empty">${icon('bell', 28)}<div>暂时没有新消息</div></div>`;
  shellParts.notifPanel.innerHTML = `
    <div class="notif-head">
      <h3>消息通知</h3>
      ${unreadCount > 0 ? `<button type="button" class="text-link" id="notif-read-all">全部已读</button>` : '<span class="small muted">已全部读完</span>'}
    </div>
    ${body}`;
  const badge = shellParts.notifBadge;
  badge.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
  badge.classList.toggle('is-zero', unreadCount === 0);
}

async function refreshNotifications() {
  if (!state.user) return;
  try {
    const data = await api('/api/notifications', { silent401: true });
    state.notifications = { items: data.items || [], unreadCount: data.unreadCount || 0 };
    renderNotifPanel();
  } catch {
    // A transient notification fetch failure should never interrupt the page.
  }
}

function renderNav() {
  const nav = state.user.role === 'reader' ? READER_NAV : STAFF_NAV;
  return nav
    .filter((section) => !section.adminOnly || state.user.role === 'admin')
    .map(
      (section) => `
        <div class="nav-section">
          <div class="nav-label">${escapeHtml(section.label)}</div>
          ${section.items
            .map(
              (item) =>
                `<a class="nav-link" href="#${item.path}" data-nav-path="${item.path}">${icon(item.icon, 19)}<span>${escapeHtml(item.label)}</span></a>`,
            )
            .join('')}
        </div>`,
    )
    .join('');
}

function buildShell() {
  closeAllModals();
  const user = state.user;
  const settings = state.settings || {};
  const host = document.createElement('div');
  host.className = 'app-shell';
  host.innerHTML = `
    <aside class="sidebar" id="sidebar" aria-label="主导航">
      <div class="sidebar-head">
        <div class="brand brand--light">
          <span class="brand-mark">
            <svg viewBox="0 0 64 64" width="42" height="42" aria-hidden="true">
              <rect width="64" height="64" rx="18" fill="#D9A45D"/>
              <path d="M15 19c6-2 11-1 17 4v24c-6-5-11-6-17-4V19Z" fill="#153D2F"/>
              <path d="M49 19c-6-2-11-1-17 4v24c6-5 11-6 17-4V19Z" fill="#1E4E3C"/>
              <path d="M32 23v24" stroke="#F6E7CF" stroke-width="2" stroke-linecap="round"/>
              <path d="M39 12c4.5 0 8 3.5 8 8-4.5 0-8-3.5-8-8Z" fill="#FFF6E8"/>
            </svg>
          </span>
          <span class="brand-text">
            <span class="brand-name">墨卷</span>
            <span class="brand-sub">MOJUAN LIBRARY</span>
          </span>
        </div>
      </div>
      <div class="sidebar-divider"></div>
      <nav class="sidebar-nav" aria-label="功能导航">${renderNav()}</nav>
      <div class="sidebar-quote">
        <span class="quote-mark">“</span>
        <p>阅读，是一场安静的远行。</p>
        <span>—— 墨卷图书馆</span>
      </div>
      <div class="sidebar-foot">
        <span>${escapeHtml(settings.subtitle || '校园阅读与知识共享中心')}</span>
        <span>v${escapeHtml(settings.version || '1.0.0')}</span>
      </div>
    </aside>
    <div class="sidebar-overlay" id="sidebar-overlay" aria-hidden="true"></div>
    <div class="app-main">
      <header class="topbar">
        <div class="topbar-left">
          <button type="button" class="mobile-menu-btn" id="mobile-menu-btn" aria-label="打开导航菜单">${icon('menu', 20)}</button>
          <div class="crumb" aria-label="面包屑">
            <span class="crumb-root" id="crumb-root">${escapeHtml(libraryName())}</span>
            <span class="crumb-sep">/</span>
            <span class="crumb-current" id="crumb-current">工作台</span>
          </div>
        </div>
        <div class="topbar-actions">
          <form class="global-search" id="global-search" role="search">
            ${icon('search', 17)}
            <input id="global-search-input" type="search" placeholder="搜索馆藏、作者或 ISBN" aria-label="馆藏快捷搜索" autocomplete="off" />
          </form>
          <div class="popover-anchor">
            <button type="button" class="topbar-icon-btn" id="bell-btn" aria-label="消息通知" aria-haspopup="true" aria-expanded="false">
              ${icon('bell', 20)}
              <span class="notif-badge is-zero" id="notif-badge">0</span>
            </button>
            <div class="notif-panel hidden" id="notif-panel" role="dialog" aria-label="消息通知"></div>
          </div>
          <div class="popover-anchor">
            <button type="button" class="user-chip" id="user-chip" aria-haspopup="menu" aria-expanded="false">
              <span id="user-chip-avatar">${avatar(user.name)}</span>
              <span class="user-chip-text">
                <span class="user-chip-name" id="user-chip-name">${escapeHtml(user.name)}</span>
                <span class="user-chip-role" id="user-chip-role">${roleLabel(user.role)}</span>
              </span>
              ${icon('chevronDown', 15)}
            </button>
            <div class="user-menu hidden" id="user-menu" role="menu"></div>
          </div>
        </div>
      </header>
      <main class="page-area">
        <div id="page-view"></div>
      </main>
    </div>`;
  appRoot.replaceChildren(host);
  shellParts = {
    host,
    sidebar: host.querySelector('#sidebar'),
    overlay: host.querySelector('#sidebar-overlay'),
    pageView: host.querySelector('#page-view'),
    crumbRoot: host.querySelector('#crumb-root'),
    crumbCurrent: host.querySelector('#crumb-current'),
    notifPanel: host.querySelector('#notif-panel'),
    notifBadge: host.querySelector('#notif-badge'),
    bellBtn: host.querySelector('#bell-btn'),
    userChip: host.querySelector('#user-chip'),
    userChipAvatar: host.querySelector('#user-chip-avatar'),
    userChipName: host.querySelector('#user-chip-name'),
    userChipRole: host.querySelector('#user-chip-role'),
    userMenu: host.querySelector('#user-menu'),
    globalSearch: host.querySelector('#global-search'),
    globalSearchInput: host.querySelector('#global-search-input'),
  };
  state.shellReady = true;
  syncUserUI();
  bindShellEvents();
}

function bindShellEvents() {
  const host = shellParts.host;
  host.querySelector('#mobile-menu-btn').addEventListener('click', openMobileNav);
  shellParts.overlay.addEventListener('click', closeMobileNav);

  shellParts.bellBtn.addEventListener('click', () => {
    const willOpen = shellParts.notifPanel.classList.contains('hidden');
    closePopovers();
    if (willOpen) {
      shellParts.notifPanel.classList.remove('hidden');
      shellParts.bellBtn.setAttribute('aria-expanded', 'true');
      renderNotifPanel();
      refreshNotifications();
    }
  });

  shellParts.userChip.addEventListener('click', () => {
    const willOpen = shellParts.userMenu.classList.contains('hidden');
    closePopovers();
    if (willOpen) {
      shellParts.userMenu.classList.remove('hidden');
      shellParts.userChip.setAttribute('aria-expanded', 'true');
    }
  });

  shellParts.globalSearch.addEventListener('submit', (event) => {
    event.preventDefault();
    const q = shellParts.globalSearchInput.value.trim();
    if (!q) return;
    closePopovers();
    if (state.user.role === 'reader') navigate(`/reader/catalog?q=${encodeURIComponent(q)}`);
    else navigate(`/books?q=${encodeURIComponent(q)}`);
  });

  host.addEventListener('click', async (event) => {
    if (event.target.closest('.sidebar-nav .nav-link')) closeMobileNav();
    if (!event.target.closest('.popover-anchor')) closePopovers();

    const menuAction = event.target.closest('[data-menu-action]');
    if (menuAction) {
      const action = menuAction.dataset.menuAction;
      closePopovers();
      if (action === 'profile') {
        if (state.user.role === 'reader') navigate('/reader/profile');
        else routeTable.__profileModal?.(ctx);
      } else if (action === 'logout') {
        await logout();
      }
      return;
    }

    const readAll = event.target.closest('#notif-read-all');
    if (readAll) {
      try {
        await api('/api/notifications/read-all', { method: 'POST', body: {} });
        await refreshNotifications();
      } catch (error) {
        toast(error.message || '操作失败', 'error');
      }
      return;
    }

    const notif = event.target.closest('.notif-item');
    if (notif) {
      const id = Number(notif.dataset.notifId);
      const link = notif.dataset.notifLink || '';
      try {
        await api(`/api/notifications/${id}/read`, { method: 'POST', body: {} });
        state.notifications.items = state.notifications.items.map((item) =>
          item.id === id ? { ...item, isRead: true } : item,
        );
        state.notifications.unreadCount = Math.max(0, state.notifications.unreadCount - 1);
        renderNotifPanel();
      } catch (error) {
        // Even if marking as read fails, do not block navigation.
      }
      closePopovers();
      if (link) navigate(link);
      return;
    }
  });
}

function updateActiveNav(path) {
  if (!shellParts) return;
  shellParts.host.querySelectorAll('.nav-link').forEach((link) => {
    const active = link.dataset.navPath === path;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
}

function replaceHash(path) {
  window.history.replaceState(null, '', `#${path}`);
}

function redirectToDefault() {
  replaceHash(defaultRoute(state.user));
  route();
}

async function logout() {
  try {
    await api('/api/auth/logout', { method: 'POST', body: {}, silent401: true });
  } catch {
    // Local state must still be cleared if the session already expired.
  }
  state.user = null;
  state.notifications = { items: [], unreadCount: 0 };
  state.routeSeq += 1;
  await loadPublicSettings();
  showAuth();
  toast('已安全退出登录', 'info');
}

async function loadPublicSettings() {
  try {
    const settings = await api('/api/public/settings', { silent401: true });
    state.settings = settings;
    return settings;
  } catch {
    return state.settings;
  }
}

function showAuth() {
  closeAllModals();
  closeMobileNav();
  state.shellReady = false;
  shellParts = null;
  replaceHash('/login');
  const host = document.createElement('div');
  host.className = 'auth-host';
  appRoot.replaceChildren(host);
  mountAuth(host, ctx, { initialMode: 'login' });
}

async function enterApp(user, options = {}) {
  closeAllModals();
  state.user = user;
  await loadPublicSettings();
  buildShell();
  replaceHash(defaultRoute(user));
  await route();
  await refreshNotifications();
  if (options.registered) {
    toast(`欢迎你，${user.name}！读者证号 ${user.cardNumber || '已生成'}`, 'success', '注册成功');
  } else {
    toast(`欢迎回来，${user.name}`, 'success', '登录成功');
  }
}

async function route() {
  if (!state.user || !shellParts) return;
  const raw = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : '';
  const queryIndex = raw.indexOf('?');
  const path = queryIndex >= 0 ? raw.slice(0, queryIndex) : raw || '/';
  const queryString = queryIndex >= 0 ? raw.slice(queryIndex + 1) : '';
  if (path === '/' || path === '/login' || !path) {
    redirectToDefault();
    return;
  }
  const definition = routeTable[path];
  if (!definition || !definition.roles.includes(state.user.role)) {
    redirectToDefault();
    return;
  }
  closeAllModals();
  closePopovers();
  closeMobileNav();
  const seq = ++state.routeSeq;
  state.currentPath = path;
  state.routeSeq = seq;
  const previous = shellParts.pageView;
  const fresh = document.createElement('div');
  fresh.id = 'page-view';
  previous.replaceWith(fresh);
  shellParts.pageView = fresh;
  shellParts.crumbCurrent.textContent = definition.title;
  document.title = `${definition.title} · ${libraryName()}`;
  updateActiveNav(path);
  window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  const params = {};
  new URLSearchParams(queryString).forEach((value, key) => {
    params[key] = value;
  });
  const routeCtx = Object.create(ctx);
  routeCtx.isActive = () => state.routeSeq === seq && fresh.isConnected;
  routeCtx.params = params;
  try {
    await definition.mount(fresh, routeCtx, params);
  } catch (error) {
    console.error(error);
    if (!routeCtx.isActive()) return;
    fresh.innerHTML = `<div class="page"><div class="card">${errorBlock(error.message || '页面加载失败')}</div></div>`;
    fresh.querySelector('[data-action="retry"]')?.addEventListener('click', () => route());
  }
  if (routeCtx.isActive()) refreshNotifications();
}

async function refreshMe() {
  const data = await api('/api/auth/me');
  state.user = data.user;
  syncUserUI();
  return data.user;
}

function updateSettings(nextSettings) {
  state.settings = { ...(state.settings || {}), ...nextSettings };
  applyBrand();
  if (shellParts) {
    const subtitleNode = shellParts.host.querySelector('.sidebar-foot span:first-child');
    if (subtitleNode) subtitleNode.textContent = state.settings.subtitle || '校园阅读与知识共享中心';
  }
}

const ctx = {
  get user() {
    return state.user;
  },
  get settings() {
    return state.settings || {};
  },
  get notifications() {
    return state.notifications;
  },
  navigate,
  reload: () => route(),
  toast,
  confirm: confirmDialog,
  refreshNotifications,
  refreshMe,
  updateSettings,
  onAuthenticated: (user, options) => enterApp(user, options),
  setQuery(params = {}) {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null || value === '') continue;
      search.set(key, String(value));
    }
    const suffix = search.toString();
    window.history.replaceState(
      null,
      '',
      `#${state.currentPath}${suffix ? `?${suffix}` : ''}`,
    );
  },
  isActive: () => true,
};

function renderFatal(message) {
  appRoot.innerHTML = `
    <div class="boot-screen">
      <div class="boot-title">暂时无法连接服务</div>
      <p style="max-width:360px;text-align:center;color:#7c8980;margin:8px 0 20px;line-height:1.7">${escapeHtml(message || '请检查服务是否已启动，然后重试。')}</p>
      <button type="button" class="btn btn-primary" id="fatal-retry">${icon('refresh', 16)} 重新连接</button>
    </div>`;
  appRoot.querySelector('#fatal-retry')?.addEventListener('click', () => {
    boot();
  });
}

async function boot() {
  state.user = null;
  state.shellReady = false;
  shellParts = null;
  closeAllModals();
  try {
    state.settings = await api('/api/public/settings', { silent401: true });
  } catch (error) {
    renderFatal(error.message);
    return;
  }
  try {
    const data = await api('/api/auth/me', { silent401: true });
    state.user = data.user;
  } catch {
    state.user = null;
  }
  await loadPages();
  if (!state.user) {
    showAuth();
    return;
  }
  buildShell();
  const raw = window.location.hash.replace(/^#/, '');
  const path = raw.split('?')[0];
  if (!path || path === '/login' || !routeTable[path] || !routeTable[path].roles.includes(state.user.role)) {
    replaceHash(defaultRoute(state.user));
  }
  await route();
  await refreshNotifications();
}

window.addEventListener('hashchange', () => {
  if (state.user) route();
});

window.addEventListener('mj:unauthorized', () => {
  if (!state.user) return;
  state.user = null;
  state.notifications = { items: [], unreadCount: 0 };
  state.routeSeq += 1;
  showAuth();
  toast('登录状态已失效，请重新登录', 'warning');
});

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    closePopovers();
    closeMobileNav();
  }
});

boot();

export { state, ctx };
