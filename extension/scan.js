(() => {
  'use strict';
  if (globalThis.NetdiskSpace) return;

  const PAGE_SIZE = 100;
  const WEB_PARAMS = { web: '1', channel: 'chunlei', app_id: '250528', clienttype: '0' };

  const fileId = (value) => ((typeof value === 'string' && /^[1-9]\d*$/.test(value)) ||
    (Number.isSafeInteger(value) && value > 0)) ? String(value) : null;
  const parentPath = (path) => path.slice(0, path.lastIndexOf('/')) || '/';
  const apiURL = (endpoint, params) => {
    const url = new URL(endpoint, 'https://pan.baidu.com');
    url.search = new URLSearchParams({ ...WEB_PARAMS, ...params });
    return url;
  };
  const compareNames = new Intl.Collator('zh-Hans', { numeric: true }).compare;
  const bySize = (a, b) => b.bytes - a.bytes || compareNames(a.name, b.name);

  function formatSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    const units = ['KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
    let value = bytes / 1024;
    let i = 0;
    while (value >= 1024 && i < units.length - 1) {
      value /= 1024;
      i++;
    }
    return `${value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })} ${units[i]}`;
  }

  function normalizePath(input) {
    const raw = input.trim();
    const parts = raw.split('/').filter(Boolean);
    if ((raw && !raw.startsWith('/')) || parts.some((p) => p === '.' || p === '..')) {
      throw new Error('请输入以 / 开头的网盘路径，例如 /我的视频。');
    }
    return `/${parts.join('/')}`;
  }

  function makeFolder(path, parent = null) {
    return {
      name: path.split('/').at(-1) || '/', path, parent, folder: true,
      children: new Map(), bytes: 0, files: 0, folders: 0, unfinished: 1,
      nextPage: 1, error: null,
    };
  }

  class ListError extends Error {
    constructor(message, { stop = false, retry = false } = {}) {
      super(message);
      this.stop = stop;
      this.retry = retry;
    }
  }

  async function listPage(path, page, signal) {
    const url = apiURL('/api/list', { dir: path, page, num: PAGE_SIZE, order: 'name', desc: 0, showempty: 0 });
    let response;
    try {
      response = await fetch(url, {
        credentials: 'same-origin', redirect: 'error', cache: 'no-store',
        signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
      });
    } catch (error) {
      signal.throwIfAborted();
      throw new ListError('目录请求超时或连接失败。', { retry: true, stop: true });
    }
    if (response.status === 401 || response.status === 403) {
      throw new ListError('网盘拒绝了请求，请确认网页已登录。', { stop: true });
    }
    if (response.status === 429) {
      throw new ListError('网盘请求过于频繁，请稍后继续。', { stop: true });
    }
    if (!response.ok) {
      throw new ListError(`网盘返回 HTTP ${response.status}。`, {
        retry: response.status >= 500, stop: response.status >= 500,
      });
    }
    let data;
    try {
      data = await response.json();
    } catch (error) {
      signal.throwIfAborted();
      throw new ListError('目录接口没有返回 JSON，请确认网页仍可正常查看文件。', { stop: true });
    }
    const code = Number(data?.errno);
    if (code === -6) throw new ListError('请先登录百度网盘，再返回面板继续。', { stop: true });
    if (code === 31034) throw new ListError('网盘请求过于频繁，请稍后继续。', { stop: true });
    if (code === -19) throw new ListError('网盘要求验证，请在网页完成验证后继续。', { stop: true });
    if ((data?.errno !== 0 && data?.errno !== '0') || !Array.isArray(data?.list)) {
      throw new ListError(`网盘返回目录错误（${data?.errno ?? '未知'}）。`);
    }
    return data.list;
  }

  function delay(ms, signal) {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', abort);
        resolve();
      }, ms);
      function abort() {
        clearTimeout(timer);
        reject(signal.reason);
      }
      signal.addEventListener('abort', abort, { once: true });
    });
  }

  function updateTotals(folder, delta) {
    for (let dir = folder; dir; dir = dir.parent) {
      dir.bytes += delta.bytes || 0;
      dir.files += delta.files || 0;
      dir.folders += delta.folders || 0;
      dir.unfinished += delta.unfinished || 0;
    }
  }

  function readEntry(folder, item) {
    const path = item?.path;
    const prefix = folder.path === '/' ? '/' : `${folder.path}/`;
    const name = typeof path === 'string' && path.startsWith(prefix) ? path.slice(prefix.length) : '';
    const kind = String(item?.isdir);
    if (!name || name.includes('/') || !['0', '1'].includes(kind)) {
      throw new ListError('目录条目格式异常，已保留此前的统计。');
    }
    if (kind === '1') return { path, name, folder: true };
    const bytes = Number(item.size);
    if (!['string', 'number'].includes(typeof item.size) || item.size === '' ||
        !Number.isSafeInteger(bytes) || bytes < 0) {
      throw new ListError('文件大小缺失或格式异常，已保留此前的统计。');
    }
    return { path, name, folder: false, bytes, id: fileId(item.fs_id), parent: folder };
  }

  async function readDeleteResponse(url, body) {
    const response = await fetch(url, {
      method: body ? 'POST' : 'GET', body, credentials: 'same-origin',
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error(`百度网盘返回 HTTP ${response.status}。`);
    const data = await response.json();
    const code = String(data?.errno);
    if (code === '-6') throw new Error('登录已失效，请重新登录百度网盘。');
    if (code === '-19' || code === '132') throw new Error('百度网盘要求验证，请在网盘网页完成验证。');
    if (code !== '0') throw new Error(`百度网盘返回错误（${data?.errno ?? '未知'}）。`);
    return data;
  }

  async function deleteFile(item, { getPage = listPage, request = readDeleteResponse } = {}) {
    if (item?.folder !== false || !fileId(item.id) || typeof item.path !== 'string' ||
        !/^\/(?:[^/]+\/)*[^/]+$/.test(item.path) ||
        item.path.split('/').some((part) => part === '.' || part === '..')) {
      throw new Error('无法确认这是可删除的单个文件，请在百度网盘中检查。');
    }
    const parent = parentPath(item.path);
    const tokenReply = await request(apiURL('/api/gettemplatevariable', { fields: '["bdstoken"]' }));
    const token = tokenReply?.result?.bdstoken;
    if (typeof token !== 'string' || !token) throw new Error('无法获取网盘操作凭证，请刷新网盘网页后重试。');

    async function findEntry() {
      const signal = AbortSignal.timeout(60000);
      for (let page = 1; ; page++) {
        const entries = await getPage(parent, page, signal);
        const found = entries.find((entry) => entry?.path === item.path);
        if (found || entries.length < PAGE_SIZE) return found;
        await delay(180, signal);
      }
    }
    const found = await findEntry();
    if (String(found?.isdir) !== '0' || fileId(found?.fs_id) !== item.id || Number(found?.size) !== item.bytes) {
      throw new Error('文件已变化、已不存在或同名项为文件夹，未执行删除。请重新扫描。');
    }

    let result;
    try {
      result = await request(apiURL('/api/filemanager', { opera: 'delete', async: '0', bdstoken: token }),
        new URLSearchParams({
          filelist: JSON.stringify([{ path: item.path, fs_id: found.fs_id }]),
        }));
    } catch (error) {
      if (error instanceof TypeError || error instanceof SyntaxError || error?.name === 'TimeoutError') {
        throw new Error('未收到删除结果，请先在网盘中核对文件状态。');
      }
      throw error;
    }
    const info = result?.info ?? result?.list;
    const fileCode = info?.[0]?.errno ?? info?.[0]?.error_code;
    if (fileCode != null && String(fileCode) !== '0') {
      throw new Error(`百度网盘未删除该文件（${fileCode}）。`);
    }
    if (!result?.taskid && info?.length === 1 && String(fileCode) === '0') return;
    if (result?.taskid) await delay(1200, AbortSignal.timeout(3000));
    try {
      if (!await findEntry()) return;
    } catch {
      // If the readback fails, keep the original statistics until the result is known.
    }
    throw new Error('百度网盘未确认该文件删除成功，请在网盘中核对文件状态。');
  }

  class SpaceScan {
    constructor(path, { getPage = listPage, requestInterval = 180 } = {}) {
      this.root = makeFolder(path);
      this.queue = [this.root];
      this.cursor = 0;
      this.failed = new Map();
      this.scanned = 0;
      this.activePath = null;
      this.error = null;
      this.controller = null;
      this.getPage = getPage;
      this.requestInterval = requestInterval;
    }

    removeFile(item) {
      if (this.controller || this.root.unfinished || item?.folder !== false ||
          item.parent?.children.get(item.path) !== item) return false;
      item.parent.children.delete(item.path);
      updateTotals(item.parent, { bytes: -item.bytes, files: -1 });
      return true;
    }

    stop() {
      this.controller?.abort();
    }

    async request(folder, signal) {
      for (let attempt = 0; ; attempt++) {
        try {
          return await this.getPage(folder.path, folder.nextPage, signal);
        } catch (error) {
          signal.throwIfAborted();
          if (!error.retry || attempt >= 2) throw error;
          await delay(900 * 2 ** attempt, signal);
        }
      }
    }

    async run(onUpdate = () => {}) {
      if (this.controller) return;
      this.controller = new AbortController();
      const { signal } = this.controller;
      this.error = null;
      if (this.cursor === this.queue.length && this.failed.size) {
        this.queue = [...this.failed.values()];
        this.cursor = 0;
      }
      onUpdate();
      try {
        while (this.cursor < this.queue.length) {
          const folder = this.queue[this.cursor];
          this.activePath = folder.path;
          onUpdate();
          try {
            const page = await this.request(folder, signal);
            signal.throwIfAborted();
            if (page.length) {
              const entries = new Map();
              for (const item of page) {
                const entry = readEntry(folder, item);
                if (!folder.children.has(entry.path)) entries.set(entry.path, entry);
              }
              if (!entries.size) throw new ListError('网盘返回了重复页，目录尚未统计完整。');
              for (const entry of entries.values()) {
                if (entry.folder) {
                  const child = makeFolder(entry.path, folder);
                  folder.children.set(entry.path, child);
                  this.queue.push(child);
                  updateTotals(folder, { folders: 1, unfinished: 1 });
                } else {
                  folder.children.set(entry.path, entry);
                  updateTotals(folder, { files: 1, bytes: entry.bytes });
                }
              }
            }
            if (page.length < PAGE_SIZE) {
              this.scanned++;
              this.cursor++;
              this.failed.delete(folder.path);
              folder.error = null;
              updateTotals(folder, { unfinished: -1 });
            } else {
              folder.nextPage++;
            }
          } catch (error) {
            if (signal.aborted) break;
            if (error.stop) {
              this.error = error.message;
              break;
            }
            folder.error = error.message;
            this.failed.set(folder.path, folder);
            this.cursor++;
          }
          onUpdate();
          if (this.cursor < this.queue.length) await delay(this.requestInterval, signal);
        }
      } catch (error) {
        if (!signal.aborted) this.error = error.message;
      } finally {
        this.controller = null;
        this.activePath = null;
        if (this.cursor === this.queue.length) {
          this.queue = [];
          this.cursor = 0;
        }
        onUpdate();
      }
    }
  }

  globalThis.NetdiskSpace = { SpaceScan, bySize, formatSize, normalizePath, parentPath, deleteFile };
})();
