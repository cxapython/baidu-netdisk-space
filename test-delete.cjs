const assert = require('node:assert/strict');
const { test } = require('node:test');
require('./extension/scan.js');
const { SpaceScan, deleteFile } = globalThis.NetdiskSpace;

const path = '/素材/#测试 +.mp4';
const entry = { path, fs_id: 12345, size: 4096, isdir: 0 };
const item = { path, id: '12345', bytes: 4096, folder: false };

function simulate(entries, reply) {
  const calls = [];
  let page = 0;
  return {
    calls,
    getPage: async (parent) => {
      assert.equal(parent, '/素材');
      return entries[page++];
    },
    request: async (url, body) => {
      calls.push(url.pathname);
      assert.equal(url.origin, 'https://pan.baidu.com');
      if (url.pathname === '/api/gettemplatevariable') return { result: { bdstoken: 'fixture-value' } };
      assert.equal(url.pathname, '/api/filemanager');
      assert.equal(url.searchParams.get('opera'), 'delete');
      assert.deepEqual(JSON.parse(body.get('filelist')), [{ path, fs_id: 12345 }]);
      return reply;
    },
  };
}

test('only deletes the selected file and updates all ancestor totals once', async () => {
  const scan = new SpaceScan('/', { requestInterval: 0, getPage: async (dir) => (
    dir === '/' ? [{ path: '/素材', isdir: 1 }] : [entry]
  ) });
  await scan.run();
  const folder = scan.root.children.get('/素材');
  const file = folder.children.get(path);
  await deleteFile(file, simulate([[entry]], { errno: 0, info: [{ errno: 0 }] }));
  assert.equal(scan.removeFile(file), true);
  assert.equal(scan.removeFile(file), false);
  assert.equal(folder.children.size, 0);
  assert.equal(folder.bytes, 0);
  assert.equal(scan.root.bytes, 0);
  assert.equal(scan.root.files, 0);
  assert.equal(scan.root.folders, 1);
});

test('does not send delete for a folder, changed file or missing stable ID', async () => {
  for (const [target, current] of [
    [{ ...item, folder: true }, entry],
    [{ ...item, id: null }, entry],
    [item, { ...entry, isdir: 1 }],
    [item, { ...entry, fs_id: 23456 }],
    [item, { ...entry, size: entry.size + 1 }],
  ]) {
    const mock = simulate([[current]]);
    await assert.rejects(deleteFile(target, mock));
    assert.ok(!mock.calls.includes('/api/filemanager'));
  }
});

test('checks the parent listing when the response lacks a per-file result', async () => {
  await deleteFile(item, simulate([[entry], []], { errno: 0 }));
  await assert.rejects(deleteFile(item, simulate([[entry], [entry]], { errno: 0 })), /未确认/);
  await assert.rejects(deleteFile(item, simulate([[entry]], { errno: 0, info: [{ errno: -7 }] })), /未删除/);
});
