export class ApiError extends Error {
  constructor(message, status = 0, payload = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

const SILENT_AUTH_PATHS = ['/api/auth/login', '/api/auth/register', '/api/auth/me'];

function isSilentAuthPath(path) {
  return SILENT_AUTH_PATHS.some((prefix) => path.startsWith(prefix));
}

function notifyUnauthorized() {
  window.dispatchEvent(new CustomEvent('mj:unauthorized'));
}

export async function api(path, { method = 'GET', body, headers = {}, silent401 = false } = {}) {
  const init = {
    method,
    credentials: 'same-origin',
    headers: { Accept: 'application/json', ...headers },
  };
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError('网络连接失败，请检查网络后重试', 0, null);
  }
  let data = null;
  const text = await response.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    if (response.status === 401 && !silent401 && !isSilentAuthPath(path)) notifyUnauthorized();
    throw new ApiError(data?.error?.message || `请求失败（${response.status}）`, response.status, data);
  }
  return data;
}

export async function downloadFile(path, fallbackName = 'download.csv') {
  let response;
  try {
    response = await fetch(path, { credentials: 'same-origin' });
  } catch {
    throw new ApiError('网络连接失败，请检查网络后重试', 0, null);
  }
  if (!response.ok) {
    if (response.status === 401) notifyUnauthorized();
    let message = `下载失败（${response.status}）`;
    try {
      const data = await response.json();
      if (data?.error?.message) message = data.error.message;
    } catch {
      // ignore parse errors
    }
    throw new ApiError(message, response.status, null);
  }
  const blob = await response.blob();
  let filename = fallbackName;
  const disposition = response.headers.get('content-disposition') || '';
  const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match) {
    try {
      filename = decodeURIComponent(utf8Match[1]);
    } catch {
      filename = fallbackName;
    }
  } else {
    const plainMatch = disposition.match(/filename="?([^";]+)"?/i);
    if (plainMatch) filename = plainMatch[1];
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function withQuery(path, params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `${path}?${query}` : path;
}
