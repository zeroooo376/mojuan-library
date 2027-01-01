import { api } from '../api.js';
import { icon } from '../icons.js';
import {
  confirmDialog,
  emptyState,
  openModal,
  skeletonRows,
  toast,
  toastError,
} from '../components.js';
import { escapeHtml, fmtDateCN, timeAgo } from '../utils.js';

function openAnnouncementModal(ctx, item, { onDone } = {}) {
  const editing = Boolean(item);
  const modal = openModal({
    title: editing ? '编辑公告' : '发布公告',
    kicker: 'Announcement',
    subtitle: editing ? '修改后的内容会立即同步到读者端。' : '公告发布后会展示在读者首页与通知公告页。',
    size: 'md',
    body: `
      <form id="announcement-form" class="announcement-form">
        <div class="field">
          <label class="field-label" for="announcement-title">公告标题 <span class="req">*</span></label>
          <input class="input" id="announcement-title" type="text" maxlength="120" placeholder="例如：关于开馆时间调整的通知" value="${escapeHtml(item?.title || '')}" required />
        </div>
        <div class="field">
          <label class="field-label" for="announcement-content">公告正文 <span class="req">*</span></label>
          <textarea class="textarea" id="announcement-content" rows="8" maxlength="3000" placeholder="请输入公告正文，支持换行。" required>${escapeHtml(item?.content || '')}</textarea>
          <span class="form-hint">最多 3000 字。为保障纯文本安全，公告不支持 HTML 标记。</span>
        </div>
        <label class="switch announcement-pin-switch">
          <input type="checkbox" id="announcement-pinned" ${item?.pinned ? 'checked' : ''} />
          <span class="switch-track"></span>
          <span class="switch-text"><strong>置顶这条公告</strong><span>置顶公告会优先显示在列表与首页中。</span></span>
        </label>
        <div class="form-alert hidden" id="announcement-error" role="alert">${icon('alertCircle', 16)}<span></span></div>
      </form>`,
    footer: `
      <button type="button" class="btn btn-secondary" data-modal-close>取消</button>
      <button type="submit" form="announcement-form" class="btn btn-primary" id="announcement-submit">${icon(editing ? 'save' : 'megaphone', 16)} ${editing ? '保存修改' : '发布公告'}</button>`,
  });
  const form = modal.body.querySelector('#announcement-form');
  const errorBox = modal.body.querySelector('#announcement-error');
  const submitButton = modal.overlay.querySelector('#announcement-submit');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.classList.add('hidden');
    if (submitButton.disabled) return;
    const title = form.querySelector('#announcement-title').value.trim();
    const content = form.querySelector('#announcement-content').value.trim();
    const pinned = form.querySelector('#announcement-pinned').checked;
    if (title.length < 2) {
      errorBox.querySelector('span').textContent = '公告标题至少需要 2 个字符';
      errorBox.classList.remove('hidden');
      return;
    }
    if (!content) {
      errorBox.querySelector('span').textContent = '请填写公告正文';
      errorBox.classList.remove('hidden');
      return;
    }
    submitButton.disabled = true;
    submitButton.classList.add('is-loading');
    try {
      if (editing) {
        await api(`/api/announcements/${item.id}`, { method: 'PUT', body: { title, content, pinned } });
        toast('公告内容已更新', 'success');
      } else {
        await api('/api/announcements', { method: 'POST', body: { title, content, pinned } });
        toast('公告已发布', 'success');
      }
      modal.close();
      await onDone?.();
    } catch (error) {
      submitButton.disabled = false;
      submitButton.classList.remove('is-loading');
      errorBox.querySelector('span').textContent = error.message || '保存失败，请稍后重试';
      errorBox.classList.remove('hidden');
    }
  });
}

function staffCardHtml(item) {
  return `
    <article class="announcement-card ${item.pinned ? 'is-pinned' : ''}">
      <div class="announcement-card-head">
        <div class="announcement-badges">
          ${item.pinned ? `<span class="badge badge-amber">${icon('pin', 12)} 置顶</span>` : ''}
          <span class="badge badge-neutral">${escapeHtml(item.authorName)} · ${item.authorRole === 'librarian' ? '馆员' : '管理员'}</span>
        </div>
        <div class="row-actions">
          <button type="button" class="icon-btn" data-action="edit" data-id="${item.id}" title="编辑公告" aria-label="编辑公告《${escapeHtml(item.title)}》">${icon('edit', 16)}</button>
          <button type="button" class="icon-btn danger" data-action="delete" data-id="${item.id}" title="删除公告" aria-label="删除公告《${escapeHtml(item.title)}》">${icon('trash', 16)}</button>
        </div>
      </div>
      <h3 class="announcement-title">${escapeHtml(item.title)}</h3>
      <p class="announcement-content clamp">${escapeHtml(item.content)}</p>
      <div class="announcement-foot">
        <span>${icon('calendar', 14)} ${fmtDateCN(item.createdAt, { year: true })}</span>
        <span>${icon('clock', 14)} ${timeAgo(item.createdAt)}</span>
      </div>
    </article>`;
}

export async function mountStaff(root, ctx) {
  root.innerHTML = `
    <div class="page announcements-page">
      <div class="page-head">
        <div class="page-head-text">
          <p class="eyebrow">阅读服务</p>
          <h1>公告管理</h1>
          <p class="page-sub">发布馆务通知、新书推荐与阅读活动。置顶公告会优先展示在读者首页中。</p>
        </div>
        <div class="page-head-actions">
          <button type="button" class="btn btn-primary" data-action="add">${icon('plus', 17)} 发布公告</button>
        </div>
      </div>
      <div id="announcements-content">${'<div class="loading-table">' + '<div class="skeleton skeleton-row"></div>'.repeat(4) + '</div>'}</div>
    </div>`;
  const content = root.querySelector('#announcements-content');
  let items = [];

  async function load({ keep = false } = {}) {
    if (!keep) content.innerHTML = '<div class="loading-table">' + '<div class="skeleton skeleton-row"></div>'.repeat(4) + '</div>';
    try {
      const data = await api('/api/announcements');
      if (!ctx.isActive()) return;
      items = data.items;
      content.innerHTML = items.length
        ? `<div class="announcement-grid">${items.map(staffCardHtml).join('')}</div>`
        : `<div class="card">${emptyState({
            iconName: 'megaphone',
            title: '还没有发布过公告',
            text: '发布第一条公告，把开馆通知、新书上架或阅读活动告诉读者。',
            action: `<button type="button" class="btn btn-primary" data-action="add">${icon('plus', 16)} 发布公告</button>`,
          })}</div>`;
    } catch (error) {
      if (!ctx.isActive()) return;
      content.innerHTML = `<div class="card">${emptyState({
        iconName: 'alertTriangle',
        title: '公告暂时没有加载出来',
        text: error.message || '请稍后重试',
        action: `<button type="button" class="btn btn-secondary" data-action="retry">${icon('refresh', 16)} 重新加载</button>`,
      })}</div>`;
    }
  }

  root.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'add') {
      openAnnouncementModal(ctx, null, { onDone: () => load({ keep: true }) });
      return;
    }
    if (action === 'retry') {
      load();
      return;
    }
    const item = items.find((entry) => entry.id === Number(button.dataset.id));
    if (!item) return;
    if (action === 'edit') {
      openAnnouncementModal(ctx, item, { onDone: () => load({ keep: true }) });
    } else if (action === 'delete') {
      const confirmed = await confirmDialog({
        title: '确认删除这条公告？',
        message: `删除后，《${escapeHtml(item.title)}》将从读者端和公告列表中移除，且无法恢复。`,
        confirmText: '确认删除',
        danger: true,
        iconName: 'trash',
      });
      if (!confirmed) return;
      button.disabled = true;
      try {
        await api(`/api/announcements/${item.id}`, { method: 'DELETE' });
        toast('公告已删除', 'success');
        await load({ keep: true });
      } catch (error) {
        toastError(error, '删除公告失败');
        button.disabled = false;
      }
    }
  });

  await load();
}

export async function mountReader(root, ctx) {
  root.innerHTML = `
    <div class="page announcements-page reader-announcements">
      <div class="page-head">
        <div class="page-head-text">
          <p class="eyebrow">通知公告</p>
          <h1>图书馆公告</h1>
          <p class="page-sub">了解开馆安排、新书上架与阅读活动，不错过每一次与好书相遇的机会。</p>
        </div>
      </div>
      <div id="reader-announcements-content">${skeletonRows(4)}</div>
    </div>`;
  const content = root.querySelector('#reader-announcements-content');

  async function load() {
    try {
      const data = await api('/api/announcements');
      if (!ctx.isActive()) return;
      const items = data.items;
      content.innerHTML = items.length
        ? `<div class="announcement-feed">${items
            .map(
              (item) => `
                <article class="reader-announcement-card ${item.pinned ? 'is-pinned' : ''}">
                  <div class="reader-announcement-aside">
                    <span class="announcement-seal">${icon(item.pinned ? 'pin' : 'megaphone', 20)}</span>
                    <span class="announcement-date">${fmtDateCN(item.createdAt, { year: true })}</span>
                  </div>
                  <div class="reader-announcement-main">
                    <div class="announcement-badges">
                      ${item.pinned ? '<span class="badge badge-amber">置顶公告</span>' : ''}
                      <span class="badge badge-neutral">${escapeHtml(item.authorName)}</span>
                    </div>
                    <h2 class="announcement-title">${escapeHtml(item.title)}</h2>
                    <p class="announcement-content">${escapeHtml(item.content)}</p>
                    <span class="announcement-time">${icon('clock', 14)} ${timeAgo(item.createdAt)}发布</span>
                  </div>
                </article>`,
            )
            .join('')}</div>`
        : `<div class="card">${emptyState({
            iconName: 'megaphone',
            title: '暂时没有公告',
            text: '图书馆有新动态时会第一时间发布在这里。',
          })}</div>`;
    } catch (error) {
      if (!ctx.isActive()) return;
      content.innerHTML = `<div class="card">${emptyState({
        iconName: 'alertTriangle',
        title: '公告暂时没有加载出来',
        text: error.message || '请稍后重试',
        action: `<button type="button" class="btn btn-secondary" data-action="retry">${icon('refresh', 16)} 重新加载</button>`,
      })}</div>`;
    }
  }

  root.addEventListener('click', (event) => {
    if (event.target.closest('[data-action="retry"]')) load();
  });
  await load();
}
