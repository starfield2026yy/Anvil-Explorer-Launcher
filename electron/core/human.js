// 把 Java / 网络 / 游戏崩溃里那些给程序员看的话，翻成玩家能听懂、照着能做的话。
//
// 两个用途：
//   1. humanize(text)：任何抛给界面的错误，先过一遍这里，把 HTTP 404、ENOTFOUND、
//      SHA1 校验失败这种原样字眼换成「怎么回事 + 怎么办」。
//   2. diagnose({...})：游戏进程非正常退出时，读一遍 crash-reports 里最新的那份崩溃报告，
//      认出是内存不够、模组冲突、Java 版本不对还是显卡驱动老了，给出一句话结论 + 建议。
const fs = require('fs');
const path = require('path');

/* ---------------- 一、单条错误翻译 ---------------- */

// 已经是人话的中文错误原样返回；只处理「一看就是机器话」的那部分
const RULES = [
  // —— 网络 ——
  [/ENOTFOUND|EAI_AGAIN|getaddrinfo/i, '找不到服务器：可能是断网、DNS 抽了，或者这个地址被墙了。换个网络（手机热点也行）再试一次。'],
  [/ECONNREFUSED/i, '对方服务器拒绝连接：地址填错了，或者那个服务现在没开。稍等一会儿或换个下载源。'],
  [/ETIMEDOUT|ESOCKETTIMEDOUT|timeout|timed out/i, '连接超时：网太慢或者服务器没响应。稍后重试，或在「设置」里换个下载源。'],
  [/ECONNRESET|socket hang up|EPIPE/i, '连接被中途掐断了：通常是网络不稳或对方限速。再点一次就好；反复出现就换网络。'],
  [/EPERM|EACCES/i, '没有权限写这个位置：文件被别的程序占着，或者装在 C 盘根目录/系统目录里。关掉杀毒软件的实时防护，或换到 D 盘再试。'],
  [/ENOSPC/i, '硬盘满了：腾出几个 G 再继续（游戏本体 + 整合包通常要 3～8 GB）。'],
  [/EBUSY/i, '文件被占用：可能有另一个启动器实例或游戏还开着，全关掉再试。'],
  [/ENOENT/i, '要找的文件不在了：安装不完整或被手动删过。到「版本」里重新安装一次。'],
  [/HTTP\s*404|返回 404/i, '服务器上找不到这个文件（404）：这个版本可能被作者删了，或下载地址过期了。换个版本或换个下载源。'],
  [/HTTP\s*403|返回 403/i, '服务器不让下（403）：多半是 API Key 无效、过期，或者请求太频繁被限流了。到「设置」里检查 Key，或过几分钟再试。'],
  [/HTTP\s*429/i, '请求太频繁被限流了（429）：等 1～2 分钟再点，别连着猛刷。'],
  [/HTTP\s*5\d\d|返回 5\d\d/i, '对方服务器自己出错了（5xx）：不是你这边的问题，过一会儿再试。'],
  [/HTTP\s*401/i, '登录状态失效了（401）：到「用户」里重新登录一次微软账号。'],
  [/SHA1 校验失败|sha1/i, '下载下来的文件和官方记录对不上：通常是下载过程中被网络截断或被安全软件改过。删掉重下一次。'],
  [/字节数不符|文件不完整/i, '没下完就断了：网络不稳。重新下一次，最好别同时开迅雷/网盘那种占带宽的东西。'],
  [/abort|cancel|已取消/i, '操作被取消了。'],

  // —— Java / 启动 ——
  [/class file major version (\d+)/i, (m) => `Java 版本太低：这个游戏/模组是用 ${javaMajorFromClass(m[1])} 编译的，现在跑的 Java 比它旧，加载不了。到「设置 → Java 运行时」换成 ${javaMajorFromClass(m[1])}（内置的一键启用）再启动。`],
  [/UnsupportedClassVersionError/i, 'Java 版本不对：游戏或模组是用更新的 Java 编译的。到「设置 → Java 运行时」把 Java 换成 17 或 21 再启动。'],
  [/OutOfMemoryError|Java heap space|GC overhead/i, '内存不够：游戏要的内存超过了你给的。到「设置」把最大内存调大（一般 4～6 GB），或减掉一些吃内存的模组/光影。'],
  [/NoClassDefFoundError|ClassNotFoundException/i, '缺东西：安装不完整，或者模组少了前置模组。到「版本」里重装一次；装模组的话把前置一起装上。'],
  [/NoSuchMethodError|NoSuchFieldError|AbstractMethodError/i, '版本对不上：模组是给别的游戏版本编的。去模组页面确认它支持你现在的游戏版本。'],
  [/Mixins?.*(apply|transform).*fail|Mixin apply failed|mixin.*crash/i, '模组冲突：有模组改游戏内部代码时撞车了。一次只加一个模组试，或者看看崩溃报告里 project 名对得上哪个模组，把它先去掉。'],
  [/ModResolutionException|Incompatible mod set|requires .* of|Missing or unsupported mandatory/i, '模组互相不兼容，或者缺前置：崩溃报告里会写「requires …」，把缺的那个装上；版本要求对不上就把冲突的模组换版本。'],
  [/Duplicate mods|duplicate mod/i, '同一个模组装了两份（版本还不一样）：到 mods 文件夹里删掉旧的那份。'],
  [/Unsupported class file|Invalid or corrupt jarfile/i, '有个 jar 坏了或者不是给这个 Java 版本用的：重新下载那个文件。'],
  [/java\.lang\.UnsatisfiedLinkError|no lwjgl.*in java\.library/i, '本地库没解压好（显卡/声音相关的那几个 dll）：到「版本」里重装一次这个实例。'],
  [/Failed to create window|GLFW error|Pixel format not accelerated|Could not create GL context|OpenGL/i, '显卡这边没起来：多半是显卡驱动太老，或者这台机器不支持需要的 OpenGL 版本。更新显卡驱动；笔记本双显卡的话，把游戏指定用独显跑。'],
  [/Address already in use|Failed to bind to port/i, '端口被占了：可能上次的游戏没退干净，或者别的联机软件占着。重启电脑最稳。'],
  [/Could not find or load main class/i, '启动参数里的主类找不到：安装不完整（版本 json 和 jar 对不上）。重装这个实例。'],
  [/Unsupported major\.minor version/i, 'Java 太旧了：这个版本要用更新的 Java。到「设置 → Java 运行时」换 17 或 21。'],
  [/缺少 \d+ 个运行库|安装不完整|尚未安装完整/i, '这个实例没装全：少了游戏必需的文件。到「版本」里对它点一次「修复/重装」。'],
  [/没有可用的 Java|未找到 Java|Java \d+/i, '这台机器上没有合适版本的 Java。到「设置 → Java 运行时」启用内置的 Java，或手动指定一个。'],

  // —— 账号 ——
  [/2148916233/, '这个微软账号还没建 Xbox 档案：先去 xbox.com 用同一个账号登录建一次，再回来登录。'],
  [/2148916238/, '这是未成年账号，需要家长在微软家庭里同意之后才能登录。'],
  [/2148916235/, '这个地区不支持 Xbox Live：换个网络环境（比如手机热点）再试。'],
  [/AADSTS700016|invalid_client|unauthorized_client/i, '微软把这个应用标识停用了（AADSTS700016 / invalid_client）：这是「用哪个 ID 登录」的问题，不是你的账号问题。启动器会自动换下一个内置标识；全都不行就到「设置 → 账号与登录」换成你自己的 ID。'],
  [/AADSTS70000|has already been used|already redeemed/i, '这个验证码已经被用掉了（常见于连点了两次登录，或者同时开着两个登录窗口）。重新点一次登录拿新验证码，这次只点一次。'],
  [/invalid_scope/i, '这个应用标识没有 XboxLive 登录权限（invalid_scope）：换下一个标识就好，启动器会自己试。'],
  [/没有购买 Minecraft/i, '这个微软账号没买过 Minecraft: Java Edition：换有游戏的账号，或者先用离线账号玩。'],
  [/登录凭据已过期|refreshToken/i, '登录过期了：到「用户」里重新用微软账号登录一次。'],
];

function javaMajorFromClass(v) {
  const n = Number(v);
  if (!n) return '对应版本的 Java';
  if (n <= 52) return 'Java 8';
  if (n <= 55) return 'Java 11';
  if (n <= 61) return 'Java 17';
  if (n <= 65) return 'Java 21';
  return 'Java 25';
}

/** 单个错误：机器话 → 人话。已经是中文白话的直接返回 */
function humanize(input) {
  const raw = String((input && input.message) || input || '').trim();
  if (!raw) return '出了点问题，但没拿到具体原因。把 logs/launch-latest.log 发给作者看看。';
  for (const [re, out] of RULES) {
    if (re.test(raw)) return typeof out === 'function' ? out(raw.match(re)) : out;
  }
  return raw;
}

/* ---------------- 二、崩溃报告诊断 ---------------- */

/** 读 crash-reports 里最新的一份（没有就返回空串） */
function readLatestCrashReport(...dirs) {
  let best = null;
  for (const dir of dirs) {
    if (!dir) continue;
    const crashDir = path.basename(dir) === 'crash-reports' ? dir : path.join(dir, 'crash-reports');
    let files = [];
    try {
      files = fs.readdirSync(crashDir).filter((f) => /\.txt$/i.test(f));
    } catch { continue; }
    for (const f of files) {
      const full = path.join(crashDir, f);
      let st;
      try { st = fs.statSync(full); } catch { continue; }
      if (!best || st.mtimeMs > best.mtime) best = { file: full, mtime: st.mtimeMs };
    }
  }
  if (!best) return { text: '', file: '' };
  let text = '';
  try { text = fs.readFileSync(best.file, 'utf8').slice(0, 200 * 1024); } catch {}
  return { text, file: best.file };
}

// 崩溃报告里的特征 → 一句话结论 + 一句「怎么办」
const CRASH_RULES = [
  {
    re: /java\.lang\.OutOfMemoryError|Java heap space|GC overhead limit exceeded/i,
    title: '内存不够，游戏被自己撑爆了',
    why: '你给游戏的内存装不下现在这些模组/光影/材质包。',
    fix: '到「设置」把最大内存调到 4～6 GB；还是崩就减掉几个吃内存的模组或光影。',
  },
  {
    re: /ModResolutionException|Incompatible mod set|Missing or unsupported mandatory dependencies|requires .*which is missing|mod resolution/i,
    title: '模组之间打架了，游戏起不来',
    why: '有模组缺前置，或者两个模组要求的版本互相冲突。',
    fix: '崩溃报告里写着「requires …」，把缺的那个模组装上；版本对不上就把冲突的模组换成配套版本。',
  },
  {
    re: /Mixin (apply|transform).*fail|MixinApplyError|mixin\.injection|MixinTransformerError/i,
    title: '有模组改游戏代码时撞车了',
    why: '这类崩溃九个里有八个是模组和游戏版本不匹配，或者两个模组改同一处。',
    fix: '看崩溃报告里提到的模组名，先把它撤掉启动一次；能起来就说明是它，去找支持当前游戏版本的版本。',
  },
  {
    re: /UnsupportedClassVersionError|class file major version|Unsupported major\.minor/i,
    title: 'Java 版本用错了',
    why: '这个游戏/模组要用更新的 Java（一般是 17 或 21），现在这台机器上跑的是旧的。',
    fix: '到「设置 → Java 运行时」换成 17 或 21（内置的一键启用），再启动。',
  },
  {
    re: /NoSuchMethodError|NoSuchFieldError|AbstractMethodError|NoClassDefFoundError|ClassNotFoundException/i,
    title: '模组和游戏版本对不上',
    why: '模组是给另一个游戏版本编的，或者安装少了文件。',
    fix: '确认模组支持你现在的游戏版本；纯原版也这样崩就重装这个实例。',
  },
  {
    re: /GLFW error|Failed to create window|Pixel format not accelerated|Could not create GL context|OpenGL.*(not supported|error)|WGL|EGL/i,
    title: '显卡这边没起来',
    why: '显卡驱动太老，或者这台机器/虚拟机不支持游戏要的 OpenGL 版本。',
    fix: '更新显卡驱动；笔记本双显卡的话把游戏指定用独显；远程桌面/虚拟机里常常起不来，换本机跑。',
  },
  {
    re: /java\.lang\.UnsatisfiedLinkError|lwjgl.*(dll|so)|no lwjgl/i,
    title: '游戏需要的本地库没好',
    why: '安装时那几个显卡/声音的 dll 没解压出来。',
    fix: '到「版本」里对这个实例点一次重装/修复。',
  },
  {
    re: /Duplicate mods|duplicate mod/i,
    title: '同一个模组装了两份',
    why: 'mods 文件夹里有两个版本的同名模组。',
    fix: '到 mods 文件夹里删掉旧的那份。',
  },
  {
    re: /Address already in use|Failed to bind to port/i,
    title: '端口被占了',
    why: '上次的游戏没退干净，或者别的联机工具占着这个端口。',
    fix: '把残留的 java 进程结束掉，或者直接重启电脑。',
  },
  {
    re: /java\.io\.FileNotFoundException|AccessDeniedException|拒绝访问/i,
    title: '有个文件读不了/写不了',
    why: '文件被占用、被杀毒软件锁住，或者游戏目录在受保护的位置（C 盘根目录、Program Files）。',
    fix: '把杀毒软件实时防护关一下，或把游戏目录换到 D 盘这种普通文件夹。',
  },
];

// 退出码对照：Windows 的负数是十六进制状态码，Linux/mac 是信号
const EXIT_CODES = {
  '1': '游戏自己报错退出了（最常见，具体原因看下面的日志/崩溃报告）。',
  '-1': 'Java 进程根本没起来。',
  '-1073741819': '游戏访问了不该访问的内存，通常是显卡驱动或某个模组的问题。',
  '-1073740791': '程序栈溢出，多半是某个模组递归调用把自己绕死了。',
  '-1073741515': '缺系统运行库（常见是 VC++ 运行库），装一下 Microsoft Visual C++ 2015-2022 再试。',
  '-1073741571': '栈溢出或内存映射失败。',
  '134': '游戏被系统强制结束（abort），一般是显卡驱动或本地库崩了。',
  '137': '进程被系统杀掉：多半是内存不够被系统清理，或被杀毒软件拦了。',
  '139': '段错误：显卡驱动或本地库的问题。',
  '143': '游戏收到退出信号，正常关闭。',
};

/**
 * 诊断一次启动失败
 * @param {{code:number, tail?:string, dirs?:string[], memory?:number, logFile?:string}} o
 */
function diagnose(o = {}) {
  const code = Number(o.code);
  const tail = String(o.tail || '');
  const crash = readLatestCrashReport(...(o.dirs || []));
  const hay = `${crash.text}\n${tail}`;

  let hit = null;
  for (const r of CRASH_RULES) {
    if (r.re.test(hay)) { hit = r; break; }
  }

  // 崩溃报告里能直接读到「Description:」后面那句话，做个兜底展示
  let description = '';
  const m = crash.text.match(/Description:\s*([^\n]+)/i);
  if (m) description = m[1].trim();

  if (!hit && description) {
    // 没命中规则但有描述：把描述里常见的英文结论再翻一层
    const d = description;
    if (/Exception|Error|crash/i.test(d)) {
      hit = {
        title: '游戏启动时崩了',
        why: '崩溃报告里写的是：' + d.slice(0, 120),
        fix: '先把最近加的模组/光影撤掉再试一次；还是崩就把崩溃报告发给作者。',
      };
    }
  }

  const exitSay = EXIT_CODES[String(code)] || (code ? `游戏异常退出（退出码 ${code}）。` : '');

  if (!hit) {
    hit = {
      title: '游戏没启动起来',
      why: exitSay || '没看到游戏窗口，日志里也没认出明确原因。',
      fix: '先重试一次；还不行就把下面这段日志（或 logs/launch-latest.log）发给作者。',
    };
  }

  // 内存相关的补充建议：给的太少时直接说数字
  const tips = [];
  if (hit.re === CRASH_RULES[0].re) {
    const mem = Number(o.memory) || 0;
    if (mem && mem < 4096) tips.push(`你现在只给了 ${mem} MB，建议先调到 4096 MB 以上。`);
  }
  if (code === -1073741819 || code === 139) tips.push('如果是笔记本双显卡，试试把 java.exe 指定用独显运行。');

  return {
    code,
    title: hit.title,
    why: hit.why,
    fix: hit.fix,
    tips,
    exit: exitSay,
    description,
    crashFile: crash.file,
    logFile: o.logFile || '',
    // 给界面折叠显示用：崩溃报告里最有用的那几行（Description + 前几条堆栈）
    excerpt: buildExcerpt(crash.text, tail),
  };
}

/** 挑几行「有用的」原始日志，别把玩家淹了 */
function buildExcerpt(crashText, tail) {
  const lines = [];
  if (crashText) {
    const grab = (label, re, max = 3) => {
      const all = crashText.split('\n');
      const idx = all.findIndex((l) => re.test(l));
      if (idx < 0) return;
      lines.push(all[idx].trim());
      for (let i = 1; i <= max; i++) if (all[idx + i] && all[idx + i].trim()) lines.push('  ' + all[idx + i].trim());
    };
    grab('desc', /^Description:/i, 0);
    grab('cause', /^Caused by:/i, 2);
    grab('ex', /^\s*at .*\(/i, 2);
  }
  if (!lines.length && tail) {
    const t = tail.split('\n').filter((l) => l.trim());
    lines.push(...t.slice(-12));
  }
  return lines.join('\n');
}

module.exports = { humanize, diagnose, readLatestCrashReport, EXIT_CODES, CRASH_RULES };
