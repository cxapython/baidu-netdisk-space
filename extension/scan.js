(() => {
  'use strict';
  if (globalThis.NetdiskSpace) return;

  const PAGE_SIZE = 100;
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
    const url = new URL('/api/list', 'https://pan.baidu.com');
    url.search = new URLSearchParams({
      dir: path, page, num: PAGE_SIZE, order: 'name', desc: 0, showempty: 0,
      web: 1, channel: 'chunlei', app_id: 250528, clienttype: 0,
    });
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
    return { path, name, folder: false, bytes };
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

  globalThis.NetdiskSpace = { SpaceScan, bySize, formatSize, normalizePath };
})();
