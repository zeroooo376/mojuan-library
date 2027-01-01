import { api } from '../api.js';
import { icon, logoMark } from '../icons.js';
import { bookCover, toast } from '../components.js';
import { escapeHtml, fmtNumber, storageGet, storageRemove, storageSet } from '../utils.js';

function brand(light = true) {
  return `
    <div class="brand ${light ? 'brand--light' : 'brand--dark'}">
      <span class="brand-mark">${logoMark(42)}</span>
      <span class="brand-text">
        <span class="brand-name">墨卷</span>
        <span class="brand-sub">MOJUAN LIBRARY</span>
      </span>
    </div>`;
}

function loginFormHtml({ demoMode, allowRegistration }) {
  const remembered = storageGet('mj_remember_username') || '';
  return `
    <div class="auth-heading">
      <p class="eyebrow no-rule">欢迎回来</p>
      <h2>登录你的阅读账户</h2>
      <p>使用账号或邮箱进入图书馆，继续你的阅读旅程。</p>
    </div>
    <form id="login-form" class="auth-form" novalidate>
      <div class="field">
        <label class="field-label" for="login-username">账号 / 邮箱</label>
        <div class="input-wrap">
          ${icon('user', 18)}
          <input class="input" id="login-username" name="username" type="text" autocomplete="username" placeholder="请输入用户名或邮箱" value="${escapeHtml(remembered)}" required />
        </div>
      </div>
      <div class="field">
        <label class="field-label" for="login-password">密码</label>
        <div class="input-wrap">
          ${icon('lock', 18)}
          <input class="input has-right" id="login-password" name="password" type="password" autocomplete="current-password" placeholder="请输入登录密码" required />
          <button type="button" class="password-toggle" data-toggle-password="login-password" aria-label="显示密码">${icon('eye', 18)}</button>
        </div>
      </div>
      <div class="auth-options">
        <label class="checkbox"><input type="checkbox" id="remember-account" ${remembered ? 'checked' : ''} /> 记住账号</label>
        <span class="auth-quiet">忘记密码？请联系图书馆员重置</span>
      </div>
      <div class="form-alert auth-error hidden" role="alert">
        ${icon('alertCircle', 16)}<span class="auth-error-text"></span>
      </div>
      <button type="submit" class="btn btn-primary btn-block auth-submit">
        <span>进入图书馆</span>${icon('arrowRight', 18)}
      </button>
    </form>
    ${
      demoMode
        ? `<div class="demo-box">
            <div class="demo-head"><span>演示账号 · 点击自动填入</span><span>仅供体验</span></div>
            <div class="demo-grid">
              <button type="button" class="demo-account" data-demo-username="admin" data-demo-password="Admin@123">
                <span class="demo-role">${icon('shield', 12)} 管理员</span><code>admin</code>
              </button>
              <button type="button" class="demo-account" data-demo-username="librarian" data-demo-password="Lib@12345">
                <span class="demo-role">${icon('bookOpen', 12)} 馆员</span><code>librarian</code>
              </button>
              <button type="button" class="demo-account" data-demo-username="reader01" data-demo-password="Reader@123">
                <span class="demo-role">${icon('user', 12)} 读者</span><code>reader01</code>
              </button>
            </div>
          </div>`
        : ''
    }
    ${
      !allowRegistration
        ? `<div class="auth-register-note" style="margin-top:18px">${icon('info', 15)} 读者自助注册暂未开放，如需开户请联系馆员。</div>`
        : ''
    }`;
}

function registerFormHtml() {
  return `
    <div class="auth-heading">
      <p class="eyebrow no-rule">新读者</p>
      <h2>创建你的读者账户</h2>
      <p>注册后即可在线检索馆藏、借阅图书、预约排队并管理自己的书架。</p>
    </div>
    <form id="register-form" class="auth-form" novalidate>
      <div class="form-grid">
        <div class="field">
          <label class="field-label" for="register-name">姓名 <span class="req">*</span></label>
          <input class="input" id="register-name" name="name" type="text" autocomplete="name" placeholder="真实姓名" maxlength="30" required />
        </div>
        <div class="field">
          <label class="field-label" for="register-username">用户名 <span class="req">*</span></label>
          <input class="input" id="register-username" name="username" type="text" autocomplete="username" placeholder="3–20 位字母数字" maxlength="20" required />
        </div>
        <div class="field span-2">
          <label class="field-label" for="register-email">邮箱 <span class="req">*</span></label>
          <div class="input-wrap">
            ${icon('mail', 18)}
            <input class="input" id="register-email" name="email" type="email" autocomplete="email" placeholder="name@example.com" required />
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="register-password">设置密码 <span class="req">*</span></label>
          <div class="input-wrap">
            ${icon('lock', 18)}
            <input class="input has-right" id="register-password" name="password" type="password" autocomplete="new-password" placeholder="至少 8 位" required />
            <button type="button" class="password-toggle" data-toggle-password="register-password" aria-label="显示密码">${icon('eye', 18)}</button>
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="register-confirm">确认密码 <span class="req">*</span></label>
          <div class="input-wrap">
            ${icon('lock', 18)}
            <input class="input has-right" id="register-confirm" name="confirmPassword" type="password" autocomplete="new-password" placeholder="再次输入密码" required />
            <button type="button" class="password-toggle" data-toggle-password="register-confirm" aria-label="显示密码">${icon('eye', 18)}</button>
          </div>
        </div>
      </div>
      <p class="form-hint">密码需为 8–72 位，并同时包含字母和数字。用户名注册后不可修改。</p>
      <div class="form-alert auth-error hidden" role="alert">
        ${icon('alertCircle', 16)}<span class="auth-error-text"></span>
      </div>
      <button type="submit" class="btn btn-primary btn-block auth-submit">
        <span>创建读者账户</span>${icon('arrowRight', 18)}
      </button>
    </form>`;
}

export function mountAuth(host, ctx, { initialMode = 'login' } = {}) {
  const settings = ctx.settings;
  const allowRegistration = Boolean(settings?.allowRegistration);
  const demoMode = Boolean(settings?.demoMode);
  const savedMode =
    initialMode === 'register' && allowRegistration
      ? 'register'
      : storageGet('mj_last_auth_mode') === 'register' && allowRegistration
        ? 'register'
        : 'login';
  let mode = savedMode;

  const shelf = [
    { title: '活着', author: '余华', category: '文学', coverStyle: 0 },
    { title: '三体', author: '刘慈欣', category: '科幻', coverStyle: 3 },
    { title: '人类简史', author: '尤瓦尔·赫拉利', category: '历史', coverStyle: 2 },
  ];

  host.innerHTML = `
    <div class="auth-page">
      <section class="auth-visual">
        <div class="auth-visual-top">
          ${brand(true)}
          <span class="auth-edition">LIBRARY SYSTEM · V1.0</span>
        </div>
        <div class="auth-hero">
          <p class="eyebrow">知识 · 阅读 · 共享</p>
          <h1>让每一本书，<br />找到它的<span>读者。</span></h1>
          <p class="auth-lead">以清晰的馆藏、顺畅的流通与温暖的阅读体验，连接每一本书与每一位读者。在这里，借阅、预约与发现好书都变得从容。</p>
          <div class="auth-shelf" aria-hidden="true">
            ${shelf.map((book) => bookCover(book, 'md')).join('')}
          </div>
          <div class="auth-overview" aria-label="馆藏概况">
            <div class="auth-stat"><strong id="auth-stat-books">—</strong><span>馆藏册数</span></div>
            <div class="auth-stat"><strong id="auth-stat-readers">—</strong><span>注册读者</span></div>
            <div class="auth-stat"><strong id="auth-stat-categories">—</strong><span>馆藏分类</span></div>
          </div>
        </div>
        <div class="auth-visual-foot">
          <span>周一至周日 · 08:00 — 22:00</span>
          <span>${escapeHtml(settings?.libraryName || '墨卷图书馆')} · 校园阅读与知识共享中心</span>
        </div>
      </section>
      <section class="auth-panel">
        <div class="auth-card">
          <div class="auth-mobile-brand">${brand(false)}</div>
          ${
            allowRegistration
              ? `<div class="auth-tabs" role="tablist" aria-label="登录与注册">
                  <button type="button" class="auth-tab ${mode === 'login' ? 'is-active' : ''}" role="tab" aria-selected="${mode === 'login'}" data-auth-tab="login">登录</button>
                  <button type="button" class="auth-tab ${mode === 'register' ? 'is-active' : ''}" role="tab" aria-selected="${mode === 'register'}" data-auth-tab="register">注册读者</button>
                </div>`
              : ''
          }
          <div class="auth-form-area"></div>
          <p class="auth-legal">登录或注册即表示你愿意遵守图书馆借阅规则与隐私保护约定。<br />请勿在公共设备上保存登录密码。</p>
        </div>
      </section>
    </div>`;

  const formArea = host.querySelector('.auth-form-area');

  function paintForm() {
    formArea.innerHTML = mode === 'register' ? registerFormHtml() : loginFormHtml({ demoMode, allowRegistration });
    host.querySelectorAll('[data-auth-tab]').forEach((tab) => {
      const active = tab.dataset.authTab === mode;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    if (mode === 'register') {
      const first = formArea.querySelector('input');
      if (first) first.focus({ preventScroll: true });
    }
  }

  function showError(message) {
    const box = formArea.querySelector('.auth-error');
    if (!box) {
      toast(message, 'error');
      return;
    }
    box.querySelector('.auth-error-text').textContent = message;
    box.classList.remove('hidden');
  }

  function setLoading(button, loading) {
    button.disabled = loading;
    button.classList.toggle('is-loading', loading);
  }

  paintForm();

  host.addEventListener('click', (event) => {
    const tab = event.target.closest('[data-auth-tab]');
    if (tab) {
      const nextMode = tab.dataset.authTab;
      if (nextMode !== 'register' || allowRegistration) {
        mode = nextMode;
        storageSet('mj_last_auth_mode', mode);
        paintForm();
      }
      return;
    }
    const toggle = event.target.closest('[data-toggle-password]');
    if (toggle) {
      const input = host.querySelector(`#${toggle.dataset.togglePassword}`);
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      toggle.innerHTML = icon(show ? 'eyeOff' : 'eye', 18);
      toggle.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
      return;
    }
    const demo = event.target.closest('[data-demo-username]');
    if (demo) {
      const usernameInput = formArea.querySelector('#login-username');
      const passwordInput = formArea.querySelector('#login-password');
      if (usernameInput && passwordInput) {
        usernameInput.value = demo.dataset.demoUsername;
        passwordInput.value = demo.dataset.demoPassword;
        passwordInput.focus({ preventScroll: true });
        const box = formArea.querySelector('.auth-error');
        if (box) box.classList.add('hidden');
      }
    }
  });

  host.addEventListener('submit', async (event) => {
    const form = event.target.closest('form');
    if (!form) return;
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const errorBox = form.querySelector('.auth-error');
    if (errorBox) errorBox.classList.add('hidden');
    if (button.disabled) return;

    if (form.id === 'login-form') {
      const username = form.querySelector('#login-username').value.trim();
      const password = form.querySelector('#login-password').value;
      if (!username || !password) {
        showError('请输入账号和密码后再登录');
        return;
      }
      setLoading(button, true);
      try {
        const data = await api('/api/auth/login', { method: 'POST', body: { username, password } });
        const remember = form.querySelector('#remember-account').checked;
        if (remember) storageSet('mj_remember_username', username);
        else storageRemove('mj_remember_username');
        storageRemove('mj_last_auth_mode');
        ctx.onAuthenticated?.(data.user);
      } catch (error) {
        setLoading(button, false);
        showError(error.message || '登录失败，请稍后重试');
      }
      return;
    }

    if (form.id === 'register-form') {
      const name = form.querySelector('#register-name').value.trim();
      const username = form.querySelector('#register-username').value.trim();
      const email = form.querySelector('#register-email').value.trim();
      const password = form.querySelector('#register-password').value;
      const confirmPassword = form.querySelector('#register-confirm').value;
      if (!name || !username || !email || !password) {
        showError('请完整填写姓名、用户名、邮箱和密码');
        return;
      }
      if (password !== confirmPassword) {
        showError('两次输入的密码不一致，请检查后再试');
        return;
      }
      setLoading(button, true);
      try {
        const data = await api('/api/auth/register', {
          method: 'POST',
          body: { name, username, email, password },
        });
        storageRemove('mj_last_auth_mode');
        ctx.onAuthenticated?.(data.user, { registered: true });
      } catch (error) {
        setLoading(button, false);
        showError(error.message || '注册失败，请稍后重试');
      }
    }
  });

  api('/api/public/overview', { silent401: true })
    .then((overview) => {
      if (!host.isConnected) return;
      const setStat = (id, value, suffix) => {
        const node = host.querySelector(id);
        if (node) node.textContent = `${fmtNumber(value)} ${suffix}`;
      };
      setStat('#auth-stat-books', overview.copies, '册');
      setStat('#auth-stat-readers', overview.readers, '位');
      setStat('#auth-stat-categories', overview.categories, '类');
    })
    .catch(() => {});
}
