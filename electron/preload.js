// 预加载：把主进程能力收敛成一个受控 API
const { contextBridge, ipcRenderer } = require('electron');

// Electron 会在 IPC 抛错前面加一句 "Error invoking remote method 'xxx': Error: ..."，
// 界面上直接显示会像程序员话。这里统一剥掉，只留我们自己写的人话。
function invokeClean(channel, ...args) {
  return ipcRenderer.invoke(channel, ...args).catch((e) => {
    if (e && typeof e.message === 'string') {
      e.message = e.message.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '');
    }
    throw e;
  });
}

const api = {
  bootstrap: () => invokeClean('app:bootstrap'),
  minimize: () => ipcRenderer.send('window:minimize'),
  close: () => ipcRenderer.send('window:close'),

  getConfig: (key) => invokeClean('config:get', key),
  setConfig: (key, value) => invokeClean('config:set', key, value),

  pickImage: (kind) => invokeClean('dialog:pickImage', kind),
  mediaDataUrl: (p) => invokeClean('media:dataUrl', p),

  addOfflineAccount: (name) => invokeClean('accounts:addOffline', name),
  removeAccount: (id) => invokeClean('accounts:remove', id),
  selectAccount: (id) => invokeClean('accounts:select', id),
  updateAccount: (id, patch) => invokeClean('accounts:update', id, patch),

  listVersions: (force) => invokeClean('versions:list', force),
  installVanilla: (payload) => invokeClean('install:vanilla', payload),

  listInstances: () => invokeClean('instances:list'),
  renameInstance: (id, name) => invokeClean('instances:rename', id, name),
  deleteInstance: (id) => invokeClean('instances:delete', id),

  detectJava: () => invokeClean('java:detect'),
  pickJava: () => invokeClean('java:pick'),
  autoJava: (major) => invokeClean('java:auto', major),
  javaList: () => invokeClean('java:list'),
  javaInstall: (major) => invokeClean('java:install', major),
  importJava: () => invokeClean('java:import'),
  selectJava: (p) => invokeClean('java:select', p),
  setInstanceJava: (id, p) => invokeClean('instance:setJava', { id, path: p }),
  dataInfo: () => invokeClean('data:info'),
  dataMigrate: (target) => invokeClean('data:migrate', target),
  pickDir: () => invokeClean('dialog:pickDir'),

  launch: (instanceId) => invokeClean('launch:start', instanceId),
  launchState: () => invokeClean('launch:state'),


  // 微软正版登录
  msLoginStart: () => invokeClean('accounts:msStart'),
  msLoginPoll: () => invokeClean('accounts:msPoll'),
  msRefresh: (id) => invokeClean('accounts:msRefresh', id),
  applySkin: (id, srcPath, variant) => invokeClean('accounts:applySkin', id, srcPath, variant),
  saveSkin: (dataUrl) => invokeClean('skin:save', dataUrl),

  // 皮肤库：历史皮肤抽屉
  skinlibList: () => invokeClean('skinlib:list'),
  skinlibAdd: () => invokeClean('skinlib:add'),
  skinlibAdopt: (payload) => invokeClean('skinlib:adopt', payload),
  skinlibSetSlim: (file, slim) => invokeClean('skinlib:setSlim', { file, slim }),
  skinDiag: () => invokeClean('skin:diag'),
  imeRestore: () => invokeClean('ime:restore'),
  imeState: () => invokeClean('ime:state'),
  imeApply: () => invokeClean('ime:apply'),
  skinPack: () => invokeClean('skin:pack'),
  openUrl: (url) => invokeClean('app:openUrl', url),

  // 模组加载器
  loaderVersions: (payload) => invokeClean('loaders:versions', payload),
  installLoader: (payload) => invokeClean('loaders:install', payload),

  // 整合包
  pickModpack: () => invokeClean('modpack:pick'),
  analyzeModpack: (file) => invokeClean('modpack:analyze', file),
  importModpack: (payload) => invokeClean('modpack:import', payload),
  installModpack: (payload) => invokeClean('modpack:install', payload),
  installModpackFromModrinth: (payload) => invokeClean('modpack:installFromModrinth', payload),
  inspectExport: (instanceId) => invokeClean('modpack:exportInspect', instanceId),
  exportPack: (payload) => invokeClean('modpack:export', payload),
  cancelTask: (id) => invokeClean('task:cancel', id),

  // 联机（陶瓦）
  linkImportKernel: () => invokeClean('link:importKernel'),
  linkPrepare: () => invokeClean('link:prepare'),
  linkState: () => invokeClean('link:state'),
  linkHost: (payload) => invokeClean('link:host', payload),
  linkJoin: (payload) => invokeClean('link:join', payload),
  linkReset: () => invokeClean('link:reset'),
  linkLog: () => invokeClean('link:log'),
  linkStop: () => invokeClean('link:stop'),
  linkKernel: (k) => invokeClean('link:kernel', k),
  linkDiag: () => invokeClean('link:diag'),
  appChangelog: () => invokeClean('app:changelog'),
  onLinkLog: (cb) => ipcRenderer.on('link:log', (e, d) => cb(d)),
  onContentIcons: (cb) => ipcRenderer.on('content:icons', (e, d) => cb(d)),

  // 内容市场
  searchContent: (payload) => invokeClean('content:search', payload),
  contentVersions: (payload) => invokeClean('content:versions', payload),
  installContent: (payload) => invokeClean('content:install', payload),
  listContent: (payload) => invokeClean('content:list', payload),
  removeContent: (payload) => invokeClean('content:remove', payload),
  toggleContent: (payload) => invokeClean('content:toggle', payload),
  importContent: (payload) => invokeClean('content:import', payload),
  contentDependencies: (payload) => invokeClean('content:dependencies', payload),
  contentDependencyTree: (payload) => invokeClean('content:dependencyTree', payload),
  contentCfDeps: (payload) => invokeClean('content:cfDeps', payload),
  installContentCF: (payload) => invokeClean('content:installCF', payload),
  installContentCFDep: (payload) => invokeClean('content:installCFDep', payload),
  installDependencyTree: (payload) => invokeClean('content:installTree', payload),
  installDependency: (payload) => invokeClean('content:installDependency', payload),

  // 实例内容
  instanceSaves: (id) => invokeClean('instance:saves', id),
  deleteSave: (payload) => invokeClean('instance:deleteSave', payload),
  openInstanceFolder: (id) => invokeClean('instance:openFolder', id),
  setInstanceAccount: (payload) => invokeClean('instance:setAccount', payload),

  onTaskProgress: (cb) => ipcRenderer.on('task:progress', (e, d) => cb(d)),
  onTaskLog: (cb) => ipcRenderer.on('task:log', (e, d) => cb(d)),
  onLaunchLog: (cb) => ipcRenderer.on('launch:log', (e, d) => cb(d)),
  onLaunchCrash: (cb) => ipcRenderer.on('launch:crash', (e, d) => cb(d)),
  onLaunchProgress: (cb) => ipcRenderer.on('launch:progress', (e, d) => cb(d)),
  onLaunchState: (cb) => ipcRenderer.on('launch:state', (e, d) => cb(d)),
  onLaunchAuthWarn: (cb) => ipcRenderer.on('launch:authwarn', (e, d) => cb(d)),
};

contextBridge.exposeInMainWorld('ael', api);
