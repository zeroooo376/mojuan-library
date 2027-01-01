import { api } from '../api.js';
import { icon } from '../icons.js';
import { emptyState, toast } from '../components.js';
import { escapeHtml } from '../utils.js';

function settingsFormHtml(data) {
  const isDemo = Boolean(data.demoMode);
  const system = data.system || {};
  const fineYuan = (Number(data.finePerDayCents || 0) / 100).toFixed(2);
  return `
    <div class="page settings-page">
      <div class="page-head">
        <div class="page-head-text">
          <p class="eyebrow">系统管理</p>
          <h1>系统设置</h1>
          <p class="page-sub">配置图书馆基本信息、借阅规则与读者服务。保存后新的借阅与续借会立即按新规则执行，已有借阅的应还日期不会被动修改。</p>
        </div>
      </div>
      <div class="settings-layout">
        <form id="settings-form" class="settings-main" novalidate>
          <section class="card card-pad settings-section">
            <div class="settings-section-head">
              <span class="icon-tile">${icon('library', 21)}</span>
              <div><h2>基本信息</h2><p>展示在登录页、侧边栏与系统标题中的图书馆资料。</p></div>
            </div>
            <div class="form-grid">
              <div class="field span-2">
                <label class="field-label" for="setting-libraryName">图书馆名称 <span class="req">*</span></label>
                <input class="input" id="setting-libraryName" type="text" maxlength="40" value="${escapeHtml(data.libraryName)}" required />
                <span class="form-hint">2–40 个字符，会显示在页面标题与顶部导航中。</span>
              </div>
              <div class="field span-2">
                <label class="field-label" for="setting-subtitle">副标题 / 标语</label>
                <input class="input" id="setting-subtitle" type="text" maxlength="80" value="${escapeHtml(data.subtitle || '')}" />
              </div>
              <div class="field">
                <label class="field-label" for="setting-contactEmail">联系邮箱</label>
                <div class="input-wrap">
                  ${icon('mail', 17)}
                  <input class="input" id="setting-contactEmail" type="email" maxlength="120" value="${escapeHtml(data.contactEmail || '')}" />
                </div>
              </div>
              <div class="field">
                <label class="field-label" for="setting-contactPhone">联系电话</label>
                <div class="input-wrap">
                  ${icon('phone', 17)}
                  <input class="input" id="setting-contactPhone" type="text" maxlength="40" value="${escapeHtml(data.contactPhone || '')}" />
                </div>
              </div>
            </div>
          </section>

          <section class="card card-pad settings-section">
            <div class="settings-section-head">
              <span class="icon-tile amber">${icon('swap', 21)}</span>
              <div><h2>借阅规则</h2><p>规则会在办理借阅、续借、预约保留时自动校验，逾期费按自然日计算。</p></div>
            </div>
            <div class="form-grid cols-3">
              <div class="field">
                <label class="field-label" for="setting-loanDays">单次借期（天） <span class="req">*</span></label>
                <input class="input" id="setting-loanDays" type="number" min="1" max="365" step="1" value="${data.loanDays}" required />
                <span class="form-hint">新借阅的默认应还天数。</span>
              </div>
              <div class="field">
                <label class="field-label" for="setting-maxBorrow">最多可借（册） <span class="req">*</span></label>
                <input class="input" id="setting-maxBorrow" type="number" min="1" max="50" step="1" value="${data.maxBorrow}" required />
                <span class="form-hint">每位读者同时在借的上限。</span>
              </div>
              <div class="field">
                <label class="field-label" for="setting-maxRenews">最大续借次数 <span class="req">*</span></label>
                <input class="input" id="setting-maxRenews" type="number" min="0" max="5" step="1" value="${data.maxRenews}" required />
                <span class="form-hint">填 0 表示不允许续借。</span>
              </div>
              <div class="field">
                <label class="field-label" for="setting-renewDays">每次续借延长（天） <span class="req">*</span></label>
                <input class="input" id="setting-renewDays" type="number" min="1" max="180" step="1" value="${data.renewDays}" required />
                <span class="form-hint">在原应还日期基础上顺延。</span>
              </div>
              <div class="field">
                <label class="field-label" for="setting-fine">逾期费（元 / 册 / 天） <span class="req">*</span></label>
                <input class="input" id="setting-fine" type="number" min="0" max="100" step="0.01" value="${fineYuan}" required />
                <span class="form-hint">填 0 表示不收取逾期费。</span>
              </div>
              <div class="field">
                <label class="field-label" for="setting-holdDays">预约保留（天） <span class="req">*</span></label>
                <input class="input" id="setting-holdDays" type="number" min="1" max="30" step="1" value="${data.reservationHoldDays}" required />
                <span class="form-hint">到书后为读者保留的天数。</span>
              </div>
            </div>
          </section>

          <section class="card card-pad settings-section">
            <div class="settings-section-head">
              <span class="icon-tile blue">${icon('users', 21)}</span>
              <div><h2>读者服务</h2><p>控制读者是否可以自行注册账户，以及读者端可使用的服务范围。</p></div>
            </div>
            <label class="switch settings-switch">
              <input type="checkbox" id="setting-allowRegistration" ${data.allowRegistration ? 'checked' : ''} />
              <span class="switch-track"></span>
              <span class="switch-copy">
                <strong>开放读者自助注册</strong>
                <span>开启后，登录页会出现“注册读者”入口，新注册用户会自动获得读者证号。关闭后仅管理员可以创建账号。</span>
              </span>
            </label>
          </section>

          <div class="form-alert hidden" id="settings-error" role="alert">${icon('alertCircle', 16)}<span></span></div>
          <div class="settings-actions">
            <span class="settings-actions-hint">${icon('info', 15)} 保存后立即生效</span>
            <div class="row-actions">
              <button type="button" class="btn btn-secondary" data-action="reload-settings">${icon('refresh', 16)} 重新载入</button>
              <button type="submit" class="btn btn-primary" id="settings-submit">${icon('save', 16)} 保存设置</button>
            </div>
          </div>
        </form>

        <aside class="settings-aside">
          <div class="settings-note settings-note--dark">
            <span class="settings-note-mark">${icon('shield', 24)}</span>
            <h3>上线前检查清单</h3>
            <p>在正式对外提供服务前，建议逐项确认：</p>
            <ul class="checklist">
              <li>${icon('check', 14)} 使用全新数据目录并设置 <code>SEED_DEMO=false</code></li>
              <li>${icon('check', 14)} 修改默认管理员密码，设置 <code>ADMIN_PASSWORD</code></li>
              <li>${icon('check', 14)} 通过 HTTPS 访问并设置 <code>COOKIE_SECURE=true</code></li>
              <li>${icon('check', 14)} 定期备份 <code>data/library.db</code> 与 WAL 文件</li>
            </ul>
          </div>
          <div class="card card-pad settings-info-card">
            <div class="section-head compact">
              <div>
                <h3 class="section-title">${icon('settings', 18, 'title-icon')} 系统信息</h3>
                <p class="section-sub">当前运行环境与数据存储</p>
              </div>
            </div>
            <dl class="system-info-list">
              <div><dt>系统版本</dt><dd>墨卷 v${escapeHtml(system.version || '1.0.0')}</dd></div>
              <div><dt>运行环境</dt><dd>Node ${escapeHtml(system.node || '—')}</dd></div>
              <div><dt>数据存储</dt><dd>${escapeHtml(system.storage || 'SQLite')}</dd></div>
              <div><dt>应用时区</dt><dd>${escapeHtml(system.timezone || 'Asia/Shanghai')}</dd></div>
              <div><dt>当前模式</dt><dd><span class="badge ${isDemo ? 'badge-warning' : 'badge-success'}">${isDemo ? '演示模式' : '正式模式'}</span></dd></div>
            </dl>
            ${
              isDemo
                ? `<div class="alert-banner warning" style="margin-top:14px">${icon('alertTriangle', 16)}<div class="alert-content">当前数据库包含演示账号，登录页会显示演示账号入口。正式上线请使用全新数据库并以 <code>SEED_DEMO=false</code> 初始化。</div></div>`
                : ''
            }
          </div>
        </aside>
      </div>
    </div>`;
}

export async function mount(root, ctx) {
  root.innerHTML = `<div class="page settings-page"><div class="skeleton" style="height:160px;border-radius:20px;margin-bottom:22px"></div><div class="skeleton" style="height:480px;border-radius:20px"></div></div>`;
  let loadSeq = 0;
  let data = null;

  async function load() {
    const seq = ++loadSeq;
    try {
      const result = await api('/api/settings');
      if (seq !== loadSeq || !ctx.isActive()) return;
      data = result;
      root.innerHTML = settingsFormHtml(result);
    } catch (error) {
      if (seq !== loadSeq || !ctx.isActive()) return;
      root.innerHTML = `<div class="page settings-page"><div class="card">${emptyState({
        iconName: 'alertTriangle',
        title: '系统设置暂时没有加载出来',
        text: error.message || '请稍后重试',
        action: `<button type="button" class="btn btn-secondary" data-action="retry">${icon('refresh', 16)} 重新加载</button>`,
      })}</div></div>`;
    }
  }

  root.addEventListener('click', (event) => {
    if (event.target.closest('[data-action="retry"]') || event.target.closest('[data-action="reload-settings"]')) load();
  });

  root.addEventListener('submit', async (event) => {
    const form = event.target.closest('#settings-form');
    if (!form) return;
    event.preventDefault();
    const errorBox = form.querySelector('#settings-error');
    errorBox.classList.add('hidden');
    const value = (id) => form.querySelector(`#${id}`).value.trim();
    const numberValue = (id) => Number(value(id));
    const fineRaw = value('setting-fine');
    const fineYuanValue = Number(fineRaw);
    const payload = {
      libraryName: value('setting-libraryName'),
      subtitle: value('setting-subtitle'),
      contactEmail: value('setting-contactEmail'),
      contactPhone: value('setting-contactPhone'),
      loanDays: numberValue('setting-loanDays'),
      maxBorrow: numberValue('setting-maxBorrow'),
      maxRenews: numberValue('setting-maxRenews'),
      renewDays: numberValue('setting-renewDays'),
      finePerDayCents: Math.round(fineYuanValue * 100),
      reservationHoldDays: numberValue('setting-holdDays'),
      allowRegistration: form.querySelector('#setting-allowRegistration').checked,
    };
    const integerFields = [
      ['借期', payload.loanDays, 1, 365],
      ['最多可借册数', payload.maxBorrow, 1, 50],
      ['最大续借次数', payload.maxRenews, 0, 5],
      ['每次续借延长天数', payload.renewDays, 1, 180],
      ['预约保留天数', payload.reservationHoldDays, 1, 30],
    ];
    for (const [label, number, min, max] of integerFields) {
      if (!Number.isInteger(number) || number < min || number > max) {
        errorBox.querySelector('span').textContent = `${label}需为 ${min}–${max} 之间的整数`;
        errorBox.classList.remove('hidden');
        errorBox.scrollIntoView({ block: 'center', behavior: 'smooth' });
        return;
      }
    }
    if (fineRaw === '' || !Number.isFinite(fineYuanValue) || fineYuanValue < 0 || fineYuanValue > 100) {
      errorBox.querySelector('span').textContent = '逾期费需在 0–100 元之间';
      errorBox.classList.remove('hidden');
      return;
    }
    if (!payload.libraryName) {
      errorBox.querySelector('span').textContent = '请填写图书馆名称';
      errorBox.classList.remove('hidden');
      return;
    }
    const button = form.querySelector('#settings-submit');
    if (button.disabled) return;
    button.disabled = true;
    button.classList.add('is-loading');
    try {
      const result = await api('/api/settings', { method: 'PUT', body: payload });
      data = result.settings;
      ctx.updateSettings(result.settings);
      toast('系统设置已保存，新的借阅规则已立即生效', 'success');
    } catch (error) {
      errorBox.querySelector('span').textContent = error.message || '保存失败，请稍后重试';
      errorBox.classList.remove('hidden');
      errorBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } finally {
      button.disabled = false;
      button.classList.remove('is-loading');
    }
  });

  await load();
}
