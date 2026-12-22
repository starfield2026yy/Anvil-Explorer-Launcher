// 账号管理页
import { state, refresh, navigate, applyWallpaper } from '../app.js';
import { capsule, icon, iconButton, panel, toast, modal, confirmDanger, emptyState, el } from '../ui.js';
import { SkinViewer } from '../skin.js';
import { openSkinLibrary } from './skinlib.js';

const W = window.ael;

/** 用 2D 裁剪出头部头像，避免为每张卡片开一个 WebGL 上下文 */
async function faceThumb(pngPath) {
  const url = pngPath && pngPath.startsWith('/assets') ? pngPath : await W.mediaDataUrl(pngPath);
  const img = await new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = url;
  });
  const s = img.width / 64;
  const c = document.createElement('canvas');
  c.width = 80; c.height = 80;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 8 * s, 8 * s, 8 * s, 8 * s, 0, 0, 80, 80);
  ctx.drawImage(img, 40 * s, 8 * s, 8 * s, 8 * s, 0, 0, 80, 80);
  return c;
}


/** 微软设备码登录：显示验证码 → 轮询 → 成功落库 */
// 同一时间只允许一个「使用微软账号登录」窗口：连点两次会生成两套设备码/两条轮询，
// 先兑换成功的那条正常，后一条再问就是 AADSTS70000「device_code 已经被用过」。
let msLoginBusy = false;

async function startMsLogin() {
  if (msLoginBusy) {
    toast('已经有一个微软登录窗口在等授权了，先完成它，或者点那个窗口里的「取消」');
    return;
  }
  const mode = state.config.msIdMode === 'custom' ? 'custom' : 'builtin';
  if (mode === 'custom' && !state.config.msClientId && !(await W.getConfig('msClientId'))) {
    const go = await modal({
      title: '还差一个 client_id',
      text: '你现在选的是「用自己的 ID」，但还没填。\n\n要拿到这个 ID 得先能进 Azure 门户注册一个应用——它要求在某个租户里注册并验证订阅，个人 Microsoft 账号基本走不通（会让你新建租户、绑信用卡）。有公司或学校的账号的话，可以在那边的租户里注册，然后把 ID 填过来。\n\n没有也不影响玩：切回「内置标识」，启动器用自带的公开标识登录。',
      buttons: [
        { label: '切回内置标识', value: 'builtin', cls: 'sm selected' },
        { label: '为什么这么难', value: 'why', cls: 'sm' },
        { label: '去设置填', value: 'settings', cls: 'sm' },
      ],
    });
    if (go === 'settings') navigate('settings');
    if (go === 'why') {
      await modal({
        title: '为什么你可能填不了这个 ID',
        text: '微软规定：每次登录都要带一个「属于某个 Azure 应用」的 client_id。要新建这样一个应用，得先能进 Azure 门户。\n\n现实里卡在这一步的人很多：\n• 个人 Microsoft 账号进 Azure 门户会被要求先建一个租户，建租户又要验证手机和支付方式；\n• 大部分 Azure 功能要先绑一张信用卡开订阅，Applications 注册页才可用；\n• 微软的免费沙盒（M365 开发者租户）前几年就停止公开申请了。\n\n所以：如果你手上有公司/学校的 Microsoft 账号（也就是有企业租户），可以在那边注册一个应用、勾「启用公共客户端流」，把「应用程序(客户端) ID」复制回来填上。没有就别折腾了，直接用内置标识——启动器默认就是这么登录的，能用。',
        buttons: [{ label: '知道了', value: true, cls: 'sm selected' }],
      });
      return;
    }
    if (go === 'builtin') {
      state.config.msIdMode = 'builtin';
      await W.setConfig('msIdMode', 'builtin');
      toast('已切回内置标识，再点一次登录就行');
    }
    return;
  }

  let info;
  msLoginBusy = true;
  try {
    info = await W.msLoginStart();
  } catch (e) {
    msLoginBusy = false;
    toast(e.message, 5000);
    return;
  }

  const root = document.getElementById('modal-root');
  const wrap = el(`<div class="modal" style="width:min(460px,90%)">
    <h3>使用微软账号登录</h3>
    <p>在浏览器打开 <b>${info.verificationUri}</b>，输入下面的验证码。</p>
    <div class="ms-code"></div>
    <div class="ms-status"><div class="spinner"></div><span>等待你在浏览器里完成授权…</span></div>
    <div class="modal-actions"></div>
  </div>`);
  wrap.querySelector('.ms-code').textContent = info.userCode;
  wrap.querySelector('.ms-code').style.cssText = 'font-family:ui-monospace,monospace;font-size:30px;letter-spacing:4px;font-weight:700;text-align:center;padding:14px 0 6px';

  const mask = el('<div class="modal-mask"></div>');
  root.innerHTML = '';
  root.appendChild(mask);
  root.appendChild(wrap);
  root.classList.add('on');

  let stop = false;
  const close = () => { stop = true; msLoginBusy = false; root.classList.remove('on'); root.innerHTML = ''; };

  const copyBtn = capsule({ label: '复制验证码', cls: 'sm', onClick: async () => {
    try { await navigator.clipboard.writeText(info.userCode); toast('验证码已复制'); } catch { toast('复制失败，手动选中吧'); }
  } });
  const openBtn = capsule({ label: '打开浏览器', cls: 'sm', onClick: () => { try { window.open(info.verificationUri); } catch {} } });
  const cancelBtn = capsule({ label: '取消', cls: 'sm', onClick: close });
  wrap.querySelector('.modal-actions').append(openBtn, copyBtn, cancelBtn);
  mask.addEventListener('click', close);

  const status = wrap.querySelector('.ms-status span');

  const poll = async () => {
    if (stop) return;
    try {
      const r = await W.msLoginPoll();
      if (stop) return;
      // 本次用的标识中途被微软判死：后端已经自动换下一个并重新申请了验证码
      if (r && r.restarted) {
        info = { ...info, ...r.restarted };
        wrap.querySelector('.ms-code').textContent = r.restarted.userCode;
        if (r.restarted.verificationUri) {
          wrap.querySelector('.ms-status span').innerHTML = '';
          wrap.querySelector('.ms-status span').textContent = `上一个标识不可用，已自动换用第 ${r.restarted.index + 1} 个。请重新输入上面这个验证码…`;
        }
        setTimeout(poll, (r.restarted.interval || info.interval || 5) * 1000);
        return;
      }
      if (r && r.pending) {
        setTimeout(poll, (info.interval || 5) * 1000);
        return;
      }
      if (r && r.account) {
        close();
        await refresh('accounts');
        state.config.selectedAccount = r.account.id;
        navigate('accounts');
        toast(r.updated ? '已更新微软账号凭据' : `欢迎回来，${r.account.name}`);
      }
    } catch (e) {
      if (stop) return;
      status.textContent = e.message || '登录失败';
      wrap.querySelector('.ms-status .spinner').style.display = 'none';
      wrap.querySelector('.ms-status').style.color = '#b4443c';
    }
  };
  setTimeout(poll, (info.interval || 5) * 1000);
}

export function renderAccounts(data, ctx) {
  const page = document.createElement('div');
  page.className = 'page';

  /* 左侧 */
  const left = document.createElement('div');
  left.className = 'accounts-left';
  const title = document.createElement('div');
  title.innerHTML = `<div class="title-lg"><span class="underline-title">账号管理</span></div>`;
  const caps = document.createElement('div');
  caps.className = 'caps';
  caps.append(
    capsule({
      label: '离线账户', icon: 'user', cls: 'flex',
      onClick: async () => {
        const name = await modal({
          title: '添加离线账户',
          text: '输入昵称即可创建，皮肤可在账号卡片上更换。',
          input: { placeholder: '昵称（最多 16 个字符）', maxlength: 16 },
          buttons: [
            { label: '取消', value: null, cls: 'sm' },
            { label: '确认', value: '__input__', cls: 'sm selected' },
          ],
        });
        if (!name) return;
        try {
          await W.addOfflineAccount(name);
          await refresh('accounts');
          state.config.selectedAccount = (await W.getConfig('selectedAccount'));
          navigate('accounts');
          toast('已创建离线账户');
        } catch (e) {
          toast(e.message);
        }
      },
    }),
    capsule({ label: '微软账户', icon: 'ms', cls: 'flex', onClick: () => startMsLogin() }),
  );
  left.append(title, caps);

  /* 中间 */
  const mid = document.createElement('div');
  mid.className = 'accounts-mid';
  const list = document.createElement('div');
  list.className = 'scroll';
  list.style.cssText = 'display:flex;flex-direction:column;gap:9px;flex:1;padding-right:4px';

  /* 右侧预览 */
  // 人物预览不要白色底，直接用透明容器（panel() 会套上白玻璃，这里不能用）
  const right = document.createElement('div');
  right.className = 'accounts-right';
  const preview = new SkinViewer(right, { autoRotate: true, fit: 1.45 });
  ctx.cleanup(() => preview.destroy());

  const selected = () => state.accounts.find((a) => a.id === state.config.selectedAccount);

  async function loadPreview() {
    const acc = selected();
    const p = acc ? acc.skinPath : '/assets/skins/steve.png';
    const url = p.startsWith('/assets') ? p : await W.mediaDataUrl(p);
    preview.load(url || '/assets/skins/steve.png', acc ? acc.variant : 'classic');
  }

  function buildCard(acc) {
    const card = document.createElement('div');
    card.className = `card acc-card ${acc.id === state.config.selectedAccount ? 'selected' : ''}`;
    card.innerHTML = `
      <div class="acc-avatar"></div>
      <div class="acc-info">
        <div class="acc-name">${acc.name}</div>
        <div class="acc-type">${acc.type === 'microsoft' ? '微软账户' : '离线账户'}</div>
      </div>`;

    const actions = document.createElement('div');
    actions.className = 'acc-actions';

    // 皮肤 / 披风入口，单独抽出来：卡片上「皮肤文件缺失」也点这里
    const openSkinMenu = async () => {

        const choice = await modal({
          title: '皮肤与披风',
          text: '当前模型：' + (acc.variant === 'slim' ? 'Alex（细手臂）' : 'Steve（粗手臂）')
            + (acc.type === 'microsoft' ? '\n\n正版账号：换皮肤会直接上传到你的微软账号，启动器和游戏里都会变（离线账号只改本机）。' : ''),
          buttons: [
            { label: '使用皮肤库', value: 'library', cls: 'sm' },
            { label: '上传皮肤', value: 'skin', cls: 'sm' },
            { label: '上传披风', value: 'cape', cls: 'sm' },
            { label: '切换模型', value: 'variant', cls: 'sm' },
            { label: '取消', value: null, cls: 'sm' },
          ],
        });
        if (!choice) return;
        if (choice === 'library') {
          await openSkinLibrary({
            accountId: acc.id,
            accountName: acc.name,
            accountType: acc.type,
            mode: state.config.skinlibView === '2d' ? '2d' : '3d',
            variant: acc.variant || 'classic',
            currentPath: acc.skinPath || '',
            onApplied: async () => { await refresh('accounts'); await loadPreview(); },
          });
          return;
        }
        if (choice === 'variant') {
          const next = acc.variant === 'slim' ? 'classic' : 'slim';
          try {
            if (acc.type === 'microsoft' && acc.skinPath) {
              // 正版账号的手臂模型是和皮肤一起存在 Mojang 的：改模型得把当前皮肤重传一次
              await W.applySkin(acc.id, acc.skinPath, next);
            } else {
              await W.updateAccount(acc.id, { variant: next });
            }
          } catch (e) {
            toast(`切换模型失败：${e && e.message ? e.message : e}`, 5000);
            return;
          }
          await refresh('accounts');
          await loadPreview();
          toast('已切换为 ' + (next === 'slim' ? 'Alex 细手臂' : 'Steve 粗手臂') + (acc.type === 'microsoft' ? '，已同步到你账号' : ''));
          return;
        }
        const picked = await W.pickImage(choice);
        if (!picked) return;

        if (choice === 'skin') {
          const img = await new Promise((res) => {
            const i = new Image();
            i.onload = () => res(i);
            i.src = picked.dataUrl;
          });
          if (!img.width || img.width % 64 !== 0 || (img.height !== img.width / 2 && img.height !== img.width)) {
            toast('皮肤尺寸须是 64 的倍数（64×64 / 64×32，128×128 这类高清也行）');
            return;
          }
          // 原版只认 64×64：直接把高清皮肤按像素缩好再存，别指望游戏自己去认
          let skinPath = picked.path;
          if (img.width !== 64) {
            const c = document.createElement('canvas');
            c.width = 64;
            c.height = img.height === img.width / 2 ? 32 : 64;
            const ctx = c.getContext('2d');
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(img, 0, 0, c.width, c.height);
            const saved = await W.saveSkin(c.toDataURL('image/png'));
            if (saved && saved.path) skinPath = saved.path;
            toast('高清皮肤已压缩为 64×64（原版客户端只认这个尺寸）', 3200);
          }
          // 皮肤文件本身看不出粗细手臂（都是 64×64），先问清模型，再一次性提交
          const shape = await modal({
            title: '这个皮肤的手臂',
            text: 'Steve 是 4 像素粗手臂，Alex 是 3 像素细手臂（slim）。选错手臂会变胖/变瘦。',
            buttons: [
              { label: 'Alex 细手臂', value: 'slim', cls: 'sm' },
              { label: 'Steve 粗手臂', value: 'classic', cls: 'sm' },
            ],
          });
          try {
            // 微软账号：上传到 Mojang（游戏里也跟着变）；离线账号：只改本机文件
            const r = await W.applySkin(acc.id, skinPath, shape || acc.variant || 'classic');
            toast(r && r.uploaded ? '已上传到你账号，进游戏也是这个皮肤' : '已换成这张皮肤，下次启动生效', 4000);
          } catch (e) {
            toast(`换皮肤失败：${e && e.message ? e.message : e}`, 6000);
          }
          // 换过的皮肤都进皮肤库：文件名取原图的名字，同名不重复存。
          // 顺手把刚选的手臂记进库，皮肤库里就不用再靠贴图猜（很多皮肤猜不准）
          try {
            const baseName = String(picked.path || '').replace(/\\/g, '/').split('/').pop().replace(/\.[^.]+$/, '');
            const slim = (shape || acc.variant) === 'slim';
            await W.skinlibAdopt({ src: skinPath, name: baseName.replace(/^\d+-/, ''), slim });
          } catch {}
        } else {
          const img = await new Promise((res) => {
            const i = new Image();
            i.onload = () => res(i);
            i.src = picked.dataUrl;
          });
          if (img.width % 64 !== 0 || img.height !== img.width / 2) {
            toast('披风尺寸应为 64×32（或等比高清）');
            return;
          }
          await W.updateAccount(acc.id, { capePath: picked.path });
          toast('披风已更新，下次启动生效');
        }
        await refresh('accounts');
        await loadPreview();
    };

    actions.append(
      iconButton('hanger', () => openSkinMenu(), '皮肤与披风', 'capsule sm icon-only'),

      iconButton('refresh', async () => {
        await refresh('accounts');
        await loadPreview();
        toast('已重新加载');
      }, '重新加载', 'capsule sm icon-only'),

      iconButton('copy', async () => {
        try {
          await navigator.clipboard.writeText(acc.name);
          toast('已复制用户名称');
        } catch { toast('复制失败'); }
      }, '复制用户名', 'capsule sm icon-only'),

      iconButton('trash', async () => {
        if (!await confirmDanger('删除账号', `将删除账号「${acc.name}」，其皮肤配置也会一并清除。`)) return;
        await W.removeAccount(acc.id);
        await refresh('accounts');
        state.config.selectedAccount = await W.getConfig('selectedAccount');
        toast('账号已删除');
        navigate('accounts');
      }, '删除账号', 'capsule sm icon-only'),
    );

    card.appendChild(actions);
    card.addEventListener('click', async (e) => {
      if (e.target.closest('.capsule')) return;
      await W.selectAccount(acc.id);
      state.config.selectedAccount = acc.id;
      list.querySelectorAll('.acc-card').forEach((c) => c.classList.remove('selected'));
      card.classList.add('selected');
      await loadPreview();
    });

    // 头像：读不到皮肤（文件被删 / 路径失效）就退回默认 Steve，不留空白
    const paintFace = async (path) => {
      const box = card.querySelector('.acc-avatar');
      let c = null;
      try { c = await faceThumb(path); } catch {}
      if (!c && path !== '/assets/skins/steve.png') {
        try { c = await faceThumb('/assets/skins/steve.png'); } catch {}
      }
      box.innerHTML = '';
      if (c) {
        c.style.cssText = 'width:100%;height:100%;display:block';
        box.appendChild(c);
      } else {
        box.classList.add('fallback');
      }
    };
    paintFace(acc.skinPath);

    // 皮肤路径失效（外部临时目录被清、文件被删）时直接标红：
    // 这类问题玩家几乎不可能自己定位，只会觉得「皮肤莫名其妙没了」
    (async () => {
      const p = acc.skinPath || '';
      // 内置默认皮肤不算缺失：新账号还没选皮肤是正常的。
      // 是否内置由主进程判定（必须真的在启动器 assets 目录里），不用路径包含匹配
      const bundled = typeof acc._skinBundled === 'boolean'
        ? acc._skinBundled
        : (!p || p.startsWith('/assets/skins/'));
      if (bundled) return;
      let url = null;
      try { url = await W.mediaDataUrl(p); } catch {}
      if (url || !card.isConnected) return;
      const warn = document.createElement('div');
      warn.className = 'acc-warn';
      warn.textContent = '皮肤文件缺失，点此重新选择';
      warn.addEventListener('click', async (e) => { e.stopPropagation(); await openSkinMenu(); });
      card.querySelector('.acc-info').appendChild(warn);
    })();

    return card;
  }

  function fill() {
    list.innerHTML = '';
    if (!state.accounts.length) {
      list.appendChild(emptyState('还没有账号，点击左侧「离线账户」添加一个'));
      return;
    }
    for (const acc of state.accounts) list.appendChild(buildCard(acc));
  }

  mid.append(list);
  fill();
  loadPreview();

  page.append(left, mid, right);
  return page;
}
