import { api, downloadFile, withQuery } from '../api.js';
import { icon } from '../icons.js';
import {
  bindPagination,
  bookCover,
  confirmDialog,
  emptyState,
  openModal,
  pagination,
  skeletonRows,
  toast,
  toastError,
} from '../components.js';
import {
  debounce,
  escapeHtml,
  fmtNumber,
  fmtYuan,
} from '../utils.js';

const COVER_STYLES = [
  { id: 0, name: '松墨绿' },
  { id: 1, name: '朱砂红' },
  { id: 2, name: '琥珀黄' },
  { id: 3, name: '藏青蓝' },
  { id: 4, name: '暮山紫' },
  { id: 5, name: '宣纸白' },
];

function staffStatusMeta(book) {
  if (book.borrowableCopies > 0) return { label: '可借阅', className: 'badge-success' };
  if (book.availableCopies > 0) return { label: '预约保留', className: 'badge-warning' };
  return { label: '已借完', className: 'badge-danger' };
}

function categoryOptions(categories, selected, placeholder = '') {
  return `${placeholder ? `<option value="">${escapeHtml(placeholder)}</option>` : ''}${categories
    .map((category) => `<option value="${escapeHtml(category)}" ${category === selected ? 'selected' : ''}>${escapeHtml(category)}</option>`)
    .join('')}`;
}

/* --------------------------------------------------------------------------
   Add / edit book modal
   -------------------------------------------------------------------------- */

async function openBookFormModal(ctx, bookId, { onDone } = {}) {
  let book = null;
  if (bookId) {
    try {
      const data = await api(`/api/books/${bookId}`);
      book = data.book;
    } catch (error) {
      toastError(error, '未能加载图书信息');
      return;
    }
  }
  const categories = ctx.settings.categories || [];
  const currentYear = new Date().getFullYear();
  const initial = book || {
    title: '',
    author: '',
    isbn: '',
    category: categories[0] || '文学',
    publisher: '',
    publishYear: null,
    callNumber: '',
    location: '',
    totalCopies: 1,
    priceCents: 0,
    description: '',
    coverStyle: 0,
  };
  const formHtml = `
    <form id="book-form" class="book-form">
      <div class="book-form-layout">
        <div class="book-form-main">
          <div class="form-section-title"><span>01</span> 基本信息</div>
          <div class="form-grid">
            <div class="field span-2">
              <label class="field-label" for="book-title">书名 <span class="req">*</span></label>
              <input class="input" id="book-title" name="title" type="text" maxlength="120" placeholder="请输入完整书名" value="${escapeHtml(initial.title)}" required />
            </div>
            <div class="field">
              <label class="field-label" for="book-author">作者 <span class="req">*</span></label>
              <input class="input" id="book-author" name="author" type="text" maxlength="80" placeholder="作者或编者" value="${escapeHtml(initial.author)}" required />
            </div>
            <div class="field">
              <label class="field-label" for="book-category">分类 <span class="req">*</span></label>
              <select class="select" id="book-category" name="category" required>${categoryOptions(categories, initial.category)}</select>
            </div>
            <div class="field">
              <label class="field-label" for="book-isbn">ISBN <span class="req">*</span></label>
              <input class="input" id="book-isbn" name="isbn" type="text" maxlength="24" placeholder="ISBN-10 或 ISBN-13" value="${escapeHtml(initial.isbn)}" required />
              <span class="form-hint">需为校验有效的 ISBN，可含连字符。</span>
            </div>
            <div class="field">
              <label class="field-label" for="book-publisher">出版社</label>
              <input class="input" id="book-publisher" name="publisher" type="text" maxlength="80" placeholder="选填" value="${escapeHtml(initial.publisher || '')}" />
            </div>
            <div class="field">
              <label class="field-label" for="book-year">出版年份</label>
              <input class="input" id="book-year" name="publishYear" type="number" min="1000" max="${currentYear + 1}" step="1" placeholder="例如 ${currentYear}" value="${initial.publishYear ?? ''}" />
            </div>
            <div class="field">
              <label class="field-label" for="book-price">定价（元）</label>
              <input class="input" id="book-price" name="priceYuan" type="number" min="0" max="500000" step="0.01" placeholder="0.00" value="${initial.priceCents ? (initial.priceCents / 100).toFixed(2) : ''}" />
            </div>
          </div>
          <div class="form-section-title" style="margin-top:22px"><span>02</span> 馆藏信息</div>
          <div class="form-grid">
            <div class="field">
              <label class="field-label" for="book-call-number">索书号</label>
              <input class="input" id="book-call-number" name="callNumber" type="text" maxlength="60" placeholder="例如 I247.5/01" value="${escapeHtml(initial.callNumber || '')}" />
            </div>
            <div class="field">
              <label class="field-label" for="book-location">馆藏地</label>
              <input class="input" id="book-location" name="location" type="text" maxlength="80" placeholder="例如 二楼·文学阅览区" value="${escapeHtml(initial.location || '')}" />
            </div>
            <div class="field">
              <label class="field-label" for="book-copies">馆藏复本数 <span class="req">*</span></label>
              <input class="input" id="book-copies" name="totalCopies" type="number" min="1" max="500" step="1" value="${initial.totalCopies}" required />
              <span class="form-hint">不能少于当前在借与预约保留合计的册数。</span>
            </div>
            <div class="field span-2">
              <label class="field-label" for="book-description">内容简介</label>
              <textarea class="textarea" id="book-description" name="description" maxlength="1200" rows="4" placeholder="用一两段话介绍这本书的内容与特色（选填）">${escapeHtml(initial.description || '')}</textarea>
            </div>
          </div>
        </div>
        <aside class="book-form-preview">
          <div class="preview-label">封面预览</div>
          <div id="book-cover-preview" class="preview-cover"></div>
          <div class="swatch-label">选择封面风格</div>
          <div class="cover-swatches" role="radiogroup" aria-label="封面风格">
            ${COVER_STYLES.map(
              (style) => `
                <label class="cover-swatch" title="${style.name}">
                  <input type="radio" name="coverStyle" value="${style.id}" ${Number(initial.coverStyle) === style.id ? 'checked' : ''} />
                  <span class="swatch-dot cover-style-${style.id}"></span>
                  <span class="sr-only">${style.name}</span>
                </label>`,
            ).join('')}
          </div>
          <p class="form-hint" style="text-align:center;margin-top:10px">封面将根据书名、作者与所选风格自动生成。</p>
        </aside>
      </div>
      <div class="form-alert hidden" id="book-form-error" role="alert">${icon('alertCircle', 16)}<span></span></div>
    </form>`;

  const modal = openModal({
    title: book ? '编辑图书' : '新增图书',
    kicker: 'Collection',
    subtitle: book ? `正在编辑《${book.title}》的馆藏信息` : '录入书目信息与馆藏复本，保存后即可在馆藏与检索中查看。',
    size: 'xl',
    body: formHtml,
    footer: `
      <button type="button" class="btn btn-secondary" data-modal-close>取消</button>
      <button type="submit" form="book-form" class="btn btn-primary" id="book-form-submit">${icon('save', 16)} ${book ? '保存修改' : '保存图书'}</button>`,
  });

  const form = modal.body.querySelector('#book-form');
  const preview = form.querySelector('#book-cover-preview');
  const errorBox = form.querySelector('#book-form-error');

  function updatePreview() {
    const title = form.querySelector('#book-title').value.trim() || '未命名图书';
    const author = form.querySelector('#book-author').value.trim() || '佚名';
    const category = form.querySelector('#book-category').value || '馆藏';
    const coverStyle = Number(form.querySelector('input[name="coverStyle"]:checked')?.value || 0);
    preview.innerHTML = bookCover({ title, author, category, coverStyle }, 'lg');
  }
  form.addEventListener('input', updatePreview);
  form.addEventListener('change', updatePreview);
  updatePreview();

  function showError(message) {
    errorBox.querySelector('span').textContent = message;
    errorBox.classList.remove('hidden');
    errorBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.classList.add('hidden');
    const submitButton = modal.overlay.querySelector('#book-form-submit');
    if (submitButton.disabled) return;
    const title = form.querySelector('#book-title').value.trim();
    const author = form.querySelector('#book-author').value.trim();
    const isbn = form.querySelector('#book-isbn').value.trim();
    const category = form.querySelector('#book-category').value;
    const publisher = form.querySelector('#book-publisher').value.trim();
    const yearRaw = form.querySelector('#book-year').value.trim();
    const publishYear = yearRaw === '' ? null : Number(yearRaw);
    const priceRaw = form.querySelector('#book-price').value.trim();
    const priceCents = priceRaw === '' ? 0 : Math.round(Number(priceRaw) * 100);
    const callNumber = form.querySelector('#book-call-number').value.trim();
    const location = form.querySelector('#book-location').value.trim();
    const totalCopies = Number(form.querySelector('#book-copies').value);
    const description = form.querySelector('#book-description').value.trim();
    const coverStyle = Number(form.querySelector('input[name="coverStyle"]:checked')?.value || 0);
    if (!title || !author || !isbn || !category) {
      showError('请完整填写书名、作者、ISBN 与分类');
      return;
    }
    if (publishYear !== null && !Number.isInteger(publishYear)) {
      showError('出版年份需为整数');
      return;
    }
    if (!Number.isFinite(priceCents) || priceCents < 0) {
      showError('定价格式不正确');
      return;
    }
    if (!Number.isInteger(totalCopies) || totalCopies < 1) {
      showError('馆藏复本数需为正整数');
      return;
    }
    const payload = {
      title,
      author,
      isbn,
      category,
      publisher,
      publishYear,
      priceCents,
      callNumber,
      location,
      totalCopies,
      description,
      coverStyle,
    };
    submitButton.disabled = true;
    submitButton.classList.add('is-loading');
    try {
      let data;
      if (book) {
        data = await api(`/api/books/${book.id}`, { method: 'PUT', body: payload });
        toast(`《${data.book.title}》的信息已更新`, 'success');
      } else {
        data = await api('/api/books', { method: 'POST', body: payload });
        toast(`《${data.book.title}》已加入馆藏，共 ${data.book.totalCopies} 册`, 'success', '新增成功');
      }
      modal.close();
      await onDone?.();
    } catch (error) {
      submitButton.disabled = false;
      submitButton.classList.remove('is-loading');
      showError(error.message || '保存失败，请稍后重试');
    }
  });
}

/* --------------------------------------------------------------------------
   CSV import modal
   -------------------------------------------------------------------------- */

async function decodeCsvFile(file) {
  const buffer = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    try {
      return new TextDecoder('gb18030').decode(buffer);
    } catch {
      return new TextDecoder('utf-8').decode(buffer);
    }
  }
}

function importResultHtml(result) {
  const errors = result.errors || [];
  return `
    <div class="import-result">
      <div class="import-result-head">
        <span class="empty-icon">${icon(result.imported > 0 ? 'checkCircle' : 'alertTriangle', 28)}</span>
        <div>
          <h3 class="empty-title">${result.imported > 0 ? '图书导入完成' : '没有图书被导入'}</h3>
          <p class="empty-text">${result.imported > 0 ? '成功的记录已写入馆藏，可关闭窗口后在列表中查看。' : '请查看下方错误提示，修正 CSV 后重新导入。'}</p>
        </div>
      </div>
      <div class="import-stats">
        <div><span>数据行</span><strong>${result.total}</strong></div>
        <div class="ok"><span>成功导入</span><strong>${result.imported}</strong></div>
        <div class="${result.skipped ? 'warn' : ''}"><span>跳过</span><strong>${result.skipped}</strong></div>
      </div>
      ${
        errors.length
          ? `<div class="import-errors">
              <div class="import-errors-title">${icon('alertCircle', 15)} 跳过原因（最多展示 50 条）</div>
              <ul>${errors.map((item) => `<li><span>第 ${item.row} 行</span>${escapeHtml(item.message)}</li>`).join('')}</ul>
              ${result.errorsTruncated ? '<p class="form-hint">还有更多错误未展示，请先修正以上问题后重新导入。</p>' : ''}
            </div>`
          : ''
      }
    </div>`;
}

function openImportModal(ctx, { onDone } = {}) {
  const modal = openModal({
    title: '批量导入图书',
    kicker: 'CSV Import',
    subtitle: '使用 CSV 文件一次导入多种图书。导入时会自动检查 ISBN、必填字段与重复数据。',
    size: 'lg',
    body: `
      <form id="import-form" class="import-form">
        <div class="import-intro">
          <div class="import-step"><span>1</span><p>下载模板，按列填写书目信息</p></div>
          <div class="import-step"><span>2</span><p>上传 CSV 文件，或直接粘贴内容</p></div>
          <div class="import-step"><span>3</span><p>系统逐行校验并导入有效记录</p></div>
        </div>
        <div class="import-file-row">
          <button type="button" class="btn btn-soft" data-import-template>${icon('download', 16)} 下载 CSV 模板</button>
          <label class="btn btn-secondary file-label">${icon('upload', 16)} 选择 CSV 文件<input type="file" id="import-file" accept=".csv,text/csv" hidden /></label>
          <span class="import-file-name" id="import-file-name">支持 UTF-8 / GBK 编码，单次最多 500 行</span>
        </div>
        <div class="field">
          <label class="field-label" for="import-csv">CSV 内容</label>
          <textarea class="textarea import-textarea" id="import-csv" placeholder="选择文件后内容会自动填入，也可以直接在这里粘贴 CSV 文本。第一行需为表头：书名,作者,ISBN,分类,出版社,出版年,索书号,馆藏地,复本数,单价（元）,简介,封面风格" spellcheck="false"></textarea>
          <span class="form-hint">必填列：书名、作者、ISBN、分类。ISBN 需为有效校验码；分类需在系统分类中；单价按元填写；封面风格为 0–5（留空则自动匹配）。</span>
        </div>
        <div class="form-alert hidden" id="import-error" role="alert">${icon('alertCircle', 16)}<span></span></div>
      </form>`,
    footer: `
      <button type="button" class="btn btn-secondary" data-modal-close>取消</button>
      <button type="submit" form="import-form" class="btn btn-primary" id="import-submit">${icon('upload', 16)} 开始导入</button>`,
  });
  const form = modal.body.querySelector('#import-form');
  const textarea = modal.body.querySelector('#import-csv');
  const fileInput = modal.body.querySelector('#import-file');
  const fileName = modal.body.querySelector('#import-file-name');
  const errorBox = modal.body.querySelector('#import-error');

  function showError(message) {
    errorBox.querySelector('span').textContent = message;
    errorBox.classList.remove('hidden');
  }

  modal.body.addEventListener('click', (event) => {
    if (event.target.closest('[data-import-template]')) {
      downloadFile('/api/books/import-template', '图书批量导入模板.csv')
        .then(() => toast('已下载 CSV 模板', 'success'))
        .catch((error) => toastError(error, '模板下载失败'));
    }
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    errorBox.classList.add('hidden');
    fileName.textContent = '正在读取文件…';
    try {
      const text = await decodeCsvFile(file);
      textarea.value = text;
      fileName.textContent = `已读取 ${file.name}（${Math.max(1, Math.round(file.size / 1024))} KB）`;
    } catch {
      fileName.textContent = '文件读取失败，请重试或直接粘贴 CSV 内容';
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.classList.add('hidden');
    const csv = textarea.value.trim();
    if (!csv) {
      showError('请先选择 CSV 文件或粘贴要导入的内容');
      return;
    }
    const button = modal.overlay.querySelector('#import-submit');
    if (button.disabled) return;
    button.disabled = true;
    button.classList.add('is-loading');
    try {
      const result = await api('/api/books/import', { method: 'POST', body: { csv } });
      if (result.imported > 0) await onDone?.();
      modal.setBody(importResultHtml(result));
      modal.setFooter(`<button type="button" class="btn btn-primary" data-modal-close>完成</button>`);
      if (result.imported > 0) {
        toast(`已成功导入 ${result.imported} 种图书${result.skipped ? `，跳过 ${result.skipped} 行` : ''}`, result.skipped ? 'info' : 'success');
      } else {
        toast('没有图书被导入，请查看错误提示', 'warning');
      }
    } catch (error) {
      button.disabled = false;
      button.classList.remove('is-loading');
      showError(error.message || '导入失败，请稍后重试');
    }
  });
}

/* --------------------------------------------------------------------------
   Books page
   -------------------------------------------------------------------------- */

export async function mount(root, ctx, params = {}) {
  const categories = ctx.settings.categories || [];
  const state = {
    q: params.q || '',
    category: categories.includes(params.category) ? params.category : '',
    availability: ['available', 'reserved', 'out'].includes(params.availability) ? params.availability : 'all',
    sort: ['newest', 'title', 'popular', 'available'].includes(params.sort) ? params.sort : 'newest',
    page: Math.max(1, Number(params.page) || 1),
    pageSize: 8,
    data: null,
  };
  const openNewOnLoad = params.action === 'new';
  let loadSeq = 0;

  const controls = `
    <div class="field">
      <label class="field-label" for="book-filter-category">分类</label>
      <select class="select select-sm" id="book-filter-category">${categoryOptions(categories, state.category, '全部分类')}</select>
    </div>
    <div class="field">
      <label class="field-label" for="book-filter-availability">可借状态</label>
      <select class="select select-sm" id="book-filter-availability">
        <option value="all" ${state.availability === 'all' ? 'selected' : ''}>全部状态</option>
        <option value="available" ${state.availability === 'available' ? 'selected' : ''}>可借阅</option>
        <option value="reserved" ${state.availability === 'reserved' ? 'selected' : ''}>预约保留</option>
        <option value="out" ${state.availability === 'out' ? 'selected' : ''}>已借完</option>
      </select>
    </div>
    <div class="field">
      <label class="field-label" for="book-filter-sort">排序</label>
      <select class="select select-sm" id="book-filter-sort">
        <option value="newest" ${state.sort === 'newest' ? 'selected' : ''}>最新入藏</option>
        <option value="popular" ${state.sort === 'popular' ? 'selected' : ''}>借阅最多</option>
        <option value="available" ${state.sort === 'available' ? 'selected' : ''}>可借最多</option>
        <option value="title" ${state.sort === 'title' ? 'selected' : ''}>按书名排序</option>
      </select>
    </div>`;

  root.innerHTML = `
    <div class="page books-page">
      <div class="page-head">
        <div class="page-head-text">
          <p class="eyebrow">馆藏管理</p>
          <h1>图书管理</h1>
          <p class="page-sub">维护书目信息、复本数量与上架位置。所有借阅与预约状态由系统实时计算。</p>
        </div>
        <div class="page-head-actions">
          <button type="button" class="btn btn-secondary" data-action="import-books">${icon('upload', 16)} 导入</button>
          <button type="button" class="btn btn-secondary" data-action="export-books">${icon('download', 16)} 导出</button>
          <button type="button" class="btn btn-primary" data-action="add-book">${icon('plus', 17)} 新增图书</button>
        </div>
      </div>
      <div class="card filter-card">
        <div class="filter-search-box input-wrap">
          ${icon('search', 18)}
          <input class="input" id="book-filter-search" type="search" placeholder="搜索书名、作者、ISBN、出版社或索书号…" aria-label="搜索馆藏图书" value="${escapeHtml(state.q)}" />
        </div>
        <div class="filter-selects">${controls}</div>
        <button type="button" class="btn btn-ghost btn-sm filter-reset" data-action="reset-filters">${icon('refresh', 15)} 重置</button>
      </div>
      <div class="card table-card">
        <div class="table-summary-bar">
          <span id="books-summary">正在加载馆藏…</span>
          <span class="summary-note">${icon('info', 14)} 下架图书会保留历史借阅记录</span>
        </div>
        <div id="books-table">${skeletonRows(6)}</div>
        <div id="books-pagination"></div>
      </div>
    </div>`;

  const tableEl = root.querySelector('#books-table');
  const paginationEl = root.querySelector('#books-pagination');
  const summaryEl = root.querySelector('#books-summary');
  const searchInput = root.querySelector('#book-filter-search');
  const categorySelect = root.querySelector('#book-filter-category');
  const availabilitySelect = root.querySelector('#book-filter-availability');
  const sortSelect = root.querySelector('#book-filter-sort');

  function syncQuery() {
    ctx.setQuery({
      q: state.q,
      category: state.category,
      availability: state.availability === 'all' ? '' : state.availability,
      sort: state.sort === 'newest' ? '' : state.sort,
      page: state.page > 1 ? state.page : '',
    });
  }

  function tableHtml(items) {
    if (!items.length) {
      return emptyState({
        iconName: 'search',
        title: '没有找到符合条件的图书',
        text: '试试更换关键词、分类或可借状态；如果馆藏中还没有这本书，可以直接新增。',
        action: `<button type="button" class="btn btn-secondary" data-action="reset-filters">${icon('refresh', 16)} 清空筛选</button>`,
      });
    }
    const rows = items
      .map((book) => {
        const status = staffStatusMeta(book);
        return `
          <tr>
            <td>
              <div class="book-cell">
                ${bookCover(book, 'xs')}
                <div class="book-cell-text">
                  <span class="table-primary">${escapeHtml(book.title)}</span>
                  <span class="table-secondary">${escapeHtml(book.author)} · ${escapeHtml(book.category)}</span>
                </div>
              </div>
            </td>
            <td><span class="mono">${escapeHtml(book.isbn)}</span></td>
            <td>
              <span class="table-primary" style="font-weight:550">${escapeHtml(book.location || '—')}</span>
              <span class="table-secondary mono">${escapeHtml(book.callNumber || '未设索书号')}</span>
            </td>
            <td>
              <span class="copy-ratio"><strong>${book.availableCopies}</strong> / ${book.totalCopies}</span>
              <span class="table-secondary">${book.readyHolds > 0 ? `预约保留 ${book.readyHolds} 册` : book.activeLoans > 0 ? `在借 ${book.activeLoans} 册` : '全部在架'}</span>
            </td>
            <td><span class="badge ${status.className}">${status.label}</span></td>
            <td class="col-actions">
              <div class="row-actions">
                <button type="button" class="icon-btn" data-action="edit-book" data-id="${book.id}" title="编辑图书" aria-label="编辑《${escapeHtml(book.title)}》">${icon('edit', 17)}</button>
                <button type="button" class="icon-btn danger" data-action="delete-book" data-id="${book.id}" title="下架图书" aria-label="下架《${escapeHtml(book.title)}》">${icon('trash', 17)}</button>
              </div>
            </td>
          </tr>`;
      })
      .join('');
    return `
      <div class="table-scroll">
        <table class="data-table books-table">
          <thead>
            <tr>
              <th>图书</th>
              <th>ISBN</th>
              <th>馆藏地 / 索书号</th>
              <th>在架 / 馆藏</th>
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
      const data = await api(withQuery('/api/books', {
        q: state.q,
        category: state.category,
        availability: state.availability,
        sort: state.sort,
        page: state.page,
        pageSize: state.pageSize,
      }));
      if (seq !== loadSeq || !ctx.isActive()) return;
      state.data = data;
      state.page = data.pagination.page;
      summaryEl.innerHTML = `共 <strong>${fmtNumber(data.pagination.total)}</strong> 种馆藏${state.q ? `匹配“${escapeHtml(state.q)}”` : ''}`;
      tableEl.innerHTML = tableHtml(data.items);
      paginationEl.innerHTML = pagination(data.pagination, { unit: '种馆藏' });
      syncQuery();
    } catch (error) {
      if (seq !== loadSeq || !ctx.isActive()) return;
      tableEl.innerHTML = emptyState({
        iconName: 'alertTriangle',
        title: '馆藏列表暂时没有加载出来',
        text: error.message || '请稍后重试',
        action: `<button type="button" class="btn btn-secondary" data-action="retry">${icon('refresh', 16)} 重新加载</button>`,
      });
      paginationEl.innerHTML = '';
    }
  }

  function resetFilters() {
    state.q = '';
    state.category = '';
    state.availability = 'all';
    state.sort = 'newest';
    state.page = 1;
    searchInput.value = '';
    categorySelect.value = '';
    availabilitySelect.value = 'all';
    sortSelect.value = 'newest';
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
  categorySelect.addEventListener('change', () => {
    state.category = categorySelect.value;
    state.page = 1;
    load();
  });
  availabilitySelect.addEventListener('change', () => {
    state.availability = availabilitySelect.value;
    state.page = 1;
    load();
  });
  sortSelect.addEventListener('change', () => {
    state.sort = sortSelect.value;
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
    if (action === 'add-book') {
      openBookFormModal(ctx, null, { onDone: () => load({ keepTable: true }) });
    } else if (action === 'reset-filters') {
      resetFilters();
    } else if (action === 'retry') {
      load();
    } else if (action === 'import-books') {
      openImportModal(ctx, { onDone: () => load({ keepTable: true }) });
    } else if (action === 'export-books') {
      downloadFile('/api/export/books.csv', '图书目录.csv')
        .then(() => toast('图书目录已开始下载', 'success'))
        .catch((error) => toastError(error, '导出失败'));
    } else if (action === 'edit-book') {
      openBookFormModal(ctx, Number(button.dataset.id), { onDone: () => load({ keepTable: true }) });
    } else if (action === 'delete-book') {
      const book = state.data?.items?.find((item) => item.id === Number(button.dataset.id));
      if (!book) return;
      const confirmed = await confirmDialog({
        title: '确认下架这本图书？',
        message: `下架后，《${escapeHtml(book.title)}》将不再出现在检索与馆藏列表中，但历史借阅记录会被完整保留。${book.activeLoans > 0 ? '<br /><span class="text-danger">该书目前仍有复本在借，需全部归还后才能下架。</span>' : ''}<br /><span class="muted">如只是暂时调整复本数量，可以直接编辑馆藏信息。</span>`,
        confirmText: '确认下架',
        danger: true,
        iconName: 'trash',
      });
      if (!confirmed) return;
      button.disabled = true;
      try {
        await api(`/api/books/${book.id}`, { method: 'DELETE' });
        toast(`《${book.title}》已从馆藏下架`, 'success');
        await load({ keepTable: true });
      } catch (error) {
        toastError(error, '下架失败');
        button.disabled = false;
      }
    }
  });

  await load();
  if (openNewOnLoad && ctx.isActive()) {
    syncQuery();
    openBookFormModal(ctx, null, { onDone: () => load({ keepTable: true }) });
  }
}
