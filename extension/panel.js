(() => {
  'use strict';
  if (globalThis.openNetdiskSpace) {
    globalThis.openNetdiskSpace();
    return;
  }

  const { SpaceScan, formatSize, normalizePath, bySize, parentPath, deleteFile } = globalThis.NetdiskSpace;
  const host = document.createElement('div');
  const shadow = host.attachShadow({ mode: 'closed' });
  const styles = new CSSStyleSheet();
  styles.replaceSync(`
    :host { all: initial; }
    *, *::before, *::after { box-sizing: border-box; }
    dialog { color: #172a36; background: #fcfdfd; border: 1px solid #cfdbdf; border-radius: 19px;
      box-shadow: 0 25px 95px #08192455; width: min(950px, calc(100vw - 24px)); max-width: none;
      max-height: calc(100dvh - 26px); padding: 0; font: 14px/1.5 Inter, system-ui, sans-serif; }
    dialog::backdrop { background: #0c233d65; }
    .body { padding: clamp(15px, 3vw, 28px); }
    header, form, nav, .switch, .actions, .summary { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    header { justify-content: space-between; margin-bottom: 18px; }
    h1 { font-size: 24px; letter-spacing: -.035em; margin: 0; }
    button, input { font: inherit; color: inherit; }
    button { cursor: pointer; border: 1px solid #d3dfe3; border-radius: 8px; background: #fff; padding: 6px 12px; }
    button:hover:not(:disabled) { background: #ecf3f5; }
    button:focus-visible, input:focus-visible { outline: 2px solid #1a8276; outline-offset: 2px; }
    button:disabled { opacity: .55; cursor: default; }
    button.primary { border-color: #125d53; background: #126457; color: white; font-weight: 650; }
    button.primary:hover:not(:disabled) { background: #0d5147; }
    [hidden] { display: none !important; }
    .close { width: 36px; height: 36px; padding: 0; font-size: 23px; line-height: 1; }
    form { padding-bottom: 8px; }
    input { min-width: 100px; flex: 1 1 190px; background: #fff; border: 1px solid #c8d8dd;
      border-radius: 8px; padding: 6px 10px; }
    #status { min-height: 1.6em; color: #45616d; margin: 0; overflow-wrap: anywhere; }
    #status[data-error] { color: #9b371d; }
    .overview { margin: 16px 0; padding: 14px 16px; border: 1px solid #d1e5df; border-radius: 12px; background: #eef7f3; }
    .summary { gap: 6px 15px; }
    .total { font-size: 24px; font-weight: 750; letter-spacing: -.04em; }
    .dim { color: #4e6671; }
    .strip { display: flex; height: 20px; gap: 2px; border-radius: 5px; overflow: hidden; margin-top: 10px; background: #ddebe6; }
    .strip button, .strip span { min-width: 0; border: 0; border-radius: 0; padding: 0; }
    .strip button:hover { filter: brightness(1.18); background: var(--segment); }
    .strip button:focus-visible { outline-offset: -2px; outline-color: white; }
    .strip > * { background: var(--segment); flex: var(--share) 1 0px; }
    nav { gap: 1px; overflow-wrap: anywhere; }
    .crumb, .copy, .folder { border: 0; padding: 3px 5px; background: transparent; }
    .crumb, .folder { font-weight: 650; color: #125e54; text-align: left; }
    .crumb[aria-current=page] { color: #172a36; }
    .viewbar { display: flex; justify-content: space-between; align-items: start; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
    .switch { gap: 3px; flex-wrap: nowrap; }
    .switch button[aria-pressed=true] { background: #def0e9; border-color: #a7c9bf; }
    .list { max-height: min(53vh, 490px); overflow: auto; border: 1px solid #d6e1e3; border-radius: 10px; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    th { position: sticky; top: 0; text-align: left; background: #eff4f5; z-index: 1; font-weight: 650; }
    th, td { padding: 8px 10px; border-bottom: 1px solid #e7eef0; }
    td { overflow-wrap: anywhere; }
    tr:last-child td { border-bottom: 0; }
    .size { width: 130px; text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .share { width: 24%; }
    .path { color: #516773; font-size: 12px; overflow-wrap: anywhere; }
    .delete { border: 0; padding: 3px 5px; background: transparent; color: #9b371d; white-space: nowrap; font-size: 12px; }
    .copy, .rowOpen { color: #45616d; white-space: nowrap; font-size: 12px; }
    .open { color: #125e54; font-size: 12px; white-space: nowrap; margin-left: auto; }
    .meter { width: 100%; display: block; height: 7px; margin-top: 3px; border-radius: 8px; overflow: hidden; background: #e8f0ee; }
    .meter span { display: block; width: var(--width); height: 100%; background: #48a99a; }
    .meter[data-incomplete] span { background: repeating-linear-gradient(135deg, #48a99a 0 3px, #a3d9cd 3px 6px); }
    .empty { color: #526a76; padding: 20px; text-align: center; }
    .footer { padding-top: 8px; }
    @media (max-width: 600px) { .share { width: 20%; } .size { width: 91px; } th, td { padding: 5px; } }
  `);
  shadow.adoptedStyleSheets = [styles];
  shadow.innerHTML = `
    <dialog aria-labelledby="title">
      <div class="body">
        <header>
          <h1 id="title">百度网盘空间分析</h1>
          <button class="close" id="close" type="button" aria-label="关闭">×</button>
        </header>
        <form id="form">
          <label for="path">扫描路径</label>
          <input id="path" spellcheck="false" autocomplete="off" value="/" placeholder="/我的视频">
          <button id="start" class="primary" type="submit">开始扫描</button>
          <button id="stop" type="button" hidden>暂停</button>
          <button id="resume" type="button" hidden>继续扫描</button>
        </form>
        <p id="status" role="status">从根目录 / 开始，或输入一个网盘目录。</p>
        <section id="results" hidden aria-label="扫描结果">
          <div class="overview">
            <div class="summary"><span class="total" id="size"></span><span class="dim" id="counts"></span></div>
            <div id="strip" class="strip" aria-label="当前目录空间分布" hidden></div>
          </div>
          <div class="viewbar">
            <nav id="breadcrumbs" aria-label="目录路径"></nav>
            <a class="open" id="openFolder" target="_blank" rel="noopener noreferrer">在网盘打开 ↗</a>
            <div class="switch" aria-label="查看方式">
              <button id="children" aria-pressed="true" type="button">当前层</button>
              <button id="big" aria-pressed="false" type="button">大文件</button>
            </div>
          </div>
          <div class="list" id="list" tabindex="0" aria-label="按大小排序">
            <table>
              <thead><tr><th scope="col">名称</th><th scope="col" class="size">大小 ↓</th><th scope="col" class="share">占当前目录</th></tr></thead>
              <tbody id="rows"></tbody>
            </table>
            <div id="empty" class="empty" hidden></div>
          </div>
          <div class="footer actions" id="footer">
            <button id="more" type="button" hidden>再显示 100 项</button>
            <span id="visibleCount" class="dim"></span>
            <span id="notice" class="dim" role="status"></span>
          </div>
        </section>
      </div>
    </dialog>`;
  (document.body || document.documentElement).append(host);

  const $ = (id) => shadow.getElementById(id);
  const dialog = shadow.querySelector('dialog');
  const palette = ['#14695c', '#3479ae', '#6e50a4', '#b07634', '#3e9899', '#b35e79', '#2c8392', '#71843d'];
  const number = new Intl.NumberFormat('zh-CN');
  let scan = null;
  let deleting = false;
  let deleteNotice = null;
  let current = null;
  let biggest = false;
  let limit = 100;
  let drawTimer = null;
  let noticeTimer = null;

  function open() {
    if (!dialog.open) dialog.showModal();
  }

  globalThis.openNetdiskSpace = open;
  $('close').onclick = () => dialog.close();
  dialog.addEventListener('close', () => scan?.stop());
  $('form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (scan?.controller || deleting) return;
    try {
      $('path').value = normalizePath($('path').value);
    } catch (error) {
      setStatus(error.message, true);
      return;
    }
    deleteNotice = null;
    scan = new SpaceScan($('path').value);
    biggest = false;
    navigate(scan.root);
    scan.run(scheduleDraw);
    draw();
  });
  $('stop').onclick = () => scan?.stop();
  $('resume').onclick = () => {
    if (deleting) return;
    scan?.run(scheduleDraw);
    draw();
  };
  $('children').onclick = () => changeView(false);
  $('big').onclick = () => changeView(true);
  $('more').onclick = () => {
    limit += 100;
    draw();
  };

  function navigate(folder) {
    current = folder;
    limit = 100;
    $('list').scrollTop = 0;
    draw();
  }

  function changeView(value) {
    biggest = value;
    navigate(current);
  }

  function makeButton(text, className, handler) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.className = className;
    button.addEventListener('click', handler);
    return button;
  }

  function setStatus(text, error) {
    if ($('status').textContent !== text) $('status').textContent = text;
    $('status').toggleAttribute('data-error', error);
  }

  async function copyPath(path) {
    try {
      await navigator.clipboard.writeText(path);
      $('notice').textContent = '已复制网盘路径';
    } catch {
      $('notice').textContent = '当前浏览器未允许复制。';
    }
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { $('notice').textContent = ''; }, 2500);
  }

  function scheduleDraw() {
    if (!scan.controller) {
      draw();
    } else if (drawTimer === null) {
      drawTimer = setTimeout(draw, 350);
    }
  }

  function listBigFiles(folder) {
    const files = [];
    const pending = [folder];
    while (pending.length) {
      for (const item of pending.pop().children.values()) {
        if (item.folder) pending.push(item);
        else files.push(item);
      }
    }
    return files.sort(bySize);
  }

  function renderCrumbs() {
    const ancestors = [];
    for (let folder = current; folder; folder = folder.parent) ancestors.push(folder);
    const crumbs = [];
    for (const folder of ancestors.reverse()) {
      if (crumbs.length) crumbs.push(document.createTextNode(' › '));
      const button = makeButton(folder.parent ? folder.name : folder.path, 'crumb', () => navigate(folder));
      if (folder === current) button.setAttribute('aria-current', 'page');
      crumbs.push(button);
    }
    $('breadcrumbs').replaceChildren(...crumbs);
    $('openFolder').href = diskFolderURL(current.path);
  }

  function renderStrip(children) {
    const items = children.slice(0, palette.length).filter((item) => item.bytes > 0);
    const rest = current.bytes - items.reduce((sum, item) => sum + item.bytes, 0);
    const segments = items.map((item, index) => {
      const segment = item.folder ? makeButton('', '', () => navigate(item)) : document.createElement('span');
      segment.title = `${item.name} · ${formatSize(item.bytes)}`;
      segment.setAttribute('aria-label', segment.title);
      segment.style.setProperty('--segment', palette[index]);
      segment.style.setProperty('--share', item.bytes / current.bytes);
      return segment;
    });
    if (rest > 0) {
      const other = document.createElement('span');
      other.title = `其他 · ${formatSize(rest)}`;
      other.style.setProperty('--segment', '#77909a');
      other.style.setProperty('--share', rest / current.bytes);
      segments.push(other);
    }
    $('strip').replaceChildren(...segments);
    $('strip').hidden = !segments.length;
  }

  function diskFolderURL(path) {
    return `https://pan.baidu.com/disk/main#/index?category=all&path=${encodeURIComponent(path)}`;
  }

  async function confirmDelete(item, event) {
    if (!event.isTrusted || deleting || scan.controller || scan.root.unfinished) return;
    if (!window.confirm(`删除这个文件？\n\n${item.path}\n大小：${formatSize(item.bytes)}`)) return;
    deleting = true;
    deleteNotice = { text: `正在删除 ${item.path}…`, error: false };
    draw();
    try {
      await deleteFile(item);
      scan.removeFile(item);
      deleteNotice = { text: `已删除 ${item.path}，占用统计已更新。`, error: false };
    } catch (error) {
      deleteNotice = { text: `删除未确认：${error.message}`, error: true };
    } finally {
      deleting = false;
      draw();
    }
  }

  function makeRow(item) {
    const targetFolder = item.folder ? item.path : parentPath(item.path);
    const row = document.createElement('tr');
    const name = row.insertCell();
    const size = row.insertCell();
    const share = row.insertCell();
    const label = item.folder ? makeButton(`${item.name} ›`, 'folder', () => navigate(item)) : document.createTextNode(item.name);
    name.title = item.path;
    name.append(label, ' ', makeButton('复制路径', 'copy', () => copyPath(item.path)));
    const openLink = document.createElement('a');
    openLink.className = 'rowOpen';
    openLink.href = diskFolderURL(targetFolder);
    openLink.target = '_blank';
    openLink.rel = 'noopener noreferrer';
    openLink.textContent = item.folder ? '打开目录 ↗' : '打开上级目录 ↗';
    openLink.setAttribute('aria-label', `在新标签页打开网盘目录 ${targetFolder}`);
    name.append(' ', openLink);
    if (!item.folder) {
      const deleteButton = makeButton('删除', 'delete', (event) => confirmDelete(item, event));
      deleteButton.disabled = deleting || Boolean(scan.root.unfinished) || !item.id;
      deleteButton.title = !item.id ? '网盘未返回文件标识' : scan.root.unfinished ? '扫描完成后可删除' : '';
      deleteButton.setAttribute('aria-label', `删除文件 ${item.path}`);
      name.append(' ', deleteButton);
    }
    if (biggest) {
      const path = document.createElement('div');
      path.className = 'path';
      path.textContent = targetFolder;
      name.append(path);
    }
    size.className = 'size';
    size.textContent = `${item.unfinished ? '≥ ' : ''}${formatSize(item.bytes)}`;
    size.title = `${number.format(item.bytes)} B${item.unfinished ? '（已统计）' : ''}`;
    const ratio = current.bytes ? item.bytes / current.bytes : 0;
    const percent = ratio > 0 && ratio < .001 ? '<0.1%' : `${(ratio * 100).toFixed(1)}%`;
    share.textContent = percent;
    const meter = document.createElement('span');
    meter.className = 'meter';
    meter.setAttribute('aria-hidden', 'true');
    meter.toggleAttribute('data-incomplete', Boolean(item.unfinished));
    const fill = document.createElement('span');
    fill.style.setProperty('--width', `${Math.min(100, ratio * 100)}%`);
    meter.append(fill);
    share.append(meter);
    return row;
  }

  function draw() {
    clearTimeout(drawTimer);
    drawTimer = null;
    if (!scan) return;
    const running = Boolean(scan.controller);
    const remaining = scan.root.unfinished;
    const failed = scan.failed.size;
    const progress = `已扫完 ${number.format(scan.scanned)} 个目录 · 待统计 ${number.format(remaining)} 个`;
    $('path').disabled = running || deleting;
    $('start').disabled = running || deleting;
    $('start').textContent = running ? '扫描中' : '重新扫描';
    $('stop').hidden = !running;
    $('resume').hidden = running || !remaining;
    $('resume').textContent = failed && failed === remaining ? '重试失败目录' : '继续扫描';
    if (deleteNotice) setStatus(deleteNotice.text, deleteNotice.error);
    else if (running) setStatus(scan.activePath ? `${progress} · 正在读取 ${scan.activePath}` : progress, false);
    else if (scan.error) setStatus(`${scan.error} ${progress}`, true);
    else if (failed) {
      const first = scan.failed.values().next().value;
      setStatus(`${progress} · ${number.format(failed)} 个目录读取失败。${first.path} · ${first.error}`, true);
    } else if (remaining) setStatus(`已暂停 · ${progress}`, false);
    else setStatus(`扫描完成 · 已扫完 ${number.format(scan.scanned)} 个目录`, false);
    $('results').hidden = false;
    $('size').textContent = `${current.unfinished ? '≥ ' : ''}${formatSize(current.bytes)}`;
    $('counts').textContent = `${number.format(current.folders)} 个子目录 · ${number.format(current.files)} 个文件${current.unfinished ? ' · 按已扫描数据统计' : ''}`;
    $('children').setAttribute('aria-pressed', String(!biggest));
    $('big').setAttribute('aria-pressed', String(biggest));
    renderCrumbs();
    const children = [...current.children.values()].sort(bySize);
    renderStrip(children);
    const items = biggest ? listBigFiles(current) : children;
    $('rows').replaceChildren(...items.slice(0, limit).map(makeRow));
    $('empty').hidden = items.length > 0;
    $('empty').textContent = current.error || (current.unfinished ? '此目录还没有可显示的扫描结果。' : biggest ? '目录中没有文件。' : '空目录');
    $('more').hidden = items.length <= limit;
    $('visibleCount').textContent = items.length > limit ? `显示 ${number.format(limit)} / ${number.format(items.length)} 项` : '';
  }

  open();
})();
