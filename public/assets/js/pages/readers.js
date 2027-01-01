import { api, downloadFile, withQuery } from '../api.js';
import { icon } from '../icons.js';
import {
  avatar,
  bindPagination,
  confirmDialog,
  emptyState,
  openModal,
  pagination,
  roleBadge,
  skeletonRows,
  toast,
  toastError,
} from '../components.js';
import {
  debounce,
  escapeHtml,
  fmtNumber,
  fmtYuan,
  roleLabel,
} from '../utils.js';

function generatePassword() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const all = letters + digits;
  const randomIndex = (max) => {
    const array = new Uint32Array(1);
    window.crypto.getRandomValues(array);
    return array[0] % max;
  };
  const chars = ['M', 'j'];
  for (let i = 0; i < 6; i += 1) chars.push(letters[randomIndex(letters.length)]);
  for (let i = 0; i < 2; i += 1) chars.push(digits[randomIndex(digits.length)]);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

function borrowInfoHtml(user) {
  if (user.role !== 'reader') return '<span class="muted">—</span>';
  const parts = [`<span>在借 <strong>${user.activeLoans}</strong> 本</span>`];
  if (user.overdueLoans > 0) parts.push(`<span class="badge badge-danger">逾期 ${user.overdueLoans}</span>`);
  if (user.unpaidFinesCents > 0) parts.push(`<span class="badge badge-warning">欠费 ${fmtYuan(user.unpaidFinesCents)}</span>`);
  if (user.activeReservations > 0) parts.push(`<span class="table-secondary">预约 ${user.activeReservations} 本</span>`);
  return `<div class="reader-borrow-info">${parts.join('')}</div>`;
}

function openUserModal(ctx, user, { onDone } = {}) {
  const editing = Boolean(user);
  const isSelf = editing && user.id === ctx.user.id;
  const data = user || {
    name: '',
    username: '',
    email: '',
    phone: '',
    role: 'reader',
    cardNumber: null,
  };
  const modal = openModal({
    title: editing ? '编辑用户' : '新增用户',
    kicker: 'User Account',
    subtitle: editing
      ? `正在编辑 ${data.name}（@${data.username}）的账号资料`
      : '创建读者、馆员或管理员账号。读者账号会自动生成读者证号。',
    size: 'md',
    body: `
      <form id="user-form" class="user-form">
        <div class="form-grid">
          <div class="field">
            <label class="field-label" for="user-name">姓名 <span class="req">*</span></label>
            <input class="input" id="user-name" name="name" type="text" maxlength="30" autocomplete="off" value="${escapeHtml(data.name)}" required />
          </div>
          <div class="field">
            <label class="field-label" for="user-username">用户名 <span class="req">*</span></label>
            <input class="input" id="user-username" name="username" type="text" maxlength="20" autocomplete="off" placeholder="3–20 位字母、数字或下划线" value="${escapeHtml(data.username)}" ${editing ? 'disabled' : ''} required />
          </div>
          <div class="field">
            <label class="field-label" for="user-email">邮箱 <span class="req">*</span></label>
            <input class="input" id="user-email" name="email" type="email" maxlength="120" autocomplete="off" value="${escapeHtml(data.email)}" required />
          </div>
          <div class="field">
            <label class="field-label" for="user-phone">联系电话</label>
            <input class="input" id="user-phone" name="phone" type="tel" maxlength="20" autocomplete="off" placeholder="选填" value="${escapeHtml(data.phone || '')}" />
          </div>
          <div class="field">
            <label class="field-label" for="user-role">账号角色 <span class="req">*</span></label>
            <select class="select" id="user-role" name="role" ${isSelf ? 'disabled' : ''}>
              <option value="reader" ${data.role === 'reader' ? 'selected' : ''}>读者</option>
              <option value="librarian" ${data.role === 'librarian' ? 'selected' : ''}>馆员</option>
              <option value="admin" ${data.role === 'admin' ? 'selected' : ''}>管理员</option>
            </select>
            <span class="form-hint">${isSelf ? '不能修改自己的账号角色。' : '管理员可管理用户与系统设置；馆员可管理馆藏与流通。'}</span>
          </div>
          ${
            editing
              ? `<div class="field">
                  <label class="field-label">账号信息</label>
                  <div class="readonly-box">
                    <span>${roleLabel(data.role)}</span>
                    ${data.cardNumber ? `<span class="code-pill">${escapeHtml(data.cardNumber)}</span>` : '<span class="muted small">无读者证号</span>'}
                  </div>
                </div>`
              : `<div class="field">
                  <label class="field-label" for="user-password">初始密码 <span class="req">*</span></label>
                  <input class="input" id="user-password" name="password" type="password" autocomplete="new-password" placeholder="至少 8 位，包含字母和数字" required />
                  <span class="form-hint">密码需为 8–72 位，并同时包含字母和数字。</span>
                </div>`
          }
          ${
            editing && data.role === 'reader' && data.activeLoans > 0
              ? `<div class="form-alert span-2">${icon('info', 16)}<span>该读者当前有 ${data.activeLoans} 本图书在借，归还全部图书前不能变更为馆员或管理员。</span></div>`
              : ''
          }
        </div>
        <div class="form-alert hidden" id="user-form-error" role="alert">${icon('alertCircle', 16)}<span></span></div>
      </form>`,
    footer: `
      <button type="button" class="btn btn-secondary" data-modal-close>取消</button>
      <button type="submit" form="user-form" class="btn btn-primary" id="user-form-submit">${icon(editing ? 'save' : 'userPlus', 16)} ${editing ? '保存修改' : '创建账号'}</button>`,
  });
  const form = modal.body.querySelector('#user-form');
  const errorBox = modal.body.querySelector('#user-form-error');
  const submitButton = modal.overlay.querySelector('#user-form-submit');

  function showError(message) {
    errorBox.querySelector('span').textContent = message;
    errorBox.classList.remove('hidden');
    errorBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.classList.add('hidden');
    if (submitButton.disabled) return;
    const name = form.querySelector('#user-name').value.trim();
    const email = form.querySelector('#user-email').value.trim();
    const phone = form.querySelector('#user-phone').value.trim();
    const role = form.querySelector('#user-role').value;
    const username = editing ? data.username : form.querySelector('#user-username').value.trim();
    const password = editing ? null : form.querySelector('#user-password').value;
    if (!name || !email || !username) {
      showError('请完整填写姓名、用户名和邮箱');
      return;
    }
    if (!editing && !password) {
      showError('请设置初始登录密码');
      return;
    }
    submitButton.disabled = true;
    submitButton.classList.add('is-loading');
    try {
      let result;
      if (editing) {
        result = await api(`/api/users/${user.id}`, {
          method: 'PUT',
          body: { name, email, phone, role },
        });
        toast(`用户 ${result.user.name} 的资料已更新`, 'success');
      } else {
        result = await api('/api/users', {
          method: 'POST',
          body: { name, username, email, phone, role, password },
        });
        const created = result.user;
        toast(
          created.role === 'reader'
            ? `${created.name} 的读者账号已创建，读者证号 ${created.cardNumber}`
            : `${created.name} 的${roleLabel(created.role)}账号已创建`,
          'success',
          '账号创建成功',
        );
      }
      modal.close();
      if (isSelf) await ctx.refreshMe();
      await onDone?.();
    } catch (error) {
      submitButton.disabled = false;
      submitButton.classList.remove('is-loading');
      showError(error.message || '保存失败，请稍后重试');
    }
  });
}

function openResetPasswordModal(ctx, user, { onDone } = {}) {
  const modal = openModal({
    title: '重置登录密码',
    kicker: 'Security',
    subtitle: `为 ${user.name}（@${user.username}）设置新的登录密码`,
    size: 'sm',
    body: `
      <form id="reset-password-form" class="user-form">
        <div class="field">
          <label class="field-label" for="reset-password-input">新密码 <span class="req">*</span></label>
          <div class="input-wrap">
            ${icon('key', 17)}
            <input class="input has-right" id="reset-password-input" name="newPassword" type="password" autocomplete="new-password" placeholder="至少 8 位，包含字母和数字" required />
            <button type="button" class="password-toggle" id="reset-password-toggle" aria-label="显示密码">${icon('eye', 18)}</button>
          </div>
          <span class="form-hint">重置后，该用户已登录的所有设备会立即退出登录。请通过安全方式将新密码告知本人。</span>
        </div>
        <div class="reset-generate-row">
          <button type="button" class="btn btn-soft btn-sm" id="generate-password">${icon('refresh', 15)} 生成随机密码</button>
          <span class="form-hint">请务必先复制并妥善保管</span>
        </div>
        <div class="form-alert hidden" id="reset-error" role="alert">${icon('alertCircle', 16)}<span></span></div>
      </form>`,
    footer: `
      <button type="button" class="btn btn-secondary" data-modal-close>取消</button>
      <button type="submit" form="reset-password-form" class="btn btn-primary" id="reset-submit">${icon('key', 16)} 确认重置</button>`,
  });
  const form = modal.body.querySelector('#reset-password-form');
  const input = modal.body.querySelector('#reset-password-input');
  const toggle = modal.body.querySelector('#reset-password-toggle');
  const errorBox = modal.body.querySelector('#reset-error');
  const submitButton = modal.overlay.querySelector('#reset-submit');
  toggle.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    toggle.innerHTML = icon(show ? 'eyeOff' : 'eye', 18);
    toggle.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
  });
  modal.body.querySelector('#generate-password').addEventListener('click', () => {
    input.value = generatePassword();
    input.type = 'text';
    toggle.innerHTML = icon('eyeOff', 18);
    toggle.setAttribute('aria-label', '隐藏密码');
    input.focus();
    input.select();
    errorBox.classList.add('hidden');
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.classList.add('hidden');
    const newPassword = input.value;
    if (!newPassword) {
      errorBox.querySelector('span').textContent = '请输入新密码';
      errorBox.classList.remove('hidden');
      return;
    }
    if (submitButton.disabled) return;
    submitButton.disabled = true;
    submitButton.classList.add('is-loading');
    try {
      await api(`/api/users/${user.id}/reset-password`, { method: 'POST', body: { newPassword } });
      modal.close();
      toast(`${user.name} 的登录密码已重置，请及时转告新密码`, 'success');
      await onDone?.();
    } catch (error) {
      submitButton.disabled = false;
      submitButton.classList.remove('is-loading');
      errorBox.querySelector('span').textContent = error.message || '密码重置失败';
      errorBox.classList.remove('hidden');
    }
  });
}

export async function mount(root, ctx, params = {}) {
  const state = {
    q: params.q || '',
    role: ['admin', 'librarian', 'reader'].includes(params.role) ? params.role : '',
    status: ['active', 'disabled'].includes(params.status) ? params.status : '',
    page: Math.max(1, Number(params.page) || 1),
    pageSize: 8,
    data: null,
  };
  let loadSeq = 0;

  root.innerHTML = `
    <div class="page readers-page">
      <div class="page-head">
        <div class="page-head-text">
          <p class="eyebrow">用户与权限</p>
          <h1>读者管理</h1>
          <p class="page-sub">管理读者、馆员与管理员账号，查看借阅情况、重置密码或停用账号。所有变更都会写入操作日志。</p>
        </div>
        <div class="page-head-actions">
          <button type="button" class="btn btn-secondary" data-action="export-readers">${icon('download', 16)} 导出清单</button>
          <button type="button" class="btn btn-primary" data-action="add-user">${icon('userPlus', 17)} 新增用户</button>
        </div>
      </div>
      <div class="card filter-card">
        <div class="filter-search-box input-wrap">
          ${icon('search', 18)}
          <input class="input" id="user-filter-search" type="search" placeholder="搜索姓名、用户名、邮箱、电话或读者证号…" aria-label="搜索用户" value="${escapeHtml(state.q)}" />
        </div>
        <div class="filter-selects">
          <div class="field">
            <label class="field-label" for="user-filter-role">角色</label>
            <select class="select select-sm" id="user-filter-role">
              <option value="">全部角色</option>
              <option value="reader" ${state.role === 'reader' ? 'selected' : ''}>读者</option>
              <option value="librarian" ${state.role === 'librarian' ? 'selected' : ''}>馆员</option>
              <option value="admin" ${state.role === 'admin' ? 'selected' : ''}>管理员</option>
            </select>
          </div>
          <div class="field">
            <label class="field-label" for="user-filter-status">账号状态</label>
            <select class="select select-sm" id="user-filter-status">
              <option value="">全部状态</option>
              <option value="active" ${state.status === 'active' ? 'selected' : ''}>正常</option>
              <option value="disabled" ${state.status === 'disabled' ? 'selected' : ''}>已停用</option>
            </select>
          </div>
        </div>
        <button type="button" class="btn btn-ghost btn-sm filter-reset" data-action="reset-filters">${icon('refresh', 15)} 重置</button>
      </div>
      <div class="card table-card">
        <div class="table-summary-bar">
          <span id="users-summary">正在加载用户…</span>
          <span class="summary-note">${icon('shield', 14)} 停用账号会立即撤销其全部登录会话</span>
        </div>
        <div id="users-table">${skeletonRows(6)}</div>
        <div id="users-pagination"></div>
      </div>
    </div>`;

  const tableEl = root.querySelector('#users-table');
  const paginationEl = root.querySelector('#users-pagination');
  const summaryEl = root.querySelector('#users-summary');
  const searchInput = root.querySelector('#user-filter-search');
  const roleSelect = root.querySelector('#user-filter-role');
  const statusSelect = root.querySelector('#user-filter-status');

  function syncQuery() {
    ctx.setQuery({
      q: state.q,
      role: state.role,
      status: state.status,
      page: state.page > 1 ? state.page : '',
    });
  }

  function tableHtml(items) {
    if (!items.length) {
      return emptyState({
        iconName: 'users',
        title: '没有找到符合条件的用户',
        text: '可以尝试清空搜索或切换筛选条件，也可以直接新增一个账号。',
        action: `<button type="button" class="btn btn-secondary" data-action="reset-filters">${icon('refresh', 16)} 清空筛选</button>`,
      });
    }
    const rows = items
      .map((user) => {
        const self = user.id === ctx.user.id;
        const active = user.status === 'active';
        return `
          <tr>
            <td>
              <div class="user-inline">
                ${avatar(user.name)}
                <div class="user-inline-text">
                  <span class="user-inline-name">${escapeHtml(user.name)}${self ? '<span class="self-tag">当前账号</span>' : ''}</span>
                  <span class="user-inline-sub">@${escapeHtml(user.username)}</span>
                </div>
              </div>
            </td>
            <td>
              <div class="role-cell">${roleBadge(user.role)}${user.cardNumber ? `<span class="mono">${escapeHtml(user.cardNumber)}</span>` : ''}</div>
            </td>
            <td>
              <span class="table-primary contact-email">${escapeHtml(user.email)}</span>
              <span class="table-secondary">${escapeHtml(user.phone || '未填写电话')}</span>
            </td>
            <td>${borrowInfoHtml(user)}</td>
            <td><span class="badge ${active ? 'badge-success' : 'badge-neutral'}">${active ? '正常' : '已停用'}</span></td>
            <td class="col-actions">
              <div class="row-actions">
                <button type="button" class="icon-btn" data-action="edit-user" data-id="${user.id}" title="编辑用户" aria-label="编辑 ${escapeHtml(user.name)}">${icon('edit', 17)}</button>
                ${
                  self
                    ? ''
                    : `<button type="button" class="icon-btn" data-action="reset-password" data-id="${user.id}" title="重置密码" aria-label="重置 ${escapeHtml(user.name)} 的密码">${icon('key', 17)}</button>
                       <button type="button" class="icon-btn ${active ? 'danger' : ''}" data-action="toggle-status" data-id="${user.id}" title="${active ? '停用账号' : '启用账号'}" aria-label="${active ? '停用' : '启用'} ${escapeHtml(user.name)} 的账号">${icon(active ? 'xCircle' : 'checkCircle', 17)}</button>`
                }
              </div>
            </td>
          </tr>`;
      })
      .join('');
    return `
      <div class="table-scroll">
        <table class="data-table users-table">
          <thead>
            <tr>
              <th>用户</th>
              <th>角色 / 证号</th>
              <th>联系方式</th>
              <th>借阅情况</th>
              <th>状态</th>
              <th class="col-actions">操作</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  }

  async function load({ keepTable = false } = {}) {
    const seq = ++loadSeq;
    if (!keepTable) tableEl.innerHTML = skeletonRows(6);
    try {
      const data = await api(withQuery('/api/users', {
        q: state.q,
        role: state.role,
        status: state.status,
        page: state.page,
        pageSize: state.pageSize,
      }));
      if (seq !== loadSeq || !ctx.isActive()) return;
      state.data = data;
      state.page = data.pagination.page;
      summaryEl.innerHTML = `共 <strong>${fmtNumber(data.pagination.total)}</strong> 个账号${state.q ? `匹配“${escapeHtml(state.q)}”` : ''}`;
      tableEl.innerHTML = tableHtml(data.items);
      paginationEl.innerHTML = pagination(data.pagination, { unit: '个账号' });
      syncQuery();
    } catch (error) {
      if (seq !== loadSeq || !ctx.isActive()) return;
      tableEl.innerHTML = emptyState({
        iconName: 'alertTriangle',
        title: '用户列表暂时没有加载出来',
        text: error.message || '请稍后重试',
        action: `<button type="button" class="btn btn-secondary" data-action="retry">${icon('refresh', 16)} 重新加载</button>`,
      });
      paginationEl.innerHTML = '';
    }
  }

  function resetFilters() {
    state.q = '';
    state.role = '';
    state.status = '';
    state.page = 1;
    searchInput.value = '';
    roleSelect.value = '';
    statusSelect.value = '';
    load();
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
  roleSelect.addEventListener('change', () => {
    state.role = roleSelect.value;
    state.page = 1;
    load();
  });
  statusSelect.addEventListener('change', () => {
    state.status = statusSelect.value;
    state.page = 1;
    load();
  });
  bindPagination(root, (page) => {
    state.page = page;
    load();
  });

  root.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'add-user') {
      openUserModal(ctx, null, { onDone: () => load({ keepTable: true }) });
      return;
    }
    if (action === 'reset-filters') {
      resetFilters();
      return;
    }
    if (action === 'retry') {
      load();
      return;
    }
    if (action === 'export-readers') {
      downloadFile('/api/export/readers.csv', '用户清单.csv')
        .then(() => toast('用户清单已开始下载', 'success'))
        .catch((error) => toastError(error, '导出失败'));
      return;
    }
    const user = state.data?.items?.find((item) => item.id === Number(button.dataset.id));
    if (!user) return;
    if (action === 'edit-user') {
      openUserModal(ctx, user, { onDone: () => load({ keepTable: true }) });
    } else if (action === 'reset-password') {
      openResetPasswordModal(ctx, user, { onDone: () => load({ keepTable: true }) });
    } else if (action === 'toggle-status') {
      const disabling = user.status === 'active';
      const confirmed = await confirmDialog({
        title: disabling ? '确认停用这个账号？' : '确认重新启用这个账号？',
        message: disabling
          ? `停用后，<strong>${escapeHtml(user.name)}</strong>（@${escapeHtml(user.username)}）将无法登录，已登录的设备也会立即退出。其历史借阅记录会被保留，可随时重新启用。`
          : `重新启用后，<strong>${escapeHtml(user.name)}</strong> 可以再次登录并使用对应角色的功能。`,
        confirmText: disabling ? '确认停用' : '确认启用',
        danger: disabling,
        iconName: disabling ? 'xCircle' : 'checkCircle',
      });
      if (!confirmed) return;
      try {
        await api(`/api/users/${user.id}/status`, {
          method: 'POST',
          body: { status: disabling ? 'disabled' : 'active' },
        });
        toast(`${user.name} 的账号已${disabling ? '停用' : '启用'}`, 'success');
        await load({ keepTable: true });
      } catch (error) {
        toastError(error, '状态变更失败');
      }
    }
  });

  await load();
}
