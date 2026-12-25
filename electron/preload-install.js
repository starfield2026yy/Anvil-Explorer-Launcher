// 安装 / 卸载向导的 preload：只开这么几个口子，不碰启动器那套 API
const { contextBridge, ipcRenderer } = require('electron');

function clean(fn) {
  return async (...args) => {
    try { return await fn(...args); } catch (e) {
      const m = String(e && e.message ? e.message : e);
      throw new Error(m.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, ''));
    }
  };
}

contextBridge.exposeInMainWorld('wiz', {
  info: clean(() => ipcRenderer.invoke('setup:info')),
  pickDir: clean(() => ipcRenderer.invoke('setup:pickDir')),
  pickDataDir: clean((cur) => ipcRenderer.invoke('setup:pickDataDir', cur)),
  install: clean((payload) => ipcRenderer.invoke('setup:start', payload)),
  launch: clean((exe) => ipcRenderer.invoke('setup:launch', exe)),
  // 装完自动启动：先关向导窗口，再拉起启动器
  launchThenQuit: clean((exe, dataRoot) => ipcRenderer.invoke('setup:launchThenQuit', exe, dataRoot)),
  uninfo: clean(() => ipcRenderer.invoke('unsetup:info')),
  uninstall: clean((payload) => ipcRenderer.invoke('unsetup:start', payload)),
  quit: clean(() => ipcRenderer.invoke('setup:quit')),
  minimize: () => ipcRenderer.send('setup:minimize'),
  onProgress: (cb) => {
    const fn = (e, d) => cb(d);
    ipcRenderer.on('setup:progress', fn);
    return () => { try { ipcRenderer.removeListener('setup:progress', fn); } catch {} };
  },
});
