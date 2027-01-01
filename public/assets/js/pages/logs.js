import { api, withQuery } from '../api.js';
import { icon } from '../icons.js';
import {
  avatar,
  bindPagination,
  emptyState,
  pagination,
  skeletonRows,
} from '../components.js';
import {
  auditActionLabel,
  auditEntityMeta,
  debounce,
  escapeHtml,
  fmtDateTime,
  fmtNumber,
  roleLabel,
  timeAgo,
} from '../utils.js';

const ENTITY_OPTIONS = [
  ['', '全部类型'],
  ['loan', '借阅流通'],
  ['book', '图书'],
  ['reservation', '预约'],
  ['user', '用户'],
  ['announcement', '公告'],
  ['auth', '登录与认证'],
  ['settings', '系统设置'],
];

function tableHtml(items) {
  if (!items.length) {
    return emptyState({
      iconName: 'activity',
      title: '没有符合条件的操作记录',
      text: '可以清空搜索关键词或切换操作类型。系统会自动记录关键管理动作。',
    });
  }
  return `
    <div class="table-scroll">
      <table class="data-table logs-table">
        <thead>
          <tr>
            <th>时间</th>
            <th>操作人</th>
            <th>操作内容</th>
            <th>来源 IP</th>
          </tr>
        </thead>
        <tbody>
          ${items
            .map((item) => {
              const entity = auditEntityMeta(item.entity);
              return `
                <tr>
                  <td class="nowrap">
                    <span class="table-primary">${fmtDateTime(item.createdAt)}</span>
                    <span class="table-secondary">${timeAgo(item.createdAt)}</span>
                  </td>
                  <td>
                    <div class="user-inline">
                      ${avatar(item.actorName, 'sm')}
                      <div class="user-inline-text">
                        <span class="user-inline-name">${escapeHtml(item.actorName)}</span>
                        <span class="user-inline-sub">${escapeHtml(roleLabel(item.actorRole))}</span>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span class="log-action-line">
                      <span class="badge log-entity-badge log-${escapeHtml(item.entity)}">${icon(entity.icon, 12)} ${escapeHtml(auditActionLabel(item.action))}</span>
                      <span class="log-entity-name">${escapeHtml(entity.label)}</span>
                    </span>
                    <span class="log-detail">${escapeHtml(item.detail || '—')}</span>
                  </td>
                  <td><span class="mono">${escapeHtml(item.ip || '—')}</span></td>
                </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>`;
}

export async function mount(root, ctx, params = {}) {
  const state = {
    q: params.q || '',
    entity: ENTITY_OPTIONS.some(([value]) => value && value === params.entity) ? params.entity : '',
    page: Math.max(1, Number(params.page) || 1),
    pageSize: 10,
  };
  let loadSeq = 0;

  root.innerHTML = `
    <div class="page logs-page">
      <div class="page-head">
        <div class="page-head-text">
          <p class="eyebrow">安全审计</p>
          <h1>操作日志</h1>
          <p class="page-sub">记录登录、图书维护、借阅流通、预约、用户管理与系统设置等关键操作，方便追溯与审计。</p>
        </div>
      </div>
      <div class="card filter-card logs-filter">
        <div class="filter-search-box input-wrap">
          ${icon('search', 18)}
          <input class="input" id="log-search" type="search" placeholder="搜索操作人、操作内容、动作或 IP…" aria-label="搜索操作日志" value="${escapeHtml(state.q)}" />
        </div>
        <div class="filter-selects">
          <div class="field">
            <label class="field-label" for="log-entity">操作类型</label>
            <select class="select select-sm" id="log-entity">
              ${ENTITY_OPTIONS.map(([value, label]) => `<option value="${value}" ${state.entity === value ? 'selected' : ''}>${label}</option>`).join('')}
            </select>
          </div>
        </div>
        <button type="button" class="btn btn-ghost btn-sm filter-reset" data-action="reset-filters">${icon('refresh', 15)} 重置</button>
      </div>
      <div class="card table-card">
        <div class="table-summary-bar">
          <span id="logs-summary">正在加载操作日志…</span>
          <span class="summary-note">${icon('shield', 14)} 日志只读，不可在界面中修改或删除</span>
        </div>
        <div id="logs-table">${skeletonRows(7)}</div>
        <div id="logs-pagination"></div>
      </div>
    </div>`;

  const tableEl = root.querySelector('#logs-table');
  const paginationEl = root.querySelector('#logs-pagination');
  const summaryEl = root.querySelector('#logs-summary');
  const searchInput = root.querySelector('#log-search');
  const entitySelect = root.querySelector('#log-entity');

  function syncQuery() {
    ctx.setQuery({
      q: state.q,
      entity: state.entity,
      page: state.page > 1 ? state.page : '',
    });
  }

  async function load() {
    const seq = ++loadSeq;
    tableEl.innerHTML = skeletonRows(7);
    try {
      const data = await api(withQuery('/api/audit-logs', {
        q: state.q,
        entity: state.entity,
        page: state.page,
        pageSize: state.pageSize,
      }));
      if (seq !== loadSeq || !ctx.isActive()) return;
      state.page = data.pagination.page;
      summaryEl.innerHTML = `共 <strong>${fmtNumber(data.pagination.total)}</strong> 条操作记录${state.q ? `匹配“${escapeHtml(state.q)}”` : ''}`;
      tableEl.innerHTML = tableHtml(data.items);
      paginationEl.innerHTML = pagination(data.pagination, { unit: '条日志' });
      syncQuery();
    } catch (error) {
      if (seq !== loadSeq || !ctx.isActive()) return;
      tableEl.innerHTML = emptyState({
        iconName: 'alertTriangle',
        title: '操作日志暂时没有加载出来',
        text: error.message || '请稍后重试',
        action: `<button type="button" class="btn btn-secondary" data-action="retry">${icon('refresh', 16)} 重新加载</button>`,
      });
      paginationEl.innerHTML = '';
    }
  }

  function resetFilters() {
    state.q = '';
    state.entity = '';
    state.page = 1;
    searchInput.value = '';
    entitySelect.value = '';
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
  entitySelect.addEventListener('change', () => {
    state.entity = entitySelect.value;
    state.page = 1;
    load();
  });
  bindPagination(root, (page) => {
    state.page = page;
    load();
  });
  root.addEventListener('click', (event) => {
    if (event.target.closest('[data-action="reset-filters"]')) resetFilters();
    else if (event.target.closest('[data-action="retry"]')) load();
  });

  await load();
}
