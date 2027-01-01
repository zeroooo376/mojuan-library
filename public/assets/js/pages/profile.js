import { api } from '../api.js';
import { icon } from '../icons.js';
import { avatar, openModal, roleBadge, toast } from '../components.js';
import { escapeHtml, fmtDate, fmtNumber, roleLabel } from '../utils.js';

function profileFormsHtml(user) {
  return `
    <section class="profile-form-card card card-pad">
      <div class="form-card-head">
        <div>
          <h3 class="form-card-title">基本资料</h3>
          <p class="form-card-sub">更新姓名与联系方式，方便图书馆与你取得联系。</p>
        </div>
        <span class="icon-tile">${icon('user', 20)}</span>
      </div>
      <form id="profile-form" class="form-grid" novalidate>
        <div class="field">
          <label class="field-label" for="profile-name">姓名 <span class="req">*</span></label>
          <input class="input" id="profile-name" name="name" type="text" autocomplete="name" maxlength="30" value="${escapeHtml(user.name)}" required />
        </div>
        <div class="field">
          <label class="field-label" for="profile-phone">联系电话</label>
          <input class="input" id="profile-phone" name="phone" type="tel" autocomplete="tel" maxlength="20" placeholder="选填" value="${escapeHtml(user.phone || '')}" />
        </div>
        <div class="field span-2">
          <label class="field-label" for="profile-email">邮箱 <span class="req">*</span></label>
          <div class="input-wrap">
            ${icon('mail', 17)}
            <input class="input" id="profile-email" name="email" type="email" autocomplete="email" maxlength="120" value="${escapeHtml(user.email)}" required />
          </div>
        </div>
        <div class="form-alert span-2 hidden" data-form-error="profile">
          ${icon('alertCircle', 16)}<span></span>
        </div>
        <div class="span-2 profile-form-actions">
          <button type="submit" class="btn btn-primary">${icon('save', 16)} 保存资料</button>
        </div>
      </form>
    </section>
    <section class="profile-form-card card card-pad">
      <div class="form-card-head">
        <div>
          <h3 class="form-card-title">账户安全</h3>
          <p class="form-card-sub">修改密码后，其他设备上的登录状态会被自动退出。</p>
        </div>
        <span class="icon-tile amber">${icon('lock', 20)}</span>
      </div>
      <form id="password-form" class="form-grid" novalidate>
        <div class="field span-2">
          <label class="field-label" for="password-current">当前密码 <span class="req">*</span></label>
          <div class="input-wrap">
            ${icon('lock', 17)}
            <input class="input has-right" id="password-current" name="currentPassword" type="password" autocomplete="current-password" placeholder="请输入当前登录密码" required />
            <button type="button" class="password-toggle" data-profile-toggle="password-current" aria-label="显示密码">${icon('eye', 18)}</button>
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="password-new">新密码 <span class="req">*</span></label>
          <div class="input-wrap">
            ${icon('key', 17)}
            <input class="input has-right" id="password-new" name="newPassword" type="password" autocomplete="new-password" placeholder="至少 8 位，含字母与数字" required />
            <button type="button" class="password-toggle" data-profile-toggle="password-new" aria-label="显示密码">${icon('eye', 18)}</button>
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="password-confirm">确认新密码 <span class="req">*</span></label>
          <div class="input-wrap">
            ${icon('key', 17)}
            <input class="input has-right" id="password-confirm" name="confirmPassword" type="password" autocomplete="new-password" placeholder="再次输入新密码" required />
            <button type="button" class="password-toggle" data-profile-toggle="password-confirm" aria-label="显示密码">${icon('eye', 18)}</button>
          </div>
        </div>
        <div class="form-alert span-2 hidden" data-form-error="password">
          ${icon('alertCircle', 16)}<span></span>
        </div>
        <div class="span-2 profile-form-actions">
          <button type="submit" class="btn btn-secondary">${icon('shield', 16)} 更新登录密码</button>
        </div>
      </form>
    </section>`;
}

function setFormError(form, message) {
  const box = form.querySelector('[data-form-error]');
  if (!box) return;
  if (!message) {
    box.classList.add('hidden');
    return;
  }
  box.querySelector('span').textContent = message;
  box.classList.remove('hidden');
  box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

export function bindProfileForms(container, ctx, { onProfileUpdated, afterPasswordChanged } = {}) {
  const profileForm = container.querySelector('#profile-form');
  const passwordForm = container.querySelector('#password-form');

  container.querySelectorAll('[data-profile-toggle]').forEach((toggle) => {
    toggle.addEventListener('click', () => {
      const input = container.querySelector(`#${toggle.dataset.profileToggle}`);
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      toggle.innerHTML = icon(show ? 'eyeOff' : 'eye', 18);
      toggle.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
    });
  });

  profileForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormError(profileForm, '');
    const name = profileForm.querySelector('#profile-name').value.trim();
    const email = profileForm.querySelector('#profile-email').value.trim();
    const phone = profileForm.querySelector('#profile-phone').value.trim();
    if (!name || !email) {
      setFormError(profileForm, '姓名和邮箱为必填项');
      return;
    }
    const button = profileForm.querySelector('button[type="submit"]');
    button.disabled = true;
    button.classList.add('is-loading');
    try {
      const data = await api('/api/profile', {
        method: 'PUT',
        body: { name, email, phone },
      });
      await ctx.refreshMe();
      toast('个人资料已更新', 'success');
      await onProfileUpdated?.(data.user);
    } catch (error) {
      setFormError(profileForm, error.message || '保存失败，请稍后重试');
    } finally {
      button.disabled = false;
      button.classList.remove('is-loading');
    }
  });

  passwordForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormError(passwordForm, '');
    const currentPassword = passwordForm.querySelector('#password-current').value;
    const newPassword = passwordForm.querySelector('#password-new').value;
    const confirmPassword = passwordForm.querySelector('#password-confirm').value;
    if (!currentPassword || !newPassword) {
      setFormError(passwordForm, '请填写当前密码和新密码');
      return;
    }
    if (newPassword !== confirmPassword) {
      setFormError(passwordForm, '两次输入的新密码不一致');
      return;
    }
    const button = passwordForm.querySelector('button[type="submit"]');
    button.disabled = true;
    button.classList.add('is-loading');
    try {
      await api('/api/profile/password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      passwordForm.reset();
      toast('登录密码已修改，其他设备已退出登录', 'success');
      await afterPasswordChanged?.();
    } catch (error) {
      setFormError(passwordForm, error.message || '修改密码失败');
    } finally {
      button.disabled = false;
      button.classList.remove('is-loading');
    }
  });
}

export function openProfileModal(ctx) {
  const user = ctx.user;
  const modal = openModal({
    title: '个人资料',
    kicker: 'Account',
    subtitle: '管理你的账号信息与登录密码',
    size: 'md',
    body: `
      <div class="profile-modal">
        <div class="profile-modal-head">
          ${avatar(user.name, 'lg')}
          <div>
            <div class="profile-modal-name">${escapeHtml(user.name)} ${roleBadge(user.role)}</div>
            <div class="profile-modal-meta">@${escapeHtml(user.username)}${user.cardNumber ? ` · 读者证号 ${escapeHtml(user.cardNumber)}` : ''}</div>
          </div>
        </div>
        <div class="profile-main">${profileFormsHtml(user)}</div>
      </div>`,
  });
  bindProfileForms(modal.body, ctx, {
    onProfileUpdated: async () => {
      modal.close();
    },
  });
  return modal;
}

export function mountReaderProfile(root, ctx) {
  let user = ctx.user;
  const rules = ctx.settings;
  function paint() {
    root.innerHTML = `
      <div class="page profile-page">
        <div class="page-head">
          <div class="page-head-text">
            <p class="eyebrow">个人中心</p>
            <h1>我的账户</h1>
            <p class="page-sub">管理个人资料和账户安全，查看你的读者权益。</p>
          </div>
        </div>
        <div class="profile-layout">
          <aside class="card profile-card">
            <div class="profile-card-top">
              <span class="profile-card-shape"></span>
              ${avatar(user.name, 'xl')}
              <h2>${escapeHtml(user.name)}</h2>
              <div class="profile-card-role">${roleBadge(user.role)} <span>@${escapeHtml(user.username)}</span></div>
            </div>
            <div class="profile-card-body">
              <div class="profile-kv"><span>${icon('bookmark', 15)} 读者证号</span><strong>${escapeHtml(user.cardNumber || '—')}</strong></div>
              <div class="profile-kv"><span>${icon('mail', 15)} 邮箱</span><strong>${escapeHtml(user.email)}</strong></div>
              <div class="profile-kv"><span>${icon('phone', 15)} 电话</span><strong>${escapeHtml(user.phone || '未填写')}</strong></div>
              <div class="profile-kv"><span>${icon('calendar', 15)} 加入时间</span><strong>${fmtDate(user.createdAt)}</strong></div>
              <hr class="divider" />
              <div class="profile-rules">
                <div class="profile-rules-title">${icon('info', 15)} 我的借阅权益</div>
                <p>最多可借 <strong>${fmtNumber(rules.maxBorrow)}</strong> 册 · 借期 <strong>${rules.loanDays}</strong> 天 · 可续借 <strong>${rules.maxRenews}</strong> 次</p>
                <p>逾期费 <strong>¥${(rules.finePerDayCents / 100).toFixed(2)}</strong> / 册 / 天，预约到书后保留 <strong>${rules.reservationHoldDays}</strong> 天。</p>
              </div>
            </div>
          </aside>
          <div class="profile-main">${profileFormsHtml(user)}</div>
        </div>
      </div>`;
    bindProfileForms(root, ctx, {
      onProfileUpdated: async (updated) => {
        user = { ...user, ...updated };
        paint();
      },
    });
  }
  paint();
}
