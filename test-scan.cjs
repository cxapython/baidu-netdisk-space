const assert = require('node:assert/strict');
require('./extension/scan.js');
const { SpaceScan, normalizePath, formatSize } = globalThis.NetdiskSpace;
const dir = (path) => ({ path, isdir: 1 });
const file = (path, size) => ({ path, size, isdir: 0 });
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
(async () => {
  let fail = true;
  const seen = [];
  const fixtures = {
    '/:1': [dir('/视频'), dir('/空'), ...Array.from({ length: 98 }, (_, i) => file(`/file-${i}`, 10))],
    '/:2': [file('/第二页', 100)],
    '/视频:1': [dir('/视频/归档'), file('/视频/电影', 4096)],
    '/视频/归档:1': [file('/视频/归档/录像', '5000')],
    '/空:1': [],
  };
  const scan = new SpaceScan('/', { requestInterval: 0, getPage: async (path, page) => {
    seen.push(`${path}:${page}`);
    if (fail && path === '/视频/归档') throw new Error('暂时失败');
    assert.ok(fixtures[`${path}:${page}`]);
    return fixtures[`${path}:${page}`];
  } });
  await scan.run();
  assert.equal(scan.root.bytes, 5176);
  assert.equal(scan.root.unfinished, 1);
  assert.equal(scan.failed.size, 1);
  fail = false;
  await scan.run();
  assert.equal(scan.root.bytes, 10176);
  assert.equal(scan.root.children.get('/视频').bytes, 9096);
  assert.equal(scan.root.files, 101);
  assert.equal(scan.root.folders, 3);
  assert.equal(scan.root.unfinished, 0);
  assert.equal(scan.scanned, 4);
  assert.equal(seen.filter(key => key === '/:1').length, 1);
  const interrupted = new SpaceScan('/', { requestInterval: 100, getPage: async (path, page) => fixtures[`${path}:${page}`] });
  await interrupted.run(() => { if (interrupted.root.nextPage === 2) interrupted.stop(); });
  assert.equal(interrupted.root.bytes, 980);
  assert.equal(interrupted.root.unfinished, 3);
  await interrupted.run();
  assert.equal(interrupted.root.bytes, scan.root.bytes);
  assert.equal(interrupted.root.unfinished, 0);
  assert.equal(normalizePath(' /视频//归档/ '), '/视频/归档');
  assert.throws(() => normalizePath('/x/..'));
  assert.equal(formatSize(5000), '4.88 KiB');
  console.log('通过：120 条文件/目录、多页目录、中文路径、嵌套汇总、空目录、失败重试、暂停续扫且不重复计数。');
})().catch(error => { console.error(error); process.exitCode = 1; });
