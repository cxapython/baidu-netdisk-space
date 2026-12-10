const NETDISK_ORIGIN = 'https://pan.baidu.com';

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;
  const url = tab.url ? new URL(tab.url) : null;
  if (url?.origin !== NETDISK_ORIGIN || !/^\/disk(?:\/|$)/.test(url.pathname)) {
    await chrome.tabs.create({ url: `${NETDISK_ORIGIN}/disk/main` });
    return;
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['extension/scan.js', 'extension/panel.js'],
    });
  } catch (error) {
    console.error('无法打开空间分析面板', error);
  }
});
