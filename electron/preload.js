// 预加载：把主进程能力收敛成一个受控 API
const { contextBridge, ipcRenderer } = require('electron');

const api = {
  bootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  minimize: () => ipcRenderer.send('window:minimize'),
  close: () => ipcRenderer.send('window:close'),

  getConfig: (key) => ipcRenderer.invoke('config:get', key),
  setConfig: (key, value) => ipcRenderer.invoke('config:set', key, value),

  pickImage: (kind) => ipcRenderer.invoke('dialog:pickImage', kind),
  mediaDataUrl: (p) => ipcRenderer.invoke('media:dataUrl', p),

  addOfflineAccount: (name) => ipcRenderer.invoke('accounts:addOffline', name),
  removeAccount: (id) => ipcRenderer.invoke('accounts:remove', id),
  selectAccount: (id) => ipcRenderer.invoke('accounts:select', id),
  updateAccount: (id, patch) => ipcRenderer.invoke('accounts:update', id, patch),

  listVersions: (force) => ipcRenderer.invoke('versions:list', force),
  installVanilla: (payload) => ipcRenderer.invoke('install:vanilla', payload),

  listInstances: () => ipcRenderer.invoke('instances:list'),
  renameInstance: (id, name) => ipcRenderer.invoke('instances:rename', id, name),
  deleteInstance: (id) => ipcRenderer.invoke('instances:delete', id),

  detectJava: () => ipcRenderer.invoke('java:detect'),
  pickJava: () => ipcRenderer.invoke('java:pick'),
  autoJava: (major) => ipcRenderer.invoke('java:auto', major),
  javaList: () => ipcRenderer.invoke('java:list'),
  javaInstall: (major) => ipcRenderer.invoke('java:install', major),
  importJava: () => ipcRenderer.invoke('java:import'),
  selectJava: (p) => ipcRenderer.invoke('java:select', p),
  setInstanceJava: (id, p) => ipcRenderer.invoke('instance:setJava', { id, path: p }),
  dataInfo: () => ipcRenderer.invoke('data:info'),
  dataMigrate: (target) => ipcRenderer.invoke('data:migrate', target),
  pickDir: () => ipcRenderer.invoke('dialog:pickDir'),

  launch: (instanceId) => ipcRenderer.invoke('launch:start', instanceId),
  launchState: () => ipcRenderer.invoke('launch:state'),


  // 微软正版登录
  msLoginStart: () => ipcRenderer.invoke('accounts:msStart'),
  msLoginPoll: () => ipcRenderer.invoke('accounts:msPoll'),
  msRefresh: (id) => ipcRenderer.invoke('accounts:msRefresh', id),
  applySkin: (id, srcPath, variant) => ipcRenderer.invoke('accounts:applySkin', id, srcPath, variant),
  saveSkin: (dataUrl) => ipcRenderer.invoke('skin:save', dataUrl),

  // 皮肤库：历史皮肤抽屉
  skinlibList: () => ipcRenderer.invoke('skinlib:list'),
  skinlibAdd: () => ipcRenderer.invoke('skinlib:add'),
  skinlibAdopt: (payload) => ipcRenderer.invoke('skinlib:adopt', payload),
  skinlibSetSlim: (file, slim) => ipcRenderer.invoke('skinlib:setSlim', { file, slim }),
  skinDiag: () => ipcRenderer.invoke('skin:diag'),
  imeRestore: () => ipcRenderer.invoke('ime:restore'),
  imeState: () => ipcRenderer.invoke('ime:state'),
  imeApply: () => ipcRenderer.invoke('ime:apply'),
  skinPack: () => ipcRenderer.invoke('skin:pack'),
  openUrl: (url) => ipcRenderer.invoke('app:openUrl', url),

  // 模组加载器
  loaderVersions: (payload) => ipcRenderer.invoke('loaders:versions', payload),
  installLoader: (payload) => ipcRenderer.invoke('loaders:install', payload),

  // 整合包
  pickModpack: () => ipcRenderer.invoke('modpack:pick'),
  analyzeModpack: (file) => ipcRenderer.invoke('modpack:analyze', file),
  importModpack: (payload) => ipcRenderer.invoke('modpack:import', payload),
  installModpack: (payload) => ipcRenderer.invoke('modpack:install', payload),
  installModpackFromModrinth: (payload) => ipcRenderer.invoke('modpack:installFromModrinth', payload),
  inspectExport: (instanceId) => ipcRenderer.invoke('modpack:exportInspect', instanceId),
  exportPack: (payload) => ipcRenderer.invoke('modpack:export', payload),
  cancelTask: (id) => ipcRenderer.invoke('task:cancel', id),

  // 联机（陶瓦）
  linkImportKernel: () => ipcRenderer.invoke('link:importKernel'),
  linkPrepare: () => ipcRenderer.invoke('link:prepare'),
  linkState: () => ipcRenderer.invoke('link:state'),
  linkHost: (payload) => ipcRenderer.invoke('link:host', payload),
  linkJoin: (payload) => ipcRenderer.invoke('link:join', payload),
  linkReset: () => ipcRenderer.invoke('link:reset'),
  linkLog: () => ipcRenderer.invoke('link:log'),
  linkStop: () => ipcRenderer.invoke('link:stop'),
  linkKernel: (k) => ipcRenderer.invoke('link:kernel', k),
  linkDiag: () => ipcRenderer.invoke('link:diag'),
  appChangelog: () => ipcRenderer.invoke('app:changelog'),
  onLinkLog: (cb) => ipcRenderer.on('link:log', (e, d) => cb(d)),
  onContentIcons: (cb) => ipcRenderer.on('content:icons', (e, d) => cb(d)),

  // 内容市场
  searchContent: (payload) => ipcRenderer.invoke('content:search', payload),
  contentVersions: (payload) => ipcRenderer.invoke('content:versions', payload),
  installContent: (payload) => ipcRenderer.invoke('content:install', payload),
  listContent: (payload) => ipcRenderer.invoke('content:list', payload),
  removeContent: (payload) => ipcRenderer.invoke('content:remove', payload),
  toggleContent: (payload) => ipcRenderer.invoke('content:toggle', payload),
  importContent: (payload) => ipcRenderer.invoke('content:import', payload),
  contentDependencies: (payload) => ipcRenderer.invoke('content:dependencies', payload),
  contentDependencyTree: (payload) => ipcRenderer.invoke('content:dependencyTree', payload),
  contentCfDeps: (payload) => ipcRenderer.invoke('content:cfDeps', payload),
  installContentCF: (payload) => ipcRenderer.invoke('content:installCF', payload),
  installContentCFDep: (payload) => ipcRenderer.invoke('content:installCFDep', payload),
  installDependencyTree: (payload) => ipcRenderer.invoke('content:installTree', payload),
  installDependency: (payload) => ipcRenderer.invoke('content:installDependency', payload),

  // 实例内容
  instanceSaves: (id) => ipcRenderer.invoke('instance:saves', id),
  deleteSave: (payload) => ipcRenderer.invoke('instance:deleteSave', payload),
  openInstanceFolder: (id) => ipcRenderer.invoke('instance:openFolder', id),
  setInstanceAccount: (payload) => ipcRenderer.invoke('instance:setAccount', payload),

  onTaskProgress: (cb) => ipcRenderer.on('task:progress', (e, d) => cb(d)),
  onTaskLog: (cb) => ipcRenderer.on('task:log', (e, d) => cb(d)),
  onLaunchLog: (cb) => ipcRenderer.on('launch:log', (e, d) => cb(d)),
  onLaunchCrash: (cb) => ipcRenderer.on('launch:crash', (e, d) => cb(d)),
  onLaunchProgress: (cb) => ipcRenderer.on('launch:progress', (e, d) => cb(d)),
  onLaunchState: (cb) => ipcRenderer.on('launch:state', (e, d) => cb(d)),
  onLaunchAuthWarn: (cb) => ipcRenderer.on('launch:authwarn', (e, d) => cb(d)),
};

contextBridge.exposeInMainWorld('ael', api);
