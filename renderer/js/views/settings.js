// 设置页
import { state, setWallpaper, applyWallpaper, setUiStyle } from '../app.js';
import { capsule, icon, iconButton, panel, toast, modal, javaPicker, wallpaperGallery, el } from '../ui.js';
import { LANGS, getLang, langLabel, applyLang, translateDom } from '../i18n.js';

const W = window.ael;

const TABS = [
  { id: 'game', label: '全局游戏设置', icon: 'gear' },
  { id: 'account', label: '账号与登录', icon: 'ms' },
  { id: 'launcher', label: '启动器设置', icon: 'gear' },
];

let appVersion = '';
let appBuild = 0;

export function renderSettings(data, ctx) {
  // 以前从页面 data 里取，但 navigate('settings') 传的是 pageData（null），
  // 所以关于页的版本号一直是空的。现在统一读 app.state
  appVersion = state.appVersion || (data && data.version) || '';
  appBuild = state.appBuild || (data && data.build) || 0;
  const page = document.createElement('div');
  page.className = 'page settings-page';
  let tab = 'game';

  const topBar = panel('caps-bar');
  const body = document.createElement('div');
  body.className = 'scroll';
  body.style.cssText = 'display:flex;flex-direction:column;gap:10px;flex:1;padding-right:4px';

  function buildTabs() {
    topBar.innerHTML = '';
    for (const t of TABS) {
      topBar.appendChild(capsule({
        label: t.label,
        icon: t.icon,
        cls: 'sm',
        selected: tab === t.id,
        onClick: () => { tab = t.id; buildTabs(); fill(); },
      }));
    }
    try { translateDom(topBar); } catch {}
  }

  let autoBusy = false;

  function javaRow() {
    const p = panel('set-row');
    const cur = state.config.javaPath;
    const auto = state.java[0];
    const main = cur ? `已指定：${cur.split(/[\\/]/).pop()}`
      : (auto ? `自动：Java ${auto.major}（${auto.version}）` : '自动：本机还没 Java，启动时会提示安装');

    p.innerHTML = `
      <div class="sr-main">
        <div class="sr-title">Java 运行时</div>
        <div class="sr-sub">内置了 Java 8 / 17 / 21 / 25，也能导入本机的 Java；每个实例还可以单独换</div>
        <div class="sr-sub" style="margin-top:8px;color:#111;font-weight:600">${main}</div>
        ${cur ? `<div class="sr-sub" style="margin-top:3px">${cur}</div>` : ''}
      </div>`;

    p.append(capsule({ label: '切换 Java', icon: 'gear', cls: 'sm', onClick: () => openPicker() }));
    return p;
  }

  async function openPicker() {
    if (autoBusy) return;
    autoBusy = true;
    try {
      // 面板内部就负责保存 javaPath，这里只回填页面状态
      const res = await javaPicker({ mode: 'use', current: state.config.javaPath });
      if (!res) return;
      state.config.javaPath = res.path || '';
      state.java = (await W.detectJava()) || state.java;
      fill();
      toast(res.path ? `已切换到 Java ${res.major || ''}` : '已切回自动选择');
    } catch (e) {
      toast(e.message || '切换失败');
    } finally { autoBusy = false; }
  }

  function dataRow() {
    const p = panel('set-row');
    p.innerHTML = `
      <div class="sr-main">
        <div class="sr-title">数据目录</div>
        <div class="sr-sub">游戏版本、模组缓存、Java 运行时都放这里；默认在软件本体旁边，不再塞 C 盘</div>
        <div class="sr-sub dir-line" style="margin-top:8px;color:#111;font-weight:600">读取中…</div>
      </div>`;
    const line = p.querySelector('.dir-line');
    let info = null;
    const show = (i) => { info = i; line.textContent = i.current; line.title = i.current; };
    W.dataInfo().then(show).catch(() => { line.textContent = '读取失败'; });

    const move = capsule({ label: '迁移', icon: 'download', cls: 'sm', title: '把现有数据搬到软件目录', onClick: async () => {
      const target = (info && info.default) || '';
      const ok = await modal({
        title: '迁移数据目录',
        text: `会把 minecraft（含存档/模组/资源包）、cache、java、media、plugins 全部复制到：\n${target || '软件目录'}\n\n复制期间不要关启动器；完成后重启才会生效，旧目录不会自动删除，确认没问题可以自己删。`,
        buttons: [{ label: '取消', value: null, cls: 'sm' }, { label: '开始迁移', value: 'go', cls: 'sm selected' }],
      });
      if (ok !== 'go') return;
      toast('正在迁移，视数据量可能要几分钟…');
      try {
        const res = await W.dataMigrate(target);
        if (res.samePath) return toast('当前已经在软件目录里了');
        toast(`迁移完成，共 ${res.moved} 项。重启启动器后生效`);
        W.dataInfo().then(show);
      } catch (e) { toast('迁移失败：' + (e.message || e)); }
    } });

    const pick = iconButton('gear', async () => {
      try {
        const dir = await W.pickDir();
        if (!dir) return;
        const ok = await modal({ title: '迁移到指定目录', text: `把现有数据复制到：\n${dir}\n\n重启后生效。`, buttons: [
          { label: '取消', value: null, cls: 'sm' }, { label: '迁移过去', value: 'go', cls: 'sm selected' },
        ] });
        if (ok !== 'go') return;
        toast('正在迁移…');
        const res = await W.dataMigrate(dir);
        toast(res.samePath ? '已经在这个目录了' : '迁移完成，重启启动器后生效');
        W.dataInfo().then(show);
      } catch (e) { toast('迁移失败：' + (e.message || e)); }
    }, '选择目录', 'capsule sm icon-only');

    p.append(move, pick);
    return p;
  }

  function isolateRow() {
    const p = panel('set-row');
    const on = !!state.config.versionIsolation;
    p.innerHTML = `
      <div class="sr-main">
        <div class="sr-title">版本隔离</div>
        <div class="sr-sub">将游戏文件存放在该版本的独立目录中</div>
      </div>`;
    const sw = document.createElement('div');
    sw.className = 'switch' + (on ? ' on' : '');
    sw.addEventListener('click', async () => {
      const next = !state.config.versionIsolation;
      state.config.versionIsolation = next;
      await W.setConfig('versionIsolation', next);
      sw.classList.toggle('on', next);
    });
    p.appendChild(sw);
    return p;
  }

  function imeRow() {
    const p = panel('set-row');
    p.style.flexDirection = 'column';
    p.style.alignItems = 'stretch';
    const on = state.config.imeFix !== false;
    p.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:16px">
        <div class="sr-main">
          <div class="sr-title">修复 Ctrl+空格 跳不起来</div>
          <div class="sr-sub">启动时临时关掉输入法的「Ctrl+空格 切换中英文」，并解绑游戏窗口的输入法；游戏退出后自动还原（仅 Windows）</div>
        </div>
      </div>`;
    const sw = document.createElement('div');
    sw.className = 'switch' + (on ? ' on' : '');
    sw.style.marginLeft = 'auto';
    sw.addEventListener('click', async () => {
      const next = !(state.config.imeFix !== false);
      state.config.imeFix = next;
      await W.setConfig('imeFix', next);
      sw.classList.toggle('on', next);
    });
    p.firstElementChild.appendChild(sw);
    const status = document.createElement('div');
    status.className = 'sr-sub';
    status.style.marginTop = '10px';
    status.textContent = '当前状态：读取中…';
    p.appendChild(status);

    async function refresh() {
      try {
        const st = await W.imeState();
        status.textContent = st.applied
          ? '当前状态：已关闭（热键被临时改写，备份在 cache/ime-hotkey-backup.json，随时可恢复）'
          : '当前状态：系统原样（游戏的 Ctrl+空格 由启动流程临时处理，退出后自动还原）';
      } catch { status.textContent = '当前状态：读取失败'; }
    }
    refresh();

    const btns = document.createElement('div');
    btns.style.cssText = 'display:flex;gap:10px;margin-top:10px';
    const onBtn = capsule({
      label: '立即关闭切换', cls: 'sm', onClick: async () => {
        if (await W.imeApply()) { toast('已关闭 Ctrl+空格 的中英切换，改完不用重启'); refresh(); }
        else toast('当前系统不用处理');
      },
    });
    const offBtn = capsule({
      label: '恢复输入法热键', cls: 'sm', onClick: async () => {
        if (await W.imeRestore()) { toast('已把 Ctrl+空格 的切换热键还原'); refresh(); }
        else toast('没有可还原的备份，系统本来就是原样');
      },
    });
    btns.append(onBtn, offBtn);
    p.appendChild(btns);
    return p;
  }

  // 皮肤诊断：把本地 Yggdrasil 与注入器的日志摊开，省得用户去翻目录
  function diagRow() {
    const p = panel('set-row');
    p.innerHTML = `
      <div class="sr-main">
        <div class="sr-title">皮肤诊断</div>
        <div class="sr-sub">离线皮肤没生效时，这里能看到皮肤服务收到了什么请求、注入器有没有加载</div>
      </div>`;
    const go = capsule({
      label: '查看诊断', cls: 'sm', onClick: async () => {
        const d = await W.skinDiag();
        const lines = [];
        if (d.account) {
          lines.push(`账号：${d.account.name}（${d.account.uuid}，模型 ${d.account.variant}）`);
          lines.push(`皮肤文件：${d.account.skinPath || '未设置'}${d.account.hasSkin ? '' : '（文件不存在）'}`);
        } else lines.push('账号：未选择');
        lines.push(`注入器：${d.pluginsExists ? '已就位' : '缺失'}  ${d.plugins}`);
        lines.push(`游戏目录：${d.gameDir || '未知'}`);
        if (d.packs && d.packs.length) {
          for (const pk of d.packs) {
            lines.push(`皮肤资源包（${pk.dir}）：${pk.exists ? `已生成 ${pk.size} 字节` : '不存在'}`);
            lines.push(`  启用状态：${pk.enabled ? 'options.txt 里已启用' : '未启用'}　options.txt：${pk.options || '没有 resourcePacks 行'}`);
          }
        }
        lines.push('');
        if (d.skin && d.skin.lines && d.skin.lines.length) {
          lines.push(`—— 本次启动皮肤服务日志（${d.skin.path}）——`);
          lines.push(...d.skin.lines.slice(-14));
        } else lines.push('还没有皮肤服务日志：这个账号还没用本启动器启动过，或启动时跳过了皮肤注入。');
        lines.push('');
        if (d.authlib && d.authlib.lines && d.authlib.lines.length) {
          lines.push(`—— authlib-injector 日志（${d.authlib.path}）——`);
          lines.push(...d.authlib.lines.slice(-10));
        } else lines.push('没有 authlib-injector.log：注入器可能根本没加载。');
        lines.push('');
        if (d.launch && d.launch.lines && d.launch.lines.length) {
          lines.push('—— 启动日志里的注入器输出 ——');
          lines.push(...d.launch.lines.slice(-22));
        } else lines.push('启动日志里没有注入器相关行：javaagent 可能没被 JVM 读到。');
        modal({ title: '皮肤诊断', text: lines.join('\n'), buttons: [{ label: '关闭', value: true, cls: 'sm selected' }] });
      },
    });
    go.style.alignSelf = 'flex-start';
    p.appendChild(go);
    const rebuild = capsule({
      label: '重建皮肤资源包', cls: 'sm', onClick: async () => {
        try {
          const rs = await W.skinPack();
          const lines = rs.map((r) => r.ok
            ? `✓ ${r.path}\n   ${r.size} 字节 / ${r.entries} 项，options.txt ${r.optionsCreated ? '新建' : '已更新'}`
            : `✗ ${r.dir}\n   ${r.error}`);
          modal({ title: '资源包已重建', text: lines.join('\n\n') + '\n\n重启游戏后生效：游戏退出时会重写 options.txt，所以每次启动前 AEL 都会重新写一遍。', buttons: [{ label: '好', value: true, cls: 'sm selected' }] });
        } catch (e) { toast(e.message.replace(/^Error: /, '')); }
      },
    });
    rebuild.style.marginLeft = '10px';
    p.appendChild(rebuild);
    return p;
  }

  function memoryRow() {
    const p = panel('set-row');
    p.style.flexDirection = 'column';
    p.style.alignItems = 'stretch';
    const mem = state.config.maxMemory || 4096;
    p.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between">
        <div>
          <div class="sr-title">游戏内存</div>
          <div class="sr-sub">分配给游戏的最大堆内存，过大反而会拖慢启动</div>
        </div>
        <div id="memVal" style="font-size:14px;font-weight:700">${mem} MB</div>
      </div>
      <input id="memRange" class="slider" type="range" min="1024" max="16384" step="256" value="${mem}" style="margin-top:16px" />`;
    const range = p.querySelector('#memRange');
    const val = p.querySelector('#memVal');
    range.addEventListener('input', () => { val.textContent = `${range.value} MB`; });
    range.addEventListener('change', async () => {
      state.config.maxMemory = Number(range.value);
      await W.setConfig('maxMemory', state.config.maxMemory);
    });
    return p;
  }

  // 壁纸：一张缩略图 + 「更换壁纸」，点开是画廊（内置 + 本地图片）
  // 界面样式：默认 / 液态玻璃（测试）。玻璃效果是 CSS 近似，不是 WebGL，
  // 所以标注「测试」——参考的是 bilalgursen/liquid-glass 的观感，不是它的实现
  function uiStyleRow() {
    const p = panel('set-row');
    const cur = state.config.uiStyle === 'glass' ? 'glass' : 'default';
    p.innerHTML = `
      <div class="sr-main">
        <div class="sr-title">界面样式</div>
        <div class="sr-sub">默认是现在的样子；液态玻璃是测试项，在默认样式上再叠一层真会折射的玻璃——胶囊的底色和悬停动画都保留，背后壁纸被掰弯、边缘映周围颜色。要显卡支持 WebGL2，没有就只显示近似外观</div>
        <div class="sr-sub" style="margin-top:8px;color:#111;font-weight:600">当前：${cur === 'glass' ? '液态玻璃（测试）' : '默认'}</div>
      </div>`;

    const group = document.createElement('div');
    group.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end';

    const pick = (v, label, badge) => capsule({
      label: badge ? `${label} · ${badge}` : label,
      cls: 'sm' + (cur === v ? ' selected' : ''),
      onClick: async () => {
        await setUiStyle(v);
        fill();
        toast(v === 'glass' ? '已切换到液态玻璃（测试）' : '已恢复默认样式');
      },
    });

    group.append(pick('default', '默认'), pick('glass', '液态玻璃', '测试'));
    p.appendChild(group);
    return p;
  }

  // 皮肤库的预览方式：3D 模型（默认，可拖着转）/ 2D 正面像
  function skinViewRow() {
    const p = panel('set-row');
    const cur = state.config.skinlibView === '2d' ? '2d' : '3d';
    p.innerHTML = `
      <div class="sr-main">
        <div class="sr-title">皮肤库预览</div>
        <div class="sr-sub">3D 是跟开始界面一样的模型，可以按住拖着转，松手就停在那个角度不动；2D 是一张渲染好的正面像，最省显卡</div>
        <div class="sr-sub" style="margin-top:8px;color:#111;font-weight:600">当前：${cur === '2d' ? '2D 正面像' : '3D 模型'}</div>
      </div>`;

    const group = document.createElement('div');
    group.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end';
    const pick = (v, label) => capsule({
      label,
      cls: 'sm' + (cur === v ? ' selected' : ''),
      onClick: async () => {
        state.config.skinlibView = v;
        await W.setConfig('skinlibView', v);
        fill();
        toast(v === '3d' ? '皮肤库改用 3D 预览（下次打开生效）' : '皮肤库改用 2D 正面像（下次打开生效）');
      },
    });
    group.append(pick('3d', '3D 模型'), pick('2d', '2D 正面像'));
    p.appendChild(group);
    return p;
  }

  // 界面语言：切完立即生效，不用重启
  function langRow() {
    const p = panel('set-row');
    const cur = getLang();
    p.innerHTML = `
      <div class="sr-main">
        <div class="sr-title">语言</div>
        <div class="sr-sub">换完立刻生效，不用重启。繁體中文是逐字轉換（动态拼出来的句子也能转）；English 目前翻的是界面骨架——导航、按钮、标题、设置项，长的说明段落暂时还是中文，翻完再补。</div>
        <div class="sr-sub" style="margin-top:8px;color:#111;font-weight:600">当前：${langLabel(cur)}</div>
      </div>`;
    const group = document.createElement('div');
    group.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end';
    for (const l of LANGS) {
      group.appendChild(capsule({
        label: l.label,
        cls: 'sm' + (cur === l.id ? ' selected' : ''),
        onClick: async () => {
          if (l.id === getLang()) return;
          state.config.language = l.id;
          await applyLang(l.id);
          toast(`界面语言已切成 ${l.label}`);
          tab = 'launcher';
          buildTabs();
          fill();
        },
      }));
    }
    p.appendChild(group);
    return p;
  }

  function wallpaperRow() {
    const p = panel('set-row');
    const wp = state.config.wallpaper || { type: 'builtin', id: 1 };
    const builtin = state.wallpapers.find((w) => w.id === (wp.id || 1)) || state.wallpapers[0];
    const thumb = wp.type === 'custom' && wp.rel ? `/media/${wp.rel}` : (builtin ? builtin.url : '');
    const label = wp.type === 'custom' && wp.rel ? '自定义图片' : `内置壁纸 ${wp.id || 1}`;

    p.innerHTML = `
      <div class="wp-thumb" style="background-image:url('${thumb}')"></div>
      <div class="sr-main">
        <div class="sr-title">壁纸</div>
        <div class="sr-sub" data-wp-sub>当前：${label}</div>
      </div>`;

    const btn = capsule({
      label: '更换壁纸',
      icon: 'folder',
      cls: 'sm',
      onClick: async () => {
        const pickLocal = async () => {
          const picked = await W.pickImage('wallpaper');
          if (!picked) return;
          await setWallpaper({ type: 'custom', rel: picked.rel });
          applyWallpaper();
          fill();
          toast('已换成自定义壁纸');
        };
        const res = await wallpaperGallery({
          builtins: state.wallpapers,
          current: state.config.wallpaper || { type: 'builtin', id: 1 },
          onPickLocal: pickLocal,
        });
        if (!res) return;
        await setWallpaper(res.type === 'custom' ? { type: 'custom', rel: res.rel } : { type: 'builtin', id: res.id, rel: '' });
        applyWallpaper();
        fill();
        toast('壁纸已切换');
      },
    });
    p.appendChild(btn);
    return p;
  }

  function msClientRow() {
    const p = panel('set-row');
    p.style.flexDirection = 'column';
    p.style.alignItems = 'stretch';
    const src = state.config.msClientIdSource;
    const srcText = (!(state.config.msClientId || '') || src === 'none')
      ? '还没填，微软登录暂时不可用（离线登录不受影响）'
      : { manual: '来源：设置页里填的，存在本机配置里', env: '来源：环境变量 AEL_CLIENT_ID' }[src] || '已配置';
    p.innerHTML = `
      <div class="sr-title">微软 client_id</div>
      <div class="sr-sub">微软登录必须带一个「属于某个 Azure 应用」的 ID。启动器<b>不内置</b>任何 ID：这个 ID 属于注册它的那个人或组织，把别人的塞进安装包，微软会把它停用，连带原来那个人也用不了，所以每个玩家得自己注册一个。</div>
      <div class="sr-sub" style="margin-top:6px">注册是免费的、30 秒能做完（个人微软账号就行，只勾一个「启用公共客户端流」），拿到的一串 ID 填在下面、点保存即可；它只存在你自己电脑的配置里，不会上传。社区以前传的那个公共 ID（00000000402b5328）已被微软停用，实测返回 AADSTS700016，填了也登不上。</div>
      <div class="sr-sub" style="margin-top:6px;opacity:.75" id="msSrc">${srcText}</div>
      <div id="msClientRow" style="display:flex;gap:8px;margin-top:12px;align-items:center">
        <input id="msClient" class="m-input" style="flex:1;min-width:0" placeholder="粘贴应用程序(客户端) ID，或整段说明文字都行" value="${(state.config.msClientIdSource === 'manual' ? (state.config.msClientId || '') : '').replace(/"/g, '&quot;')}" />
      </div>`;
    const input = p.querySelector('#msClient');
    const save = capsule({ label: '保存', cls: 'sm selected', onClick: async () => {
      const v = input.value.trim();
      state.config.msClientId = v;
      await W.setConfig('msClientId', v);
      state.config.msClientIdSource = v ? 'manual' : 'none';
      const srcEl = p.querySelector('#msSrc');
      if (srcEl) srcEl.textContent = v ? '来源：设置页手填' : '还没配置，微软登录不可用';
      toast(v ? '已保存，可以登录了' : '已清空，微软登录不可用');
    } });
    p.querySelector('#msClientRow').appendChild(save);
    const btns = document.createElement('div');
    btns.style.cssText = 'display:flex;gap:10px;margin-top:10px';
    const open = capsule({ label: '打开 Azure 申请页', cls: 'sm', onClick: () => W.openUrl('https://portal.azure.com/#blade/Microsoft_AAD_RegisteredApps/ApplicationsListBlade') });
    const help = capsule({ label: '两步就能拿到', cls: 'sm', onClick: () => modal({
      title: '30 秒拿到 client_id',
      text: '1. 打开 Azure Portal（个人微软账号就能进）→「应用注册」→「新注册」\n2. 名称随便写，受支持的账户类型选「个人 Microsoft 账户」，直接点注册\n3. 进「身份验证」→「添加平台」→「移动和桌面应用程序」，勾上「启用公共客户端流」\n4. 回「概述」页复制「应用程序(客户端) ID」，粘到设置里点保存\n\n为什么要自己注册：这个 ID 代表「一个应用」，微软只认注册它的那个账号。启动器把它内置进去，等于把某个人的应用发给所有玩家用——微软发现后会停用，注册人和用的人都登不上。所以这里不内置，谁用谁注册，一次性的，之后一直有效。',
      buttons: [{ label: '知道了', value: true, cls: 'sm selected' }],
    }) });
    btns.append(open, help);
    p.appendChild(btns);

    /* CurseForge API Key */
    const cf = document.createElement('div');
    cf.style.cssText = 'margin-top:22px;max-width:520px';
    cf.innerHTML = `
      <div class="sr-title">CurseForge API Key</div>
      <div class="sr-sub">填了才能在下载页搜 CurseForge（不填就只用 Modrinth）。Key 只存在本地配置里。</div>
      <div id="cfRow" style="display:flex;gap:8px;margin-top:12px;align-items:center">
        <input id="cfKey" class="m-input" style="flex:1;min-width:0" placeholder="例如 $2a$10$xxxxxxxx" value="${(state.config.curseforgeKey || '').replace(/"/g, '&quot;')}" />
      </div>`;
    const cfInput = cf.querySelector('#cfKey');
    const cfSave = capsule({ label: '保存', cls: 'sm selected', onClick: async () => {
      const v = cfInput.value.trim();
      state.config.curseforgeKey = v;
      await W.setConfig('curseforgeKey', v);
      toast(v ? '已保存，下载页可以搜 CurseForge 了' : '已清空');
    } });
    cf.querySelector('#cfRow').appendChild(cfSave);
    const cfHelp = capsule({ label: '怎么申请', cls: 'sm', onClick: () => modal({
      title: '申请 CurseForge API Key',
      text: '1. 打开 console.curseforge.com 用 CurseForge 账号登录\n2. 进「API Keys」，填应用名称、选「Minecraft」\n3. 提交后立刻生成一串 Key，复制粘到上面\n\n免费，个人用额度足够。没有 Key 就搜不了 CurseForge。',
      buttons: [{ label: '知道了', value: true, cls: 'sm selected' }],
    }) });
    cfHelp.style.cssText = 'align-self:flex-start;margin-top:10px';
    cf.appendChild(cfHelp);
    const acc = p.closest('.card') || p;
    acc.appendChild(cf);
    return p;
  }

  function aboutRow() {
    const p = panel('set-row');
    p.innerHTML = `
      <div class="sr-main">
        <div class="sr-title">关于</div>
        <div class="sr-sub">Anvil Explorer Launcher${appVersion ? ' v' + appVersion : ''}${appBuild ? ' · 构建 ' + appBuild : ''} · GNU AGPL v3.0</div>
        <div class="sr-sub" style="margin-top:4px">© 2026 STARFIELD STUDIO</div>
        <div class="sr-sub" style="margin-top:6px">本项目以 AGPL-3.0 发布，许可证全文随程序附带（LICENSE 文件），源码随程序提供。AGPL 第 13 条：把它作为网络服务提供时，服务使用者有权获取对应源码。</div>
        <div class="sr-sub" style="margin-top:6px">第三方组件：three.js（MIT）、liquid-glass（MIT，液态玻璃的透镜渲染）、Terracotta（AGPL-3.0 例外条款允许随包分发未修改二进制）、Temurin JRE（GPLv2 + Classpath Exception）、authlib-injector（AGPL-3.0 附 javaagent 例外）。</div>
      </div>`;
    // 官网：下载、功能说明、常见问题都放那儿，装好的人经常找不到入口
    const siteUrl = 'https://anvil-explorer-launcher.netlify.app/';
    const site = document.createElement('div');
    // 跟着文字列一起占满整行；直接塞进 .set-row 的横排里会被挤到右侧
    site.style.cssText = 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:12px';
    site.innerHTML = `<div class="sr-sub" style="flex:1;min-width:220px;word-break:break-all">官网：<span id="siteUrl" style="cursor:pointer;text-decoration:underline">${siteUrl}</span></div>`;
    const siteOpen = capsule({ label: '打开官网', icon: 'globe', cls: 'sm selected', onClick: () => W.openUrl(siteUrl) });
    const siteCopy = capsule({ label: '复制地址', cls: 'sm', onClick: async () => {
      try { await navigator.clipboard.writeText(siteUrl); toast('官网地址已复制'); }
      catch { toast('复制失败，手动选一下文字'); }
    } });
    site.append(siteOpen, siteCopy);
    site.querySelector('#siteUrl').addEventListener('click', () => W.openUrl(siteUrl));

    const repoUrl = 'https://github.com/starfield2026yy/Anvil-Explorer-Launcher';
    const repo = document.createElement('div');
    repo.style.cssText = 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:10px';
    repo.innerHTML = `<div class="sr-sub" style="flex:1;min-width:220px;word-break:break-all">GitHub 仓库：<span id="repoUrl" style="cursor:pointer;text-decoration:underline">${repoUrl}</span></div>`;
    const open = capsule({ label: '打开仓库', cls: 'sm', onClick: () => W.openUrl(repoUrl) });
    const copy = capsule({ label: '复制地址', cls: 'sm', onClick: async () => {
      try { await navigator.clipboard.writeText(repoUrl); toast('仓库地址已复制'); }
      catch { toast('复制失败，手动选一下文字'); }
    } });
    repo.append(open, copy);
    repo.querySelector('#repoUrl').addEventListener('click', () => W.openUrl(repoUrl));

    // 更新日志：读随包的 CHANGELOG.md。以前只有 README 里写，装好的人根本看不到。
    const logRow = document.createElement('div');
    logRow.style.cssText = 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:10px';
    const logBtn = capsule({ label: '更新日志', icon: 'box', cls: 'sm', onClick: async () => {
      const root = document.getElementById('modal-root');
      const mask = el('<div class="modal-mask"></div>');
      const box = el(`<div class="modal" style="width:min(680px,94%);max-height:86vh;display:flex;flex-direction:column">
        <h3>更新日志</h3>
        <div class="chg-body" style="overflow:auto;flex:1;min-height:120px;font-size:12.5px;line-height:1.75;word-break:break-word"></div>
        <div class="modal-actions"></div>
      </div>`);
      const close = () => { root.classList.remove('on'); root.innerHTML = ''; };
      mask.addEventListener('click', close);
      box.querySelector('.modal-actions').appendChild(capsule({ label: '关闭', cls: 'sm', onClick: close }));
      root.innerHTML = '';
      root.appendChild(mask);
      root.appendChild(box);
      root.classList.add('on');
      const bodyEl = box.querySelector('.chg-body');
      bodyEl.textContent = '读取中…';
      try {
        const text = await W.appChangelog();
        bodyEl.innerHTML = text ? mdMini(text) : '<p style="color:#666">包里没有 CHANGELOG.md（可能是自己打的包没带上这个文件）</p>';
        bodyEl.scrollTop = 0;
      } catch (e) {
        bodyEl.textContent = '读取失败：' + (e.message || e);
      }
    } });
    // 放进左侧文字列，占满整行，别跟许可证正文挤在一起
    const main = p.querySelector('.sr-main') || p;
    logRow.append(logBtn);
    main.appendChild(logRow);
    main.appendChild(site);
    main.appendChild(repo);
    return p;
  }

  function fill() {
    body.innerHTML = '';
    if (tab === 'game') {
      body.append(javaRow(), dataRow(), isolateRow(), memoryRow(), imeRow(), diagRow());
    } else if (tab === 'account') {
      body.append(msClientRow());
    } else {
      body.append(langRow(), wallpaperRow(), skinViewRow(), uiStyleRow(), aboutRow());
    }
    // 切完标签页重画的是中文原文，这里立刻按当前语言补一遍
    try { translateDom(body); } catch {}
  }

  buildTabs();
  fill();
  page.append(topBar, body);
  return page;
}

// 更新日志的极简渲染：## 标题、- 列表、空行分段。不用引入任何库。
function mdMini(src) {
  // 先转义再处理行内 `code`，不然反引号会原样出现在弹窗里
  const esc = (t) => t
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/`([^`]+)`/g, '<code style="font-family:ui-monospace,Consolas,monospace;font-size:11.5px;background:rgba(17,18,20,.07);padding:1px 5px;border-radius:4px">$1</code>');
  const out = [];
  let list = null;
  const flush = () => { if (list) { out.push(`<ul style="margin:4px 0 10px;padding-left:18px">${list.join('')}</ul>`); list = null; } };
  for (const raw of src.split('\n')) {
    const line = raw.replace(/\r/g, '');
    const t = line.trim();
    if (!t) { flush(); continue; }
    if (t.startsWith('# ')) { flush(); continue; }
    if (t.startsWith('## ')) { flush(); out.push(`<div style="font-size:13.5px;font-weight:600;margin:14px 0 4px;color:#111">${esc(t.slice(3))}</div>`); continue; }
    if (t.startsWith('### ')) { flush(); out.push(`<div style="font-size:13px;font-weight:600;margin:10px 0 3px;color:#333">${esc(t.slice(4))}</div>`); continue; }
    if (t.startsWith('- ') || t.startsWith('* ')) { (list = list || []).push(`<li style="margin:2px 0;color:#3a3a3a">${esc(t.slice(2))}</li>`); continue; }
    flush();
    out.push(`<p style="margin:0 0 8px;color:#3a3a3a">${esc(t)}</p>`);
  }
  flush();
  return out.join('');
}
