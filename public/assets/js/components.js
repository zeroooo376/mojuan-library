import { api, downloadFile } from './api.js';
import { icon } from './icons.js';
import {
  avatarClass,
  avatarText,
  escapeHtml,
  fineStatusMeta,
  fmtDateCN,
  fmtNumber,
  fmtYuan,
  roleLabel,
} from './utils.js';

/* --------------------------------------------------------------------------
   Toasts
   -------------------------------------------------------------------------- */

const TOAST_ICON = { success: 'checkCircle', error: 'alertCircle', warning: 'alertTriangle', info: 'info' };

export function toast(message, type = 'success', title = '') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const node = document.createElement('div');
  node.className = `toast ${type}`;
  node.setAttribute('role', type === 'error' ? 'alert' : 'status');
  node.innerHTML = `
    <span class="toast-icon">${icon(TOAST_ICON[type] || 'info', 17)}</span>
    <div class="toast-content">${title ? `<strong class="toast-title">${escapeHtml(title)}</strong>` : ''}${escapeHtml(message)}</div>
    <button type="button" class="toast-close" aria-label="关闭提示">${icon('close', 14)}</button>`;
  const remove = () => {
    if (!node.isConnected) return;
    node.classList.add('is-leaving');
    window.setTimeout(() => node.remove(), 190);
  };
  node.querySelector('.toast-close').addEventListener('click', remove);
  root.appendChild(node);
  while (root.children.length > 4) root.firstElementChild.remove();
  window.setTimeout(remove, type === 'error' ? 5600 : 4000);
}

export function toastError(error, fallback = '操作失败，请稍后再试') {
  toast(error?.message || fallback, 'error', '操作未完成');
}

/* --------------------------------------------------------------------------
   Modal system
   -------------------------------------------------------------------------- */

const modalStack = [];
let modalSeq = 0;

function focusableElements(container) {
  return [...container.querySelectorAll(
    'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )].filter((el) => el.getClientRects().length > 0);
}

export function openModal({
  title = '',
  subtitle = '',
  kicker = '',
  body = '',
  footer = '',
  size = 'md',
  className = '',
  showClose = true,
  dismissible = true,
  onMount = null,
  onClose = null,
} = {}) {
  const root = document.getElementById('modal-root');
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  const titleId = `modal-title-${++modalSeq}`;
  overlay.innerHTML = `
    <section class="modal modal-${size} ${className}" role="dialog" aria-modal="true" aria-labelledby="${titleId}" tabindex="-1">
      <header class="modal-head">
        <div class="modal-head-text">
          ${kicker ? `<div class="modal-kicker">${escapeHtml(kicker)}</div>` : ''}
          <h2 class="modal-title" id="${titleId}">${escapeHtml(title)}</h2>
          ${subtitle ? `<p class="modal-subtitle">${escapeHtml(subtitle)}</p>` : ''}
        </div>
        ${showClose ? `<button type="button" class="modal-close" data-modal-close aria-label="关闭弹窗">${icon('close', 20)}</button>` : ''}
      </header>
      <div class="modal-body"></div>
      ${footer ? '<footer class="modal-foot"></footer>' : ''}
    </section>`;
  const dialog = overlay.querySelector('.modal');
  const bodyEl = overlay.querySelector('.modal-body');
  const footerEl = overlay.querySelector('.modal-foot');
  bodyEl.innerHTML = body;
  if (footerEl) footerEl.innerHTML = footer;

  const previousFocus = document.activeElement;
  let closed = false;

  const record = {
    overlay,
    dialog,
    body: bodyEl,
    footer: footerEl,
    setBody(html) {
      bodyEl.innerHTML = html;
      bodyEl.scrollTop = 0;
    },
    setTitle(text) {
      const titleNode = overlay.querySelector('.modal-title');
      if (titleNode) titleNode.textContent = text;
    },
    setFooter(html) {
      let foot = overlay.querySelector('.modal-foot');
      if (!foot) {
        foot = document.createElement('footer');
        foot.className = 'modal-foot';
        dialog.appendChild(foot);
      }
      foot.innerHTML = html;
      record.footer = foot;
      if (html) foot.classList.remove('hidden');
    },
    close(result) {
      if (closed) return;
      closed = true;
      overlay.remove();
      const index = modalStack.indexOf(record);
      if (index >= 0) modalStack.splice(index, 1);
      if (modalStack.length === 0) document.body.classList.remove('modal-open');
      if (previousFocus && previousFocus.isConnected && typeof previousFocus.focus === 'function') {
        previousFocus.focus({ preventScroll: true });
      }
      try {
        onClose?.(result);
      } catch (error) {
        console.error(error);
      }
    },
  };

  overlay.addEventListener('mousedown', (event) => {
    if (event.target === overlay && dismissible) record.close(false);
  });
  overlay.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && dismissible) {
      event.preventDefault();
      event.stopPropagation();
      record.close(false);
      return;
    }
    if (event.key !== 'Tab') return;
    const focusables = focusableElements(dialog);
    if (focusables.length === 0) {
      event.preventDefault();
      dialog.focus();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  root.appendChild(overlay);
  modalStack.push(record);
  document.body.classList.add('modal-open');
  try {
    onMount?.(record);
  } catch (error) {
    console.error(error);
  }
  window.requestAnimationFrame(() => {
    if (closed) return;
    const auto = overlay.querySelector('[autofocus]');
    if (auto && typeof auto.focus === 'function') auto.focus();
    else {
      const focusable = focusableElements(dialog)[0];
      if (focusable) focusable.focus();
      else dialog.focus();
    }
  });
  return record;
}

export function closeAllModals() {
  for (const record of [...modalStack].reverse()) record.close(false);
}

export function confirmDialog({
  title = '确认操作',
  message = '确定要继续吗？',
  confirmText = '确认',
  cancelText = '取消',
  danger = false,
  iconName = null,
} = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const modal = openModal({
      title,
      size: 'sm',
      showClose: false,
      body: `
        <div class="confirm-body">
          <span class="confirm-icon ${danger ? 'danger' : ''}">${icon(iconName || (danger ? 'alertTriangle' : 'info'), 22)}</span>
          <div class="confirm-message">${message}</div>
        </div>`,
      footer: `
        <button type="button" class="btn btn-secondary" data-modal-close ${danger ? 'autofocus' : ''}>${escapeHtml(cancelText)}</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm ${danger ? '' : 'autofocus'}>${escapeHtml(confirmText)}</button>`,
      onClose: () => finish(false),
    });
    modal.overlay.querySelector('[data-confirm]').addEventListener('click', () => {
      finish(true);
      modal.close(true);
    });
  });
}

/* --------------------------------------------------------------------------
   Avatars, covers and reader book cards
   -------------------------------------------------------------------------- */

export function avatar(name, size = '') {
  return `<span class="avatar ${avatarClass(name)} ${size ? `av-${size}` : ''}" aria-hidden="true">${escapeHtml(avatarText(name))}</span>`;
}

export function bookCover(book, size = 'md', className = '') {
  const style = Math.min(5, Math.max(0, Number(book?.coverStyle) || 0));
  const title = book?.title || '未命名图书';
  const author = book?.author || '佚名';
  const category = book?.category || '馆藏';
  return `
    <div class="book-cover size-${size} cover-style-${style} ${className}" aria-hidden="true">
      <span class="cover-decor"></span>
      <span class="cover-cat">${escapeHtml(category)}</span>
      <span class="cover-title">${escapeHtml(title)}</span>
      <span class="cover-foot">
        <span class="cover-author">${escapeHtml(author)}</span>
        <span class="cover-brand">墨卷</span>
      </span>
    </div>`;
}

export function bookAvailabilityMeta(book) {
  if (book.myReservationStatus === 'ready') {
    return {
      label: '已到书',
      className: 'is-ready',
      description: '已为您保留，请及时借阅',
    };
  }
  if (book.myReservationStatus === 'waiting') {
    return {
      label: '已预约',
      className: 'is-waiting',
      description: '预约排队中，到书后通知您',
    };
  }
  if (book.borrowableCopies > 0) {
    return {
      label: '可借',
      className: 'is-available',
      description: `当前可借 ${book.borrowableCopies} 册`,
    };
  }
  if (book.availableCopies > 0) {
    return {
      label: '可预约',
      className: 'is-reserved',
      description: '在架复本已被预约保留',
    };
  }
  return {
    label: '可预约',
    className: 'is-out',
    description: '馆藏已借完，可预约排队',
  };
}

export function readerBookCard(book) {
  const status = bookAvailabilityMeta(book);
  const active = Boolean(book.favorited);
  return `
    <article class="book-card" data-book-id="${book.id}" tabindex="0" role="button" aria-label="查看《${escapeHtml(book.title)}》详情">
      <div class="book-card-cover">
        <span class="card-status ${status.className}">${status.label}</span>
        <button type="button" class="card-fav ${active ? 'is-active' : ''}" data-action="favorite" data-favorited="${active ? '1' : '0'}" aria-label="${active ? '从我的书架移除' : '加入我的书架'}" aria-pressed="${active ? 'true' : 'false'}">${icon('heart', 16)}</button>
        ${bookCover(book, 'md')}
      </div>
      <div class="book-card-body">
        <div class="book-card-meta">
          <span>${escapeHtml(book.category)}</span>
          <span class="loans">借阅 ${book.loanCount || 0} 次</span>
        </div>
        <h3 class="book-card-title">${escapeHtml(book.title)}</h3>
        <p class="book-card-author">${escapeHtml(book.author)}</p>
        <div class="book-card-foot">
          <span>${book.borrowableCopies > 0 ? `可借 ${book.borrowableCopies} / ${book.totalCopies}` : `馆藏 ${book.totalCopies} 册`}</span>
          <span class="link">查看 ${icon('arrowRight', 12)}</span>
        </div>
      </div>
    </article>`;
}

export async function handleBookCardInteraction(event, ctx, { onChanged } = {}) {
  const card = event.target.closest('.book-card');
  if (!card) return false;
  const favoriteButton = event.target.closest('[data-action="favorite"]');
  if (favoriteButton) {
    event.preventDefault();
    event.stopPropagation();
    const bookId = Number(card.dataset.bookId);
    const wasFavorite = favoriteButton.dataset.favorited === '1';
    favoriteButton.disabled = true;
    try {
      await api(`/api/books/${bookId}/favorite`, {
        method: wasFavorite ? 'DELETE' : 'POST',
        body: wasFavorite ? undefined : {},
      });
      toast(wasFavorite ? '已从我的书架移除' : '已加入我的书架', 'success');
      await onChanged?.();
    } catch (error) {
      toastError(error);
      favoriteButton.disabled = false;
    }
    return true;
  }
  const bookId = Number(card.dataset.bookId);
  if (bookId) openBookDetail(ctx, bookId, { onChanged });
  return true;
}

/* --------------------------------------------------------------------------
   Pagination, empty states and skeletons
   -------------------------------------------------------------------------- */

export function pagination(paginationData, { unit = '条记录' } = {}) {
  if (!paginationData || !paginationData.total) return '';
  const { page, totalPages, total } = paginationData;
  const numbers = new Set([1, totalPages]);
  for (let i = page - 1; i <= page + 1; i += 1) {
    if (i >= 1 && i <= totalPages) numbers.add(i);
  }
  const sorted = [...numbers].sort((a, b) => a - b);
  let pageButtons = '';
  let previous = 0;
  for (const number of sorted) {
    if (number - previous > 1) pageButtons += '<span class="page-ellipsis">…</span>';
    pageButtons += `<button type="button" class="page-btn ${number === page ? 'is-active' : ''}" data-page="${number}" ${number === page ? 'aria-current="page"' : ''} aria-label="第 ${number} 页">${number}</button>`;
    previous = number;
  }
  return `
    <div class="pagination">
      <span>共 ${fmtNumber(total)} ${escapeHtml(unit)} · 第 ${page} / ${totalPages} 页</span>
      <div class="pagination-pages" aria-label="分页导航">
        <button type="button" class="page-btn" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''} aria-label="上一页">${icon('chevronLeft', 16)}</button>
        ${pageButtons}
        <button type="button" class="page-btn" data-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''} aria-label="下一页">${icon('chevronRight', 16)}</button>
      </div>
    </div>`;
}

export function emptyState({ iconName = 'book', title, text = '', action = '' }) {
  return `
    <div class="empty-state">
      <span class="empty-icon">${icon(iconName, 28)}</span>
      <h3 class="empty-title">${escapeHtml(title)}</h3>
      ${text ? `<p class="empty-text">${escapeHtml(text)}</p>` : ''}
      ${action ? `<div class="empty-action">${action}</div>` : ''}
    </div>`;
}

export function skeletonGrid(count = 6) {
  return `<div class="book-grid">${Array.from({ length: count }, () => '<div class="skeleton skeleton-card"></div>').join('')}</div>`;
}

export function skeletonRows(count = 5) {
  return `<div class="loading-table">${Array.from({ length: count }, (_, index) => `<div class="skeleton skeleton-row" style="opacity:${1 - index * 0.1}"></div>`).join('')}</div>`;
}

export function skeletonLines(count = 4) {
  return `<div class="skeleton-lines">${Array.from({ length: count }, (_, index) => `<div class="skeleton skeleton-text" style="width:${92 - index * 14}%;margin-bottom:12px"></div>`).join('')}</div>`;
}

export function errorBlock(message, actionLabel = '重新加载') {
  return `
    <div class="page-error">
      <span class="empty-icon">${icon('alertTriangle', 28)}</span>
      <h3 class="empty-title">内容暂时没有加载出来</h3>
      <p class="empty-text">${escapeHtml(message || '请稍后重试')}</p>
      <button type="button" class="btn btn-secondary empty-action" data-action="retry">${icon('refresh', 16)} ${escapeHtml(actionLabel)}</button>
    </div>`;
}

/* --------------------------------------------------------------------------
   Book detail modal
   -------------------------------------------------------------------------- */

function detailHtml(book) {
  const status = bookAvailabilityMeta(book);
  const available = book.borrowableCopies > 0;
  const ready = book.myReservationStatus === 'ready';
  const waiting = book.myReservationStatus === 'waiting';
  let availabilityText;
  if (ready) {
    availabilityText = '这本预约图书已为您保留，请在保留期内完成借阅。';
  } else if (waiting) {
    availabilityText = '您已预约这本书，目前正在排队。到书后系统会通过站内消息通知您。';
  } else if (available) {
    availabilityText = `馆藏 ${book.totalCopies} 册，当前可借 ${book.borrowableCopies} 册${book.readyHolds > 0 ? `，另有 ${book.readyHolds} 册为其他读者预约保留` : ''}。`;
  } else if (book.availableCopies > 0) {
    availabilityText = '在架复本已被预约读者保留。现在预约排队，有复本释放时会按顺序优先通知您。';
  } else {
    availabilityText = `馆藏 ${book.totalCopies} 册均已借出。可预约排队，归还后将按预约顺序为您保留。`;
  }
  let actionButton;
  if (ready) {
    actionButton = `<button type="button" class="btn btn-primary btn-lg" data-detail-action="borrow">${icon('bookOpen', 18)} 立即借阅（已保留）</button>`;
  } else if (waiting) {
    actionButton = `<button type="button" class="btn btn-secondary btn-lg" disabled>${icon('clock', 18)} 预约排队中</button>`;
  } else if (available) {
    actionButton = `<button type="button" class="btn btn-primary btn-lg" data-detail-action="borrow">${icon('bookOpen', 18)} 立即借阅</button>`;
  } else {
    actionButton = `<button type="button" class="btn btn-primary btn-lg" data-detail-action="reserve">${icon('bookmark', 18)} 预约排队</button>`;
  }
  return `
    <div class="book-detail">
      <div class="book-detail-cover">
        ${bookCover(book, 'xl')}
        <span class="book-detail-status ${status.className}">${status.label} · ${escapeHtml(status.description)}</span>
        <div class="book-detail-cover-meta">
          <span>${icon('library', 14)} 馆藏 ${book.totalCopies} 册</span>
          <span>${icon('swap', 14)} 累计借阅 ${book.loanCount || 0} 次</span>
        </div>
      </div>
      <div class="book-detail-info">
        <div class="chips">
          <span class="chip">${escapeHtml(book.category)}</span>
          ${book.publishYear ? `<span class="chip">${book.publishYear} 年</span>` : ''}
          <span class="chip">${book.favorited ? '已在我的书架' : '尚未收藏'}</span>
        </div>
        <h2 class="book-detail-title">${escapeHtml(book.title)}</h2>
        <p class="book-detail-author">${escapeHtml(book.author)}</p>
        <p class="book-detail-desc">${escapeHtml(book.description || '这本书暂时还没有内容简介，欢迎到馆翻阅。')}</p>
        <dl class="book-meta-grid">
          <div><dt>出版社</dt><dd>${escapeHtml(book.publisher || '—')}</dd></div>
          <div><dt>出版年份</dt><dd>${book.publishYear || '—'}</dd></div>
          <div><dt>ISBN</dt><dd class="mono">${escapeHtml(book.isbn)}</dd></div>
          <div><dt>定价</dt><dd>${fmtYuan(book.priceCents)}</dd></div>
          <div><dt>索书号</dt><dd>${escapeHtml(book.callNumber || '—')}</dd></div>
          <div><dt>馆藏地</dt><dd>${escapeHtml(book.location || '—')}</dd></div>
        </dl>
        <div class="book-availability-panel ${available || ready ? 'is-ok' : 'is-warn'}">
          <span class="book-availability-icon">${icon(available || ready ? 'checkCircle' : 'clock', 20)}</span>
          <div>
            <strong>${escapeHtml(status.description)}</strong>
            <p>${escapeHtml(availabilityText)}</p>
          </div>
        </div>
        <div class="book-detail-actions">
          <button type="button" class="btn btn-secondary btn-lg ${book.favorited ? 'is-favorite' : ''}" data-detail-action="favorite" aria-pressed="${book.favorited ? 'true' : 'false'}">${icon('heart', 18)} <span>${book.favorited ? '已收藏' : '加入书架'}</span></button>
          ${actionButton}
        </div>
      </div>
    </div>`;
}

export function openBookDetail(ctx, bookId, { onChanged } = {}) {
  let busy = false;
  const modal = openModal({
    title: '图书详情',
    kicker: '馆藏详情',
    size: 'lg',
    body: `
      <div class="detail-loading">
        <div class="skeleton" style="width:210px;aspect-ratio:62/88;border-radius:6px 14px 14px 6px"></div>
        <div style="flex:1">
          <div class="skeleton skeleton-text" style="width:30%;margin-bottom:16px"></div>
          <div class="skeleton skeleton-text" style="width:66%;height:28px;margin-bottom:12px"></div>
          <div class="skeleton skeleton-text" style="width:40%;margin-bottom:26px"></div>
          ${skeletonLines(4)}
        </div>
      </div>`,
  });

  const load = async (skeleton = true) => {
    if (skeleton) {
      modal.setBody(`
        <div class="detail-loading">
          <div class="skeleton" style="width:210px;aspect-ratio:62/88;border-radius:6px 14px 14px 6px"></div>
          <div style="flex:1">
            <div class="skeleton skeleton-text" style="width:30%;margin-bottom:16px"></div>
            <div class="skeleton skeleton-text" style="width:66%;height:28px;margin-bottom:12px"></div>
            <div class="skeleton skeleton-text" style="width:40%;margin-bottom:26px"></div>
            ${skeletonLines(4)}
          </div>
        </div>`);
    }
    try {
      const data = await api(`/api/books/${bookId}`);
      if (!modal.overlay.isConnected) return;
      modal.setBody(detailHtml(data.book));
    } catch (error) {
      if (!modal.overlay.isConnected) return;
      modal.setBody(`
        <div class="page-error">
          <span class="empty-icon">${icon('alertTriangle', 28)}</span>
          <h3 class="empty-title">未能加载图书详情</h3>
          <p class="empty-text">${escapeHtml(error.message || '请稍后重试')}</p>
          <button type="button" class="btn btn-secondary empty-action" data-detail-action="retry">${icon('refresh', 16)} 重新加载</button>
        </div>`);
    }
  };

  modal.body.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-detail-action]');
    if (!button) return;
    const action = button.dataset.detailAction;
    if (action === 'retry') {
      await load(true);
      return;
    }
    if (busy) return;
    busy = true;
    const original = button.innerHTML;
    if (action === 'favorite') {
      const isFavorite = button.getAttribute('aria-pressed') === 'true';
      button.disabled = true;
      try {
        await api(`/api/books/${bookId}/favorite`, {
          method: isFavorite ? 'DELETE' : 'POST',
          body: isFavorite ? undefined : {},
        });
        toast(isFavorite ? '已从我的书架移除' : '已加入我的书架', 'success');
        await load(false);
        await onChanged?.();
      } catch (error) {
        toastError(error);
        button.disabled = false;
      } finally {
        busy = false;
      }
      return;
    }
    if (action === 'borrow') {
      button.classList.add('is-loading');
      button.disabled = true;
      try {
        const data = await api('/api/loans', { method: 'POST', body: { bookId } });
        toast(`请于 ${fmtDateCN(data.loan.dueDate, { year: true })} 前归还`, 'success', '借阅成功');
        await load(false);
        ctx.refreshNotifications?.();
        await onChanged?.();
      } catch (error) {
        toastError(error, '借阅未完成');
        button.classList.remove('is-loading');
        button.disabled = false;
        button.innerHTML = original;
      } finally {
        busy = false;
      }
      return;
    }
    if (action === 'reserve') {
      button.classList.add('is-loading');
      button.disabled = true;
      try {
        const data = await api('/api/reservations', { method: 'POST', body: { bookId } });
        toast(`当前排队第 ${data.reservation.queuePosition} 位，到书后会通知您`, 'success', '预约成功');
        await load(false);
        ctx.refreshNotifications?.();
        await onChanged?.();
      } catch (error) {
        toastError(error, '预约未完成');
        button.classList.remove('is-loading');
        button.disabled = false;
        button.innerHTML = original;
      } finally {
        busy = false;
      }
    }
  });

  load(true);
  return modal;
}

/* --------------------------------------------------------------------------
   Small shared helpers
   -------------------------------------------------------------------------- */

export function readerCell(reader, { small = false } = {}) {
  return `
    <div class="user-inline">
      ${avatar(reader.name, small ? 'sm' : '')}
      <div class="user-inline-text">
        <span class="user-inline-name">${escapeHtml(reader.name)}</span>
        <span class="user-inline-sub">${escapeHtml(reader.cardNumber || reader.username || '')}</span>
      </div>
    </div>`;
}

export function roleBadge(role) {
  const cls = { admin: 'badge-violet', librarian: 'badge-info', reader: 'badge-neutral' }[role] || 'badge-neutral';
  return `<span class="badge ${cls}">${escapeHtml(roleLabel(role))}</span>`;
}

export function fineCell(loan) {
  if (!loan.fineCents) return '<span class="muted">—</span>';
  const meta = fineStatusMeta(loan.fineStatus);
  return `<span class="fine-cell"><strong class="fine-amount">${fmtYuan(loan.fineCents)}</strong><span class="badge ${meta.className}">${meta.label}</span></span>`;
}

export async function runDownload(path, fallbackName) {
  try {
    await downloadFile(path, fallbackName);
    toast('文件已开始下载', 'success');
  } catch (error) {
    toastError(error, '下载失败');
  }
}

export function bindPagination(root, onPage) {
  root.addEventListener('click', (event) => {
    const button = event.target.closest('.pagination [data-page]');
    if (!button || button.disabled) return;
    const page = Number(button.dataset.page);
    if (Number.isInteger(page) && page > 0) onPage(page);
  });
}
