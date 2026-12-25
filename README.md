# AEL — Anvil Explorer Launcher

从 0 重写的 Minecraft 启动器。第一版骨架：壁纸 + 液态玻璃侧边栏 + 右侧浮起面板，开始页带实时 3D 皮肤预览，下载页可安装原版并启动。

技术栈：Electron + 原生 ES Module + three.js。后端全部在 Node（主进程），前端不依赖打包器。

作者：**STARFIELD STUDIO**
官网：https://anvil-explorer-launcher.netlify.app/
仓库：https://github.com/starfield2026yy/Anvil-Explorer-Launcher

版权所有 © 2026 STARFIELD STUDIO。以 GNU AGPL v3.0 授权。

---

## 许可证

AEL 以 **GNU Affero General Public License v3.0**（SPDX：`AGPL-3.0-only`）发布，完整文本见根目录 `LICENSE`（安装器用的是同内容的 `LICENSE.txt`）。

选 AGPL 而不是 GPL 的原因：GPL-3.0 只约束「分发」——把代码原样跑成网络服务、只让人通过浏览器/接口使用而不交付程序副本，并不触发 GPL 的源码义务。AGPL 第 13 条（Remote Network Interaction）补上了这个缺口：如果修改后的程序通过网络与用户交互，就必须向这些用户提供 Corresponding Source。

- 分发（安装包、便携版、源码包）必须随附本许可证与对应源码，修改后的版本也必须以同一许可证发布。
- 以 AGPL 程序对外提供网络服务时，服务的使用者有权获取对应源码；服务端部署方需要保留获取源码的入口。
- 第 13 条与 GPL-3.0 的兼容路径：AGPL 第 13 条允许把程序与 GPLv3 代码组合，组合后的整体仍按 AGPL 分发。
- 第三方组件：
  - three.js — MIT
  - liquid-glass（bilalgursen/liquid-glass）— MIT，「液态玻璃」样式的透镜渲染取自该项目；`renderer/js/glass/engine.js`、`renderer/js/glass/dom-snapshot.js` 为其 `engine.ts` / `dom-snapshot.ts` 的原样编译产物（逻辑未改，文件头保留原作者署名），许可证随文件放在 `renderer/js/glass/LICENSE-liquid-glass`
  - Terracotta — AGPL-3.0，按其例外条款以未修改的独立可执行文件随包分发
  - Eclipse Temurin JRE — GPLv2 + Classpath Exception
  - authlib-injector — AGPL-3.0（附 AUTHLIB-INJECTOR 例外，允许以 javaagent 方式加载未修改的二进制）
- 「Minecraft」「我的世界」为 Mojang Studios 商标，本项目与其无隶属关系，也不包含任何官方游戏文件。

---

## 运行

```bash
npm install
npm start
```

## 打包成 EXE

对外只发一个包：**安装包**。

```bash
# 1. 先出未压缩目录（rcedit 写图标和版本信息都在这一步之后做）
npm run dist:dir

# 2. 用打好标的目录压出安装包
npm run dist:setup
```

`dist:setup` 打出来的是 `AEL-<版本>-Setup.exe`，双击进安装向导。需要在 Windows 上执行；首次会下载 Electron 与 builder 依赖。

打包顺序不能反：`--win portable` / `--win dir` 都会重建 `win-unpacked`，先压包再 rcedit 的话，图标和版本信息会被冲回裸 Electron。正确做法是 `dist:dir` → rcedit 改 `dist/win-unpacked/"Anvil Explorer Launcher.exe"` → `dist:setup`。

**不单独发行便携版。** 向导本身要靠「解压出来一份程序再复制到目标目录」这条路，所以 `--win portable` 仍是内部载体，但它只以 `-Setup.exe` 的名字出现，不额外放一个双击即用的免安装 exe。

### 安装向导 / 卸载

不用 NSIS——安装界面就是启动器自己的界面（壁纸 + 玻璃 + 胶囊），逻辑在 `electron/installer.js`，页面是 `renderer/install.html` + `renderer/js/install.js`，preload 单独一份 `electron/preload-install.js`（只开 `setup:*` 几个口子）。

流程：**界面语言**（排第一，八种 + 「跟随系统」且默认选它，选完向导自己就换语言）→ 欢迎（产品全名 + 「上一步 / 安装」）→ 安装位置（**程序目录** + **数据目录** 两项，各可浏览或手填，数据目录可一键回默认）+「创建桌面快捷方式 / 创建开始菜单快捷方式 / 装完立即启动」三个勾选（默认全开）→ 进度 → 完成。语言放最前是因为后面每一屏的字都要跟着它变；选「跟随系统」时 `config.json` 里存 `language: "auto"`，启动器每次启动按系统语言现算。

几个关键决定：

- **不额外背运行时**。安装包 exe 本身就是自解压包，安装 = 把当前解压出来的这份程序复制到 `%LOCALAPPDATA%\Programs\Anvil Explorer Launcher`，再建快捷方式、写卸载注册表项。体积只多一个和现在一样的包。
- **数据目录在向导里单独选**，默认 `%APPDATA%\Anvil Explorer Launcher\data`，记录在 `install.json` 的 `dataRoot` 里；选到 D 盘也只写 D 盘。Electron 自己的 `Cache` / `GPUCache` / `Session Storage` / `Crashpad` 一并重定向到数据目录下的 `runtime\`，`%APPDATA%\Anvil Explorer Launcher` 只留 `installed.json` 这一份卸载标记。
- **卸载是同一个 exe 的 `--uninstall`**，控制面板里的 `UninstallString` 就指向它。界面先列清单：程序本体（含内置 JRE）、桌面/开始菜单快捷方式、控制面板卸载项、Crashpad 崩溃报告 → 一定会删；玩家数据（存档 / 实例 / 皮肤库 / 配置）单独一条，显示路径与体积，默认保留、勾选才删。程序目录不能在自己还在跑的时候删，所以最后交给一段临时批处理等进程退出后 `rmdir`。

## 目录结构

```
AEL/
├─ electron/
│  ├─ main.js            窗口（无边框、仅关闭/最小化、记住尺寸）、本地资源服务、IPC
│  ├─ preload.js         受控 API（contextIsolation）
│  ├─ clientid.js        微软 client_id 取值与失败归类（内置三个轮流试 / 设置页手填 / 环境变量 AEL_CLIENT_ID；classify() 决定「该换 ID 还是换了也没用」）
│  └─ core/
│     ├─ store.js        JSON 配置，原子写入
│     ├─ net.js          多源回退下载（BMCLAPI 优先）、SHA1 校验、并发池
│     ├─ versions.js     版本清单（927 个版本，含类型/愚人节识别）
│     ├─ install.js      版本 JSON 合并、库/资源/natives 安装
│     ├─ loaders.js      Fabric / Quilt / Forge / NeoForge / OptiFine 安装
│     ├─ launch.js       JVM/game 参数拼装、classpath、启动进程
│     ├─ java.js         Java 运行时探测（JAVA_HOME/常见目录/版本解析）
│     ├─ javaruntime.js  内置 JRE 的解压与登记
│     ├─ auth.js         微软设备码登录 + Xbox Live / XSTS / Minecraft 交换
│     ├─ skin.js         本地 Yggdrasil 服务 + authlib-injector
│     ├─ skinpack.js     皮肤资源包兜底（写完回读校验，失败就抛错）
│     ├─ modrinth.js     Modrinth 搜索 / 版本 / 下载
│     ├─ curseforge.js   CurseForge 搜索（需自带 API Key）
│     ├─ modpack.js      .mrpack 整合包解析与安装（按证据识别 mrpack / CurseForge / MultiMC·Prism / 普通 zip）
│     ├─ exportpack.js   导出整合包（.mrpack / CurseForge，盘点 + 打包）
│     ├─ zipwriter.js    流式 zip 写入（边压边落盘，导出大包不卡界面）
│     ├─ terracotta.js   陶瓦联机（多镜像 + 校验 + 回退）
│     ├─ jarmeta.js      版本 jar 内嵌图标
│     ├─ remoteicon.js   模组封面缓存（Modrinth 反查，7 天）
│     └─ input.js        输入法热键修复（PowerShell，可应用/可还原）
├─ renderer/
│  ├─ index.html         外壳与图标集（图标全部重绘为线性 SVG）
│  ├─ css/style.css      液态玻璃、胶囊、面板、卡片、弹窗、进度浮窗
│  └─ js/
│     ├─ app.js          状态、路由、壁纸、窗口控件
│     ├─ ui.js           胶囊按钮、弹窗、二次确认、空/加载态、Toast
│     ├─ skin.js         皮肤双层模型、六面 UV、拖拽旋转、空闲自转
│     ├─ importpack.js   导入整合包的统一流程（识别 → 补选版本 → 装好）
│     ├─ exportpack.js   导出整合包面板（选包名 / 带什么 / 挑世界 / 格式）
│     ├─ glass/          液态玻璃（测试）的透镜引擎与适配层（见下方第三方声明）
│     └─ views/          start / accounts / versions / download / instance / content / modpack / link / settings / skinlib
└─ assets/               7 张内置壁纸、9 张默认皮肤、图标
```

---

## 已实现

- 开启动画：纯黑底 → 图标 → 「Anvil Explorer Launcher」→ 标语「以铁砧之名，重铸你的 Minecraft 世界。」，约 2.1 秒后淡出进入主界面；初始化失败时开场动画让位给错误卡片
- 无边框小窗，右上角只有「最小化到任务栏」和「关闭」；边缘仍可拖拽缩放，窗口尺寸自动记忆
- 初始化失败不再白屏：会弹出「启动器初始化失败」卡片，带错误详情、重试与关闭
- 壁纸层 + 全局暗化遮罩；内置 7 张壁纸，支持上传自定义壁纸
- 界面样式可切换：**默认** / **液态玻璃（测试）**。两套都把按钮做成白胶囊；液态玻璃是在默认样式上再叠一层真的透镜——保留胶囊自己的底色、描边和悬停/按下动画，上面盖一层移植自 `bilalgursen/liquid-glass` 的 WebGL2 玻璃，把背后的壁纸掰弯、边缘镜像周围颜色；没有 WebGL2 时只显示 CSS 近似
- 左侧固定侧边栏（白色半透明），胶囊按钮四态：默认 / 悬停放大 / 按下转深色 / 选中深黑玻璃白字
- 页面切换时侧边栏与壁纸保持不变
- 开始页：人物整体独立立在壁纸正中（与右侧面板互不相干，可拖拽旋转、松手回弹、空闲慢转）；右侧窄面板内是放大的头部特写、昵称、账户类型、当前实例（真实方块图标 + 版本/加载器）与启动胶囊
- 账号页：离线账户创建、账号卡片列表（选择圈 / 头像 / 名称 / 类型 / 皮肤·披风·重载·复制·删除）、右侧 3D 预览、皮肤与披风上传、模型切换
- 崩溃诊断：启动失败时读 `crash-reports/` 最新一份，认内存不够 / 模组冲突 / Java 版本 / 显卡驱动 / 重复模组等十类原因，弹窗先给「一句结论 + 原因 + 怎么办」，原始堆栈收进「看原始日志」
- 账号隔离：离线账号和微软账号的身份参数由 `authVars()` 一处产出，离线永远 `accessToken 0 / legacy / clientid 0 / xuid 0`，即便账号对象上残留正版字段也不会带出去；`accounts:update` 只接受 `name / skinPath / capePath / variant / skinSource`，改不了 `type` 和令牌。皮肤库会写明这次换到哪个账号。
- 正版启动链路：启动前 `ensurePlayable`（刷新令牌 → 验证 `/minecraft/profile`）→ 带 `--userType msa --uuid <Mojang UUID> --accessToken <MC 令牌> --xuid <xuid> --clientid <client_id>` 启动；离线账号走 `--userType legacy --accessToken 0`，不碰微软接口。令牌 24 小时过期、refresh token 会轮换，轮换后立即落盘。
- 换皮肤分两种账号：**微软正版账号走官方上传**（`POST /minecraft/profile/skins`，手臂模型一起提交，启动器和游戏里都变），离线账号只改本机文件。皮肤库、账号页上传皮肤、切换手臂模型三条路都走同一个接口。
- 皮肤库：**独立页面**（跟开始页、下载页同级），侧边栏三条杠与账号页「皮肤与披风」都能进；页面顶部有目标账号胶囊，这台电脑上所有账号共用这一个库，换目标就换「换到谁身上」。库里摆的是跟开始界面一样的 3D 模型（按住拖能转，松手停在当前角度；不转的时候暂停渲染，关掉库直接销毁），设置里可切回 2D 正面像，换过的皮肤自动攒进来，同名文件不多存；启动器自带的那几张带「内置」角标、不算你换过的；「新增」从电脑里选图（可多选）加进来，点一张确认后直接换到当前账号上
- 版本页：5 个筛选胶囊（全部 / 其他 / Forge / NeoForge / Fabric，超出可横向滑动）、实例卡片、选择与删除（二次确认）
- 下载页：分类胶囊、正式版/测试版/远古版/愚人节筛选、版本搜索、927 个版本列表、详情页（名称输入 + 加载器卡片 + 下载）、下载进度浮窗（隐藏/取消）
- 原版安装：版本 JSON 合并 → 客户端 jar → 88 个库 → natives 解压 → 资源对象，全程 BMCLAPI 优先、SHA1 校验
- 启动：自动挑选符合版本要求的 Java、拼 classpath 与参数、离线账号接本地 Yggdrasil
- 语言：设置里一个下拉框，八种语言随切随生效（非中文的译文先覆盖界面骨架，缺条目回落英文）
- 设置页：Java 选择（内置 8/17/21/25 四套 Windows x64 Temurin JRE，可切本机/导入）、数据目录迁移、版本隔离开关、内存滑条、内置/自定义壁纸、界面语言（简体中文 / 繁體中文 / English / 日本語 / 한국어 / Español / Русский / Français）、皮肤库预览方式、输入法修复、皮肤诊断
- 微软正版登录：OAuth 设备码流程（`devicecode` → Xbox Live → XSTS → `login_with_xbox` → `/minecraft/profile`）。client_id 有两种来源，设置里一键切换：**内置标识**（默认，三个公开的微软应用标识按顺序试，某个被停用/限流/没有 XboxLive 权限就自动换下一个，三个都不行才报错并给出下一步）或**用自己的 ID**（Azure 免费注册，手填或环境变量 `AEL_CLIENT_ID`）。设置页附「什么时候该换 ID」对照表
- 加载器安装：Fabric / Quilt 走 meta 接口拼库，Forge / NeoForge 跑官方 installer（maven 目录按「游戏版本-加载器版本」拼，Java 版本跟着游戏版本走），OptiFine 走独立流程；`inheritsFrom` 合并修复了 Fabric 的 `ClassNotFound`
- 内容下载：Modrinth 搜索/详情/下载（真实封面、作者、下载量、来源徽章、分页），实例内模组/世界/资源包/光影四个子页
- 整合包导入：`.mrpack` / CurseForge / MultiMC·Prism / HMCL 等普通 zip 一个入口，自动装原版 + 加载器；包内无版本时当场选版本和加载器
- 整合包导出：把现有实例的模组 / 配置 / 资源包 / 光影 / 存档打成标准 `.mrpack` 或 CurseForge zip，可只挑一个世界，别的启动器直接能导入
- 联机：陶瓦（Terracotta）多镜像回退 + gunzip 校验 + ghproxy 兜底
- 离线皮肤：本地 Yggdrasil + authlib-injector（双层皮肤、逐像素对齐 skinview3d、64×32 老皮肤镜像），外加 `AEL-Skin.zip` 资源包兜底（手写校验字节数与 `options.txt` 启用状态）
- Ctrl+空格 修复：临时改写输入法热键 + 解绑窗口 IME，游戏退出自动还原，设置页可一键关闭/恢复并显示当前状态
- 许可证：GNU AGPL v3.0（`LICENSE`/`LICENSE.txt` 全文、NSIS 许可页、设置页关于、README）

## 导入整合包（v35）

导入只有一个入口、一套流程，目标是"给一个压缩包，出来一个能直接点启动的实例"：

1. 选文件 → 只读识别（不落盘）：Modrinth `.mrpack` / CurseForge `manifest.json` / MultiMC·Prism 的 `mmc-pack.json` + `instance.cfg` + `patches/` / 只有 `mods`、`config` 的普通 zip
2. 装原版 → 装加载器 → 把包里的文件铺进实例目录（`versions/<id>`）
3. 包里**没写游戏版本**时，当场弹版本列表和加载器让用户选，再按选的条件去装 —— 不再出现"先自己装个原版"

几个实现细节：

- 先剥「壳」：整包只有一个顶层目录且它不是 `.minecraft` 时，把这个壳剥掉（`我的整合包/mods/...`、`Prism Pack/.minecraft/...` 都靠这一步），`__MACOSX/` 直接跳过
- 再找游戏根：包里有 `.minecraft/` 就以它为游戏根，没有就当整个包是游戏根
- 版本信息不按格式分支，按证据收，取第一个非空的：`modrinth.index.json` → CurseForge `manifest.json` → `mmc-pack.json` 的 components → `patches/*.json` 里的加载器组件 → 游戏根 `versions/*/*.json` 的 `id`/`inheritsFrom` → `logs/latest.log` 的 `Loading Minecraft x with y Loader z`
- MultiMC / Prism 的元数据可能在包根、也可能在 `.minecraft/` 内，两处都查
- 只有 `instance.cfg` 没 `mmc-pack.json` 的实例，退回去从 `versions` 或日志里读版本
- `loaderVersion` 为空也照装，`loaders.install` 会自己取最新版
- 整合包实例强制使用自己的游戏目录（`isModpackInstance`），不受全局「版本隔离」开关影响——否则模组会铺到游戏不读的地方
- 同版本同加载器已有实例时，文件合并进去并在日志里说明

## 导出整合包（v36）

入口有两个：版本页每张实例卡片上的方块图标，或者实例页右上角的方块图标；在世界页每个存档右侧也有一个，点它会把那个世界预选上。

面板里能定：包名、包版本、要带哪些东西（模组 / 配置 / 资源包 / 光影 / 存档）、以及格式：

- **`.mrpack`**（默认）：`modrinth.index.json` + `overrides/`，Modrinth App / Prism / FCL / 我们的导入都能直接吃
- **CurseForge zip**：`manifest.json` + `overrides/`，Prism / ATLauncher / CF App 认这个

几个刻意的取舍：

- 包里的文件**全部放在 `overrides/` 里，不写 `files[]` 下载链接**。我们不知道这些 jar 来自哪个项目、哪个 fileID，硬编一堆 URL 会写错；放 overrides 任何启动器都认，而且离线也能装。代价是包大一些（本来模组也就在本地）。
- 版本和加载器取自实例的 `ael.json`，版本号会做一次清洗（`fabric-loader-0.15.11-1.20.1` 这种拼出来的 id 会还原成 `1.20.1`），否则别人的启动器找不到版本。
- 导出用的是流式 zip（`zipwriter.js`）：一个文件一个文件地压、边压边写盘，300 MB 的包大约 10 秒，期间界面还能动、进度也准。传统做法是全部读进内存再一次性压缩，大包会直接卡住主进程。
- `.disabled` 结尾的模组不带走（那是你自己关掉的），会在面板里注明数量。
- `versions/`、`logs/`、`crash-reports/`、`screenshots/` 不进包——这些是运行痕迹，不是内容。

## 404 是从哪来的（v37 / v38 修复）

之前装 Forge / NeoForge 必 404、导入整合包也 404，根子是三件事：

1. **Forge 的 maven 目录拼错了**。它不在 `.../forge/52.0.1/forge-1.21.1-52.0.1-installer.jar`，而在 `.../forge/1.21.1-52.0.1/forge-1.21.1-52.0.1-installer.jar` —— 目录名是「游戏版本-加载器版本」，之前只用了纯加载器版本，所以所有镜像、所有版本都稳定 404。现在目录按 `游戏版本-加载器版本` 拼，并且保留纯版本号那一路做兜底（老版本 maven 布局不一样时也有机会命中）。
2. **版本 JSON 的兜底地址根本不存在**。以前最后一路是 `launchermeta.mojang.com/mc/game/version/<id>/json` —— 这个地址一直是 404。官方的真实地址只写在 `version_manifest_v2.json` 里（`piston-meta.mojang.com/v1/packages/<sha>/<id>.json`），必须先查清单。整合包导入时没有现成的 `officialUrl`，所以只要 BMCL 那一跳失败，就必然"两个源全挂"。现在会先去清单里按版本号查真实地址，再加镜像。
3. **一个文件 404 会炸掉整个安装**。整合包里某个模组被作者删了、或者 CDN 上那个文件没了，以前会直接抛错中断，前面下好的全白费。现在逐个文件容错：失败的记下来、继续装，装完告诉你"这些文件没下下来"，游戏照样能启动。

顺带改的：

- **报错必须带地址**。以前只甩一个 `HTTP 404`，谁也不知道是哪个源、哪个文件；现在会把每个失败源的完整地址和状态拼成一句（`下载 xxx 失败：bmclapi… → HTTP 404；maven.minecraftforge.net… → HTTP 404`）。
- **报错改成卡片**。错误信息经常一长串，toast 会截断；现在是可滚动、可选中复制的弹窗。
- **装 Forge / NeoForge 的 Java 版本按游戏版本走**：1.20.5 之后用 21，1.17~1.20.4 用 17，1.16 及更早用 8。之前固定给 17，1.21 的 installer 会直接跑不起来。
- **资源索引也走镜像**：以前只连官方 `piston-meta`，网络差的时候原版也可能卡住。

## 取消是真的取消（v38）

之前进度浮窗上的「取消」是个假按钮，点了只会弹一句"当前版本尚不支持中断下载"——这是最不该出现的东西：按钮要么能用，要么别摆。

现在是真的：每个长任务在装的时候都会注册一个 `AbortController`，点取消 =

- 正在下载的 HTTP 请求立刻中断（`net.download` 的 `signal`），半截的 `.part` 文件删掉，不留坏包
- 并发下载池在每一格开始前检查是否已取消，不会继续偷跑
- Forge / NeoForge 的官方 installer 子进程直接 `kill`，否则它会在后台接着写文件
- 原版安装、加载器安装、整合包导入（含 Modrinth 在线包）都接上了

取消之后不会再弹"安装失败"这种吓人的红字，只提示一句「已取消」。没有可取消动作的浮窗（比如 Java 安装、导出）干脆不显示取消按钮，而不是摆一个按了没反应的。

## 当前限制

这些不是"留位等做"，是明知的前提或有意的取舍：

- **微软登录默认用内置标识，也可以换成自己的**。微软要求每次登录带一个「属于某个 Azure 应用」的 client_id。启动器内置三个公开的微软应用标识，登录时默认从「公共标识 3」开始（`00000000-0000-0000-0000-0000402b5328`），失败再试另外两个：`invalid_client` / `AADSTS700016`（被停用）、`invalid_scope`（没有 XboxLive 权限）、`429`（限流）、`5xx`（服务端抽了）都算「换 ID 能救」，自动换下一个；三个全被拒绝会明确告诉你这是标识的问题、不是你账号的问题，并给出「等几小时」和「切到自己的 ID」两条路。
- **成功过的 ID 会记 6 小时**。某个 ID 真的走通过（微软受理了设备码 / 刷新成功），就把 `{ id, at }` 写进本地配置 `msIdGood`；之后 6 小时内，`clientid.resolve()` 会把它提到尝试队列最前面，其余两个按原顺序跟在后面——不是「只用它」，它要是又不行了照样自动降级。6 小时后自动作废，回到默认的 3→1→2 重新探一遍，避免某个 ID 后来被微软停用还被一直优先。设置页三条列表的显示顺序就是实际尝试顺序，正在优先使用的那行会标「上次可用 · 优先（还剩约 N 小时）」。
  换 ID 救不了的情况也说清楚了（设置页那张表）：`expired_token`（验证码超时）、`authorization_declined`（你点了拒绝）、`bad_verification_code`（输错验证码）是用户侧的；XSTS 的 `2148916233` / `2148916235` / `2148916238` 是账号问题（没建 Xbox 档案、地区不支持、未成年）；`profile 404` 是没买游戏。
  想更稳就自己注册一个，在「设置 → 账号与登录」把来源切成「用自己的 ID」再填进去。但这步的门槛不在启动器：新建 Azure 应用要求能在某个租户里注册并验证订阅，个人 Microsoft 账号基本走不通（要建租户、要绑信用卡），微软的免费开发者沙盒也已停止公开申请，所以设置页那个按钮是「为什么你可能填不了」——解释清楚，而不是把你送去撞「没有访问权限」。有公司/学校租户的人可以在那边注册后把 ID 填进来。内置标识是公开的公共资源，不保证永久可用，这是为什么留了这个开关。
- **CurseForge 需要自己的 API Key**。装了 Key 就能按 `manifest.json` 里的 projectID/fileID 自动下模组；没装 Key 时这类整合包仍会导入并装好原版与加载器，只是模组跳过。按本地 jar 指纹反查 CurseForge 项目（Murmur2 哈希）还没做。
- **OptiFine 不代下**：授权原因，启动器只负责在装好后合并启动参数，jar 需要自己放进 `mods`。
- **很新的版本上皮肤注入可能失效**。`authlib-injector` 依赖 authlib 的类签名，26.x 这类大改版上 patch 可能打不到（诊断里表现为"客户端一次 profile 都没请求"）。这种时候靠本地资源包兜底，保证自己看得到自己的皮肤。
- **只出 Windows x64 产物**。源码本身是跨平台的，但没有 macOS / Linux 的打包脚本与内置 JRE。
- **皮肤跟账号，皮肤库和实例跟电脑**。详见下面「什么跟账号，什么跟电脑」；同一账号切实例，皮肤一致。
- **导出的整合包只带本地文件**：不写 `files[]` 的项目 ID / 下载链接，所以文件都在 `overrides/` 里、包会大一点，但离线可装；也不能反向"上传到 Modrinth"（那要账号和项目审核）。

---

## 关键实现说明

### 什么跟账号，什么跟电脑

三件事分开放，互不串：

| 东西 | 归属 | 存在哪 | 表现 |
|---|---|---|---|
| **皮肤（玩家正在用的那张）** | 跟账号 | 账号对象上的 `skinPath` / `variant` / `skinSource` | 同一账号在任何实例里都是这张皮肤；换账号就换皮肤。微软账号的皮肤存在服务器上（`skinSource: mojang`），离线账号只在本机文件（`skinSource: local`） |
| **皮肤库（攒下来的图）** | 跟这台电脑 | `<数据目录>/media/skinlib`，附 `_meta.json` | 这台机器上所有账号共用一份，谁都能打开、谁都能挑一张换到「当前目标账号」上；库本身不属于任何账号 |
| **实例 / 存档 / 游戏文件 / Java / 模组** | 跟这台电脑 | `<数据目录>/instances`、各实例下的 `saves`、`minecraft`… | 换账号不影响任何存档和实例；同一个实例可以被不同账号启动，世界还是那个世界 |

这么分的原因：皮肤是「这个人长什么样」，跟着身份走才对；存档、实例是「这台机器的进度」，跟着账号走就会出现「换个小号存档全没了」的结果。皮肤库只是素材抽屉，跟谁都无关，跟着电脑共享最省事。

对应到代码上的三条缝：`accounts:applySkin(id, srcPath, variant)` 是换皮肤的唯一入口，必须显式传账号 id，主进程按 id 找到账号再决定「上传到 Mojang」还是「只改本机文件」；`skinlibDir()` 只依赖 `userRoot()`，从不拼账号 id；实例目录、`saves`、`minecraft` 也都不含账号维度。

### 皮肤为什么纯原版也能生效

不是资源包，也不是模组，而是：启动前起一个本地 Yggdrasil 服务（随机端口），用 `authlib-injector` 作为 javaagent 注入游戏：

```
-javaagent:"<userData>/plugins/authlib-injector.jar=http://127.0.0.1:<port>"
-Dauthlibinjector.side=client
```

`authlib-injector` 属于 javaagent 层，不依赖 Forge/Fabric，所以原版直接可用。服务提供 `/`（元数据 + 公钥 + skinDomains）、`/sessionserver/session/minecraft/profile/{uuid}`（带 Base64 textures 与 `SHA1withRSA` 签名）、`/textures/{sha256}`（直接吐 PNG）。

已实测：签名可通过 `signaturePublickey` 校验，纹理回读与源文件字节一致。

需要说明一句：这条链路能"接上"，前提是注入器能把 authlib 里读皮肤的类 patch 掉。在 26.x 这类大改版上它可能打不到（诊断里的典型表现是"客户端一次 profile 请求都没有"），那时皮肤纹理根本不会经过本地服务——所以另有一条不依赖注入器的兜底：把皮肤打成 `AEL-Skin.zip` 资源包，替换默认玩家纹理。资源包的写入会回读校验，写不进去直接报错，不再出现"日志说成功、目录里没有"。

### 图标素材

界面控件（侧边栏、按钮、下拉）用内置的线性矢量图标；游戏相关内容用**项目自绘的像素方块**，风格统一、一眼能认出是哪种方块，但全部逐像素画成，不从游戏里提取：

- `assets/blocks/`：草方块、命令方块、圆石、金块这几个造型，加上 Fabric / NeoForge / OptiForge / 工作台等启动器侧的方块图标（自绘，48×48 / 64×64，随程序一起分发）
- 版本类型 → 草方块（正式版）/ 命令方块（测试版）/ 圆石（远古版）/ 金块（愚人节）
- 加载器 → Fabric / NeoForge / OptiForge 各自的方块
- 皮肤默认 9 个（Steve / Alex / Ari / Efe / Kai / Makena / Noor / Sunny / Zuri）

### 皮肤渲染

六个部位各由 6 个面片拼成立方体，UV 按原版贴图布局切。

**细手臂（Alex / slim）**：两只手臂都按 3 体素宽建盒，中心内收到 ±5.5，UV 起点不变（原版 slim 皮肤右臂区域第 54 列本来就是空白），所以窄臂会紧贴躯干而不是悬空；手臂第二层在 slim 下跳过，避免发丝/肤色叠加穿进躯干。

第二层同形外扩 0.5 体素、关闭背面剔除、alpha blend，并按纹理实际 alpha 判断该部位是否需要绘制。渲染器复用为头像特写（只画头部）。头像特写用 `interactive: false` 的静态模式：固定正面、不跟随拖拽也不自转，中心人物照常可拖拽旋转。

### 图标来源

- 版本类型、模组加载器的图标（`assets/blocks/`：Grass / CommandBlock / CobbleStone / GoldBlock / Anvil / NeoForge / Fabric / Egg…）是**项目自己画的像素图**：逐像素绘制，按启动器的用途裁成 48×48 / 64×64 固定尺寸，随程序一起分发。没有从 Minecraft 客户端里取任何贴图，也不包含任何官方游戏文件——这一点和开头的商标声明是一致的
- 侧边栏、按钮这类界面控件全部是手绘的线性 SVG（`renderer/index.html` 里的 symbol 集），不依赖任何图标字体
- Fabric、Forge、NeoForge、OptiFine、Quilt 等名称与标识属于各自的开发团队，这里仅用于指代对应的加载器，不表示任何隶属或授权关系

### 开启动画

- 纯黑底、居中图标（168px，圆角 34）、名称与标语分两段延迟淡入
- 最短停留 2.1 秒，之后 0.55 秒淡出并销毁节点，不占资源
- 1.4 秒有一次兜底：把图标与文字强制推到可见状态，避免在禁用动画或 GPU 受限的环境里出现「黑屏只有背景」的情况

### 稳定性

Java 探测里 `spawn` 在路径非法（JAVA_HOME 指到目录、半装残留的 JDK、路径含非法字符）时会**同步抛出**，而不是走 `error` 事件。现在的处理：

- `probe()` 内 try/catch 包住 `spawn`，异常直接当「这个候选不可用」
- 每次探测加 5 秒超时，坏掉不退出进程的 JDK 不会把探测卡死
- `detect()` 逐个候选独立 try/catch，一个坏不影响其余
- 前端 `boot()` 失败时渲染兜底页，不再是空白窗口

### 已知边界

- 换皮肤要**重启游戏**才生效（客户端只在进入世界时拉一次贴图）
- 离线注入的皮肤**只有自己看得到**，别人客户端不会连你的本地服务
- 皮肤链路按 authlib-injector 与 Yggdrasil 的公开协议实现，启动参数按原版启动器规范拼装；功能与交互参考同类启动器的通用做法，代码全部自行编写
- 液态玻璃要把「背后的页面」画成纹理喂给透镜，靠的是自己写的一层 DOM 快照：常规块、文字、圆角、背景渐变都在，但 `box-shadow`、锥形渐变、`::before/::after` 伪元素画不出来。所以玻璃层里的阴影会比默认样式淡一些，这是快照的取舍，不是 bug
- 玻璃要 WebGL2。虚拟机、远程桌面、老显卡的软件渲染下可能拿不到上下文，这时整个样式自动退回纯 CSS 近似（界面上还是那块胶囊，只是没有折射），不会报错也不会黑屏

---

## 配置文件位置

`%APPDATA%\ael\`（Windows）：

- `config.json` 账号、实例、壁纸、内存、Java 路径
- `media/` 上传的皮肤、披风、壁纸
- `plugins/authlib-injector.jar`
- `minecraft/` 游戏目录（`versions/`、`libraries/`、`assets/`）

## Modrinth 内容市场

下载页的「模组 / 资源包 / 光影」三个胶囊已接 Modrinth 真实接口：

- 搜索：`content:search` → `https://api.modrinth.com/v2/search`，按当前实例的游戏版本 + 加载器做 facets 过滤
- 版本列表：`content:versions`，按游戏版本 / 加载器筛选后按发布时间倒序
- 下载安装：`content:install`，取 primary 文件写入实例的 `mods/` `resourcepacks/` `shaderpacks/`，带 sha1 校验
- 已装列表 / 删除：`content:list`、`content:remove`（后端已就绪）

整合包（`.mrpack`）暂时仍是占位提示，下一版做多文件解析。

界面验收截图见 `docs/preview/content-mod.png`、`content-detail.png`、`content-shader.png`。

## 模组加载器

- **Fabric / Quilt**：直接读官方 meta（FabricMC / QuiltMC）的 loader profile，合并父版本 JSON、复制原版 jar 与 natives、补齐 profile 自带的库，纯 HTTP + 落盘，不跑安装器。
- **Forge / NeoForge**：从 Maven（优先 BMCL 镜像，其次官方）拉 `installer.jar`，调 `java -jar ... --installClient` 交给官方安装器，再合并 JSON。需要本机有对应大版本 Java（NeoForge 21 / Forge 17）。
- **OptiFine**：官方只给网页下载，启动器不代下载，提示用户手动装。
- 下载页版本详情里点加载器行的箭头可在线查版本列表，选好后「下载」会连加载器一起装。

## 整合包

- `.mrpack`（Modrinth）：读 `modrinth.index.json` → 按 dependencies 装原版 + 加载器 → 并发下载 `files` 并做 sha1 校验 → 解 `overrides` / `client-overrides`。
- 普通 `.zip`：自动剥掉外层公共目录后解压到游戏目录。
- 下载页「整合包」标签下可本地选文件，也可搜 Modrinth 在线整合包直接装。

## 微软正版登录

设备码（device code）流程，全部自写：

1. `login.microsoftonline.com/consumers/oauth2/v2.0/devicecode` 拿 `user_code`
2. 轮询 `token` 端点（`authorization_pending` / `slow_down` / `expired_token` 都单独处理）
3. Xbox Live `user/authenticate` → XSTS `xsts/authorize`（`XErr 2148916233` 无 Xbox 档案、`2148916238` 未成年）
4. `api.minecraftservices.com/authentication/login_with_xbox` → `/minecraft/profile`
5. 自动下载官方皮肤贴图；token 过期前用 `refresh_token` 静默续期，启动前刷新一次

**client_id 默认用内置标识，也可以自己注册**。默认三个公开标识轮流试（设置页列出完整 ID，可复制）；切换成「用自己的 ID」后必须自己注册（Azure → 应用注册 → 移动和桌面应用程序 → 启用公共客户端流），只存本机配置。选「用自己的 ID」又没填时，登录入口会直接引导你去配置，不会假装能用。

## 联机（陶瓦联机 Terracotta）

接入方式是官方推荐的 HTTP API（不是搬代码）：启动器把 Terracotta 官方发行包（`*-pkg.tar.gz`，约 10MB）下到 `userData/bin`，用 `--hmcl <portfile>` 拉起独立进程，读握手文件拿端口，之后只请求 `127.0.0.1:<port>` 的 `/meta` `/state` `/state/scanning` `/state/guesting` `/state/ide` `/panic`。

- 房主：游戏里「对局域网开放」→ 创建房间 → 轮询到 `host-ok` 展示邀请码与成员
- 房客：粘贴邀请码 → `guest-connecting/starting/ok`，成功后给直连地址（同时陶瓦会自动广播到多人游戏列表）
- 界面底部按 AGPL 例外条款标注了 Terracotta 的作者与许可

## 实例内的内容管理

每个实例有自己的目录：`versions/{id}/mods`、`resourcepacks`、`shaderpacks`、`saves`，互不干扰；libraries / assets 仍然全局共享。版本隔离默认打开，启动时 `--gameDir` 指向实例目录。

实例管理页（版本页卡片右上角的齿轮）：

- 模组 / 资源包 / 光影：列出文件、开关（改后缀 `.disabled`，文件本身不动）、删除（单次确认）、从本地导入
- 世界：列出存档，可删除、可打开实例文件夹
- 下载页装了东西会直接进当前选中的实例

**拖进去就能导入**：把 `.zip` / `.mrpack` 从资源管理器直接拖进启动器窗口（任意页面都行），松手就走导入流程——先认包（Modrinth `modrinth.index.json` / CurseForge `manifest.json` / MultiMC `mmc-pack.json` / 普通 mods 压缩包），认出来再确认实例名，然后自动装原版 + 加载器 + 铺文件。拖动过程中整窗覆盖一层「松手就导入整合包」的落点提示；拖进来的不是 `.zip` / `.mrpack` 会提示改用实例页的「导入文件」。

实现上的坑：Electron 32 起 `File.path` 没了，所以路径是在 preload 里用 `webUtils.getPathForFile()` 取的，再经主进程 `ui:dropped` 转回界面；`dragover` 必须 `preventDefault`，否则 Electron 会把文件当导航目标整页跳走。CurseForge 包里的模组文件要 `manifest.json` 里的 projectID/fileID 去官方接口下载，所以需要设置里填 API Key——没填也能导入，但只铺 `overrides/` 里的文件，模组会跳过并提示。

**前置依赖**：点下载时会先展开该版本的必需依赖树，弹层里逐条列出（二级及更深的标「二级前置 / 3 级前置」），可以勾选后一键安装，也可以点「去它页面」跳到那个前置的详情页（和 FCL 的交互一致）。前置没装就跳过安装，会提示风险但允许继续。

两个源都递归到底，不是只查一层：

- **Modrinth**：`modrinth.dependencyTree(versionId, {maxDepth:3})` 沿 `version.dependencies` 里 `dependency_type: required` 的项目继续往下走，装的时候一个 `content:installTree` 全装（已装的跳过）。
- **CurseForge**：CF 的文件只给 `modId`，没有版本号，所以 `curseforge.depTree(cfg, {version, gameVersion, loader})` 会按当前实例的游戏版本和加载器给每个前置挑一个适配文件，再读那个文件的 `dependencies` 继续递归（默认最深 4 层，按 modId 去重）。树算出来会缓存一份，`content:installCFDeps` 按勾选批量下载，同名文件跳过，单个失败不影响其它，最后返回「装了几个 / 跳过几个 / 哪几个失败」。找不到适配版本的前置会在弹层里标「没找到适配版本」并默认不勾选。

这解决的就是「装了个模组，它的前置装了，前置的前置没装」——以前 CF 只查一层 `content:cfDeps`，二级前置永远漏。

## 仍然没做的


## v10：列表信息质量 / 依赖递归 / 实例账号

- 实例内的模组、资源包、光影列表不再只显示文件名：主进程新增 `electron/core/jarmeta.js`，直接读 jar/zip 里的 `fabric.mod.json`、`quilt.mod.json`、`META-INF/neoforge.mods.toml`、`META-INF/mods.toml`、`mcmod.info`、`pack.mcmeta`，取名称、版本、加载器、简介、作者与内嵌封面（转 data URL，小于 700KB 才用），带 mtime+size 缓存。列表卡片改成「46px 封面 + 名称 + 版本·加载器 + 体积·简介」。读不到元信息的老 jar 才退回文件名。
- 下载页的项目列表同样用 Modrinth 真实项目封面（`project.icon_url`），带 `referrerPolicy="no-referrer"` 和加载失败兜底，行内补上 `by 作者`。
- 前置依赖从「只查一层」改为递归：`modrinth.dependencyTree(versionId, {maxDepth:3})` 会沿着 required 依赖继续往下走（A→B→C），弹层里二级前置标「（二级前置）」，「全部装好（含二级）」一次装完，已安装和循环依赖都会跳过。
- 实例可以单独绑定账号：实例目录的 `ael.json` 里写 `accountId`，实例页顶栏多一个账号胶囊（默认「跟随全局：xxx」），启动时优先用实例绑定的账号，没绑就回落到全局。

## v11：聚合搜索（Modrinth + CurseForge）

参考 FCL 下载页的信息密度，列表每行加了三样东西：

- **真实项目封面**：Modrinth 直接取 `icon_url`（真实在线上是 CDN 的 webp/png），CurseForge 取 `logo.thumbnailUrl`，启动器自己不画图标，只有读不到时兜底。
- **下载量 + 一句话简介**：按中文习惯换成「亿 / 万」，例如「4.12亿 次下载 · 现代渲染优化…」。
- **标签与来源徽章**：加载器（fabric / forge / neoforge）和类别（支持库、优化、光影…）做成小 chip，右侧一个绿色 `Modrinth` 或橙色 `CurseForge` 徽章，一眼看出这条来自哪个源。

搜索条左侧新增「聚合搜索」胶囊，可在 聚合 / Modrinth / CurseForge 之间切换；聚合时两边一起搜、按下载量混排。

CurseForge 部分（`electron/core/curseforge.js`）走官方 `api.curseforge.com/v1`，需要用户在「设置 → 账号与登录 → CurseForge API Key」填一个自申请的 Key（免费）。填了之后：搜索、版本列表、文件下载、前置（`relationType=3`，会用 modIds 批量补名字）都能用；没填就只用 Modrinth，不会报错打断。CurseForge 的整合包这一版还没接（它带了大量 projectID/fileID 重定向），先只支持 Modrinth 的 `.mrpack`。

## v12：本地内容也走「项目自己的图」（读 FCL 源码后的对齐）

翻了 FCL 的 `ui/manage/LocalModListAdapter.kt` 和 `fclcore/mod/modinfo/*`，它的做法不是只从 jar 里抠图，而是两步：

1. 先用 `ic_cube` 占位，同时后台拿本地文件的 **sha1** 去 `RemoteModRepository.getRemoteVersionByLocalFile()` 反查（Modrinth 对应 `GET /v2/version_file/{sha1}?algorithm=sha1`），拿到 version → project，再用 `Glide` 加载 `mod.iconUrl`，顺手把标题换成项目正式名。
2. jar 里如果自带 `icon` / `logoFile` / `pack.png`，也可以直接用。

AEL 现在两层都做了：

- `electron/core/jarmeta.js`：fabric.mod.json 的 `icon`、quilt.mod.json 的 `icon`、Forge/NeoForge 的 `logoFile`、旧版 `mcmod.info` 的 `logoFile`、资源包的 `pack.png`，都从压缩包里直接读出来转 data URL。
- `electron/core/remoteicon.js`：新增。按 sha1 反查 Modrinth，拿回项目 **icon_url、正式名称、slug、projectId**；结果缓存在 `userData/cache/modicons.json`（命中 7 天、未命中 6 小时负缓存），并发 4、整批 12 秒封顶，不阻塞列表首屏。
- 实例内列表先立刻返回内嵌 meta，主进程在后台查完通过 `content:icons` 推给渲染层，前端按文件名就地替换封面和标题（和 FCL 的逐行异步加载一样，不会整页闪）。
- 整合包实例：安装时把 Modrinth 项目图标下载到 `%APPDATA%\ael\media\packs\{实例}.webp`，版本列表的实例卡片显示这个图标，而不是加载器小方块。

CurseForge 的指纹反查（`POST /v1/fingerprints/432`）需要自己算 Murmur2 指纹，这一版先只接 Modrinth 反查；填了 CurseForge Key 后下载页和前置照旧可用。

## v13：三处实测 bug 修复

1. **关掉版本隔离后内容装错目录**：`contentDir()` 现在跟着 `versionIsolation` 走 —— 隔离开 = `versions/{id}`，关 = 全局 `gameDir`。存档目录、打开文件夹、实例内列表读的也都是同一个基准，和 `launch.js` 里 `--gameDir` 指向保持一致。之前关隔离时文件写进 `versions/{id}/resourcepacks`，游戏却读 `minecraft/resourcepacks`，所以装了不生效。
2. **内容页实例提示被裁 + 重复**：实例名等于版本号时不再打印两遍；提示条加 `flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;max-width:38%`，超长时省略而不是顶出面板，`title` 里放全文。
3. **加载器版本弹窗**：不再只给最新 4 个、也不再用一排按钮（`0.20.0（测试）` 就是被按钮宽度截断的）。改成可滚动的单选列表：全部版本都在，稳定/测试写在副标题而不是塞进名字，超过 10 个自动出现筛选框（Fabric 对 1.16.5 的四十多个版本可以直接滚或搜）。

## v14：账号列表头像

- 账号卡片最左侧原来的黑色单选圆点换成 **玩家皮肤头部头像**（44px，2D 从皮肤图里裁 8×8 脸 + 8×8 帽子层叠上去，最近邻放大，和启动页那颗头同一张皮肤）。
- 选中状态的表达从圆点改成 **头像描边**（2px 深色环）+ 卡片高亮。
- 读不到皮肤（文件被删、路径是 `/media/...` 这类 web 路径、微软账号还没拉到皮肤）时，自动退回内置 `assets/skins/steve.png` 的头部，再退一层才用肤色渐变占位，不会出现空白方块。
- `media:dataUrl` 现在也接受 `/assets/...`、`/media/...` 这两种渲染层路径，先映射回真实文件再读，避免相对路径读失败导致头像空白。

## v15：翻页、加载器互斥、皮肤渲染修正

- **下载页翻页**：搜索/整合包/模组/资源包/光影列表以前一次 24 条、滑到底就没了。现在底部固定一条玻璃翻页条：左箭头上一页、右箭头下一页，中间「第 N 页 · 本页 X 个 / 共约 Y 个」；首页左箭头变灰不可点，末页右箭头同理。翻页走 Modrinth 的 `offset` / CurseForge 的 `index`，不复用第一页数据。换关键词或换下载源会自动回到第 1 页。
- **版本详情不再截断**：项目页里的版本列表以前 `slice(0, 30)`，改为全列，靠列表自身滚动。
- **加载器互斥**：Fabric / Quilt 与 Forge / NeoForge 互斥，OptiFine 与 Fabric / Quilt / NeoForge 互斥。选了其中一个，其余的副标题会变成红字「与 Fabric 不兼容」并禁用选择按钮，不再显示「不安装」误导人；同时只能挂一个加载器，选新的会清掉旧的。
- **皮肤渲染**：`skin.js` 左右侧面贴图被镜像了（模型面朝 +Z，玩家右手边是 -X，所以 -X 该用贴图 (0,8) 的 right 区）。已交换，实测头正面蓝、左手边绿（16,8）、右手边红（0,8）、顶面品红，位置都对。
- **细手臂**：上传皮肤后弹一次「Alex 细手臂 / Steve 粗手臂」，选完写进账号的 `variant`，预览立即用 3 像素窄臂重建；不再是上传 slim 皮肤却按 classic 渲染。

## v15：翻页 / 加载器互斥 / 皮肤两侧 / 安装报错

- **列表翻页**：内容市场一页 24 条，列表底下固定一条玻璃翻页栏「‹ 第 N 页 · 本页 X 个 / 共约 Y 个 ›」。右侧箭头下一页、左侧上一页，到边界自动置灰；换关键词、换下载源、换标签都会回到第 1 页。详情页的版本列表也不再 `slice(0,30)` 截断，能一直滚到底。
- **加载器互斥**：Fabric / Quilt / Forge / NeoForge / OptiFine 只能挂一个。选了其中一个，其它按互斥表把状态改成红字「与 Fabric 不兼容」并禁用箭头和移除按钮（Fabric↔Forge/NeoForge/OptiFine，Quilt 同 Fabric，Forge↔NeoForge）。之前可以同时挂多个，装出来必崩。
- **皮肤左右贴图**：三视图实测过，原来 `+X` 面用了 (0,8) 那块「右」，`-X` 面用了 (16,8)「左」，模组面朝 +Z 时玩家的右手在 -X，所以两侧是反的。现在 -X 用 right、+X 用 left，后脑和顶面也确认过朝向。
- **细手臂**：上传皮肤后多一步确认模型（Alex 3 像素 / Steve 4 像素）。皮肤文件本身都是 64×64，光看文件分不出来，之前一律按 classic 渲染所以始终粗手臂；确认后写入账号 `variant`，预览和下次启动都按 slim 走。
- **安装报错**：
  - `ENOENT ... .part`：并发 32 个资源文件同时建目录，Windows 上偶发目录还没就绪。`net.download` 现在每个地址最多重试两次、每次写文件前重新 `mkdir`，仍失败才上抛。
  - `HTTP 404`：Forge/NeoForge 的 installer jar 只试了 BMCL 一个镜像和官方 maven。现在按「BMCL → 备用镜像 → 官方 maven」逐个试，并把 NeoForge 1.20.1 的版本号前缀特判成 `47.x`（其余版本仍按 minor 走）。

## v15.1：陶瓦联机修复 + Java 自动安装

- **陶瓦 `invalid distance code`**：这个报错来自 gzip 解压，说明陶瓦内核包下载不完整（被代理/CDN 截断，或拿到的其实是错误页）。现在：
  - 下载完先 `zlib.gunzipSync` 做一次完整性校验，坏包直接删掉重新下一次，两次都坏才报错，并提示可以手动把内核放进目录；
  - 拿内核地址不再只依赖 GitHub API（被限流时返回 403，之前的兜底文件名和真实资产名对不上，会 404）。现在改为「API → `releases/latest` 的 302 tag → 发行页 `expanded_assets` 里的真实文件名」三级回退，`terracotta-0.4.2-windows-x86_64-pkg.tar.gz` 这种命名能准确命中；
  - 内核有了真正的 `bin/terracotta`，`--hmcl` 握手正常，实测起进程 1 秒内写端口文件、`/meta` 200。
- **Java 运行时自动安装**（对齐 FCL 的行为）：`javaauto.js` 接进了三条链路，本地没有合适 Java 时静默下载 Temurin JRE 并用它，不再要求用户配环境变量。
  - 启动游戏：`launch.js` 读版本 json 的 `javaVersion.majorVersion`（没有就 8），系统里没有正好/更高的版本就调 `javaauto.ensure`；
  - 装加载器：Forge / NeoForge / OptiFine 跑 installer 前也一样，缺 Java 先装（NeoForge 要 21，其余 17）；
  - 安装包统一放 `{userData}/java/jre-{major}`，下载缓存在 `{userData}/cache`；Windows 用 zip（`tar -xf`，回退 PowerShell `Expand-Archive`），macOS/Linux 用 tar.gz，装好会跑一次 `java -version` 验证。
- 启动胶囊在装 Java / 下载运行库时显示进度文字，不再是干等。

## v16：联机下载兜底、Java 提示与安装失败、数据目录迁移

- **皮肤**：确认皮肤已经对齐（正面 8×8 脸区、两侧 (0,8)/(16,8)、顶 (8,0)、底 (16,0)），并补上了两类以前会显示“错位”的皮肤：高清皮肤（128×128 等，之前按 64 换算所以整块贴图偏一半）和 64×32 老皮肤（左臂/左腿由右臂/右腿镜像生成，不再整条空白）。三种尺寸渲染结果逐像素一致。
- **联机下载**：`fetch failed` 是 GitHub 不可达。现在内核地址会依次尝试 `github.com` → `ghproxy.net` → `gh-proxy.com` → `mirror.ghproxy.com`，每个地址仍做 gzip 完整性校验；全部失败时错误卡片上多一个「手动导入内核」按钮，可以直接选自己下好的 `terracotta-*.tar.gz` / `terracotta.exe`，自动解包放到 `bin/terracotta`。上次留下的半截内核（<1MB）会先删掉再下。
- **Java 不再“报失败却还在下”**：同版本 Java 的安装任务合并成一个（设置页的「自动安装」和启动时的自动安装不会并行跑两份），下载失败会 abort 连接、删掉 `.part` 与半截缓存再报错；失败后不会再出现“进度条还往前走”的错乱。
- **缺 Java 先问再装**：安装原版/加载器/整合包时、以及点启动时，如果本机没有对应大版本的 Java，会先弹「这个版本需要 Java X，是否一起安装」，确认后才下载（约 45MB，装到启动器自己的数据目录），拒绝则先跳过、下次再问。
- **数据目录跟着软件走**：默认数据根目录从 `%APPDATA%` 改成 **软件本体所在目录的 `AnvilExplorerData`**（不可写时自动退回 AppData）。之前的 minecraft、缓存、Java、图片、插件都放这里。
- **一键迁移**：设置 →「数据目录」显示当前路径，点「迁移」把 minecraft（含存档/模组/资源包/光影）、cache、java、media、plugins 全部复制到软件目录；也可以点齿轮自己选目录。复制完成写配置、**重启后生效**，旧目录不自动删。

## v17：修首次启动白屏（store 循环依赖）与便携版数据目录

- **首次启动白屏**：`userRoot()` 里直接 `store.get('dataRoot')`，但 `store` 本身是用 `userRoot()` 算出来的配置路径创建的，形成循环；首次启动 `store` 还是 `null`，直接抛 `Cannot read properties of null (reading 'get')`，窗口白屏、`AnvilExplorerData` 也不会建。现在改成 `store && store.get ? store.get('dataRoot') : null`，没 store 时先走默认目录，再创建 store。
- **便携版数据被写进 %TEMP%**：便携版会把程序解到临时目录运行，`app.getPath('exe')` 指向的是临时目录，数据会随临时目录一起清掉。新增 `appBaseDir()`：优先 `process.env.PORTABLE_EXECUTABLE_DIR`，再退回 `path.dirname(app.getPath('exe'))`；`data:info` 里也带上 `portable` 标记。

## v18：内置 Java 运行时与联机内核（不依赖 GitHub / Adoptium）

- `vendor/java/` 内置 Windows x64 的 Temurin JRE **8 / 17 / 21 / 25**（`jre-8-win-x64.zip` 等）。`javaauto.ensure()` 先找内置包，命中就本地解压（`adm-zip`，不需要系统 tar），完全不联网；没有对应版本才走原来的下载逻辑。
- `vendor/terracotta/` 内置 `terracotta-0.4.2-windows-x86_64-pkg.tar.gz`。联机准备内核时优先用它解出 `bin/terracotta.exe`，GitHub 连不上也能联机；内置包损坏才回退到镜像下载/手动导入。
- `package.json` 增加 `extraResources: [{from:"vendor",to:"vendor"}]`，打包后运行时从 `process.resourcesPath/vendor` 读取；开发态从项目 `vendor/` 读取。
- 新增 `scripts/fetch-vendor.js`：一条命令重新拉齐四个 JRE 和最新联机内核，版本升级时用。
- 顺手修了 `ensureBinary` 把日志函数当进度回调传的旧 bug（会导致进度条输出成一段文字）。

## v19：安装面板「隐藏」改成右下角进度球

- 点安装浮窗的「隐藏」不再只是 `display:none`，而是收成右下角一个 58px 的小圆球（和主界面同风格的白色玻璃 + 环形进度），球心显示百分比，`onTaskProgress` 会持续刷新。
- 点圆球把原来的安装面板叫回来，球自动消失；安装结束（`done()`）时球和面板一起清掉，不会留个 0% 的球在角落。
- 同时把 `ensureBinary` 原来把日志当进度回调传的 bug 修了（v18 已提，这里对齐说明）。

## v20：安装面板统一（游戏 / 模组 / 整合包）

- 之前 `taskFloat` 只在「下载版本」这一条流程里用，模组/资源包/光影、前置一键装、整合包都没有面板，只弹个 toast，进度无处可看。
- 现在浮窗挪到 `ui.js` 统一导出 `taskFloat(title)`，所有安装入口都套上：原版/加载器安装、内容市场装模组/资源包/光影、Modrinth 整合包、本地 `.mrpack` 整合包。
- 任何一个安装任务都能点「隐藏」收成右下角进度球（环形百分比），点球恢复面板；任务结束面板和球一起清掉，不会多任务互相覆盖。
- 进度监听也收拢成一份（`ui.js`），不会出现两处监听抢同一个 task:progress。

## v21：下载页加载兜底（刷新 + 卡住重试）

- 内容市场搜索栏右侧固定加一个刷新按钮（`refresh` 图标），点一下回到第 1 页重新拉当前关键词/来源/实例的组合，不用退出页面或重开启动器。
- `load()` 里加了 6 秒看门狗：超过 6 秒列表还没出结果，会在加载动画下面出现「重新加载」按钮；点它重新发起同一次请求，成功/失败都会清掉定时器，页面切走时也会清理，不会留孤儿按钮。
- 这个重试只重发前端请求，不动已装到一半的文件；如果是在装某个模组时卡住，仍然看安装浮窗（右下角进度球），那个走的是主进程下载。

## v22：启动失败不再「静默消失」

- 启动前先校验：classpath 里每个库都必须存在，缺库直接报「实例缺少 N 个运行库」并列出前几个文件名；`natives/` 为空时会从 libraries 里的 natives 包（adm-zip）补解一次，避免 1.13+ 因缺 LWJGL 本地库闪退。
- 支持 `inheritsFrom`：带父版本的 json（部分整合包/加载器）在启动时与父 json 合并 libraries / arguments / assetIndex / mainClass / javaVersion，不再只拿半份清单去拉 JVM。
- 进程退出会回报：main 监听 `exit`/`error`，非 0 退出把最后 40 行日志通过 `launch:crash` 发给界面，开始页用弹窗展示并提示完整日志路径 `数据目录/logs/launch-latest.log`；启动成功不再误报。
- 每次启动都会把完整命令行 + 末尾日志写到该文件，排查「换了启动器就起不来」这类问题时有据可查。

## v23：authlib-injector 坏包导致「退出码 1」修复

- 现象：启动弹窗 `Error opening zip file or JAR manifest missing: ...\AnvilExplorerData\plugins\authlib-injector.jar`，JVM 直接 `Error occurred during initialization of VM`，游戏没起来。
- 根因有两处：① 旧缓存里留着上次没下完的坏 jar，`net.download` 见到目标文件已存在就直接跳过，坏包永远修不掉；② 传给 JVM 的 `-javaagent:"路径=地址"` 带了引号，走 `spawn` 时引号会被当成路径的一部分。
- 现在 `skin.js` 新增 `jarLooksValid()`：大小 > 100KB、文件头是 `PK`、能读到 `META-INF/MANIFEST.MF` 三条都过才算可用；不可用先删掉旧文件再重下（官方地址 + 镜像回退），下完再校验一次，还是坏就删掉。
- 拿不到可用注入器时 `ensureAuthlibInjector` 返回 `null`，不再抛错拖垮启动；`main.js` 检测到 `null` 就跳过注入并写日志——游戏正常启动，只是这次离线皮肤不生效。
- `-javaagent` 参数去掉引号，避免 JVM 报打不开 jar；启动失败日志仍会写进 `数据目录/logs/launch-latest.log`。

## v24：Java 运行时可挑可选（内置标记 + 导入 + 实例级切换）

- 缺 Java 时不再只有「确认下载」一个按钮：会弹出 Java 选择面板，列清楚每个版本从哪来——内置的 8 / 17 / 21 / 25 打「内置」标签（随启动器带，解压即用、不用联网），本机扫到的打「本机」，手动导进来的打「已导入」，还没解压的内置版本标「待安装」。
- 选一个点「确定并安装」，内置版本直接解压（进度在安装浮窗/右下角进度球里），解压完立刻切成这个 Java；面板底部还有「导入 Java…」，直接选本机的 java.exe，探测出版本号后存进配置，下次还能选。
- 设置页的 Java 行换成「切换 Java」，打开同一套面板，可以选「自动选择」或指定某一份；选完立即生效并写进配置。
- 开始页实例行下面多了一行 Java 显示（如「Java：jre-17/bin/java.exe（本实例）」），点一下就只给当前实例换 Java，存在实例的 ael.json 里（`javaPath`），启动时实例的优先级高于全局设置。
- 启动前的检测也改了：如果已经指定过 Java（实例或全局）且路径有效、版本够用，就不再弹「本机没有 Java」，避免每次启动都被拦。
- 新增主进程接口：`java:list`（内置/已解压/系统/已导入全量清单）、`java:install`（指定大版本装）、`java:import`（导入探测）、`java:select`（全局切换）、`instance:setJava`（单实例切换）。

## v25：三个致命 bug（离线账号 / 大文件下载 / 内置 Java 看不见）

1. **离线账号启动必崩**：`launch:start` 之前用 `finally { setTimeout(() => ygg.close(), 500) }`，spawn 完 JVM 半秒就把本地 Yggdrasil 关了。authlib-injector 是等 JVM 起来、类加载时才去拉 metadata，结果 `Failed to fetch metadata: Connection refused`，直接退出码 1。现在改成挂到子进程的 `close` 上（游戏退出才关服务），launch 失败时才立刻收摊。
2. **大文件下载被写坏**：`net.js` 里 `Readable.fromWeb(res.body)` 既 `.on('data')` 统计进度、又交给 `pipeline` 落盘，同一个流消费两次，字节错乱（Temurin 46MB 大小对但 `gzip -t` 报 invalid compressed data，陶瓦报 invalid block type）。改成管道里插一个 `Transform` 计数，下载完再校验 `loaded !== total` 就报错删包；开了 gzip/br 传输时用 `content-length` 比不了，只跳过这层校验。没有 sha1 的包如果已存在但大小为 0 或小于 `minSize`，一律当坏包重下，不再「点重试永远同一个错」。
3. **内置 Java 装了等于没装**：`java.js` 的 `candidates()` 只扫系统目录，从不看 `<userRoot>/java/jre-*` 和 `vendor/java`，所以解压完 jre-17 依然显示系统里那份 Java 11。现在 `setRuntimeRoots()` 把启动器自己的运行时目录注入探测（也扫 resources/vendor/java 下解压出来的 jre），探测结果带 `source: launcher|system`。
4. **启动前按版本校验 Java**：`launch.js` 的 `ensureJava` 不再「配置了就用」——指定的路径也会 `probe` 一次，8/11 这类老版本必须 major 完全相等，17 之后才允许向上兼容；不满足就换合适的或按 major 自动解内置包。`java:check` 的「有没有 Java」也改成同一套规则，避免明明只有 Java 11 却放行 1.16.5。

## v26：加载器实例 `ClassNotFoundException: ...KnotClient`

- 现象：Fabric 实例启动到主类阶段退出码 1，日志里 authlib-injector 已经跑起来了（说明 Java、jvm 参数、注入器都正常），但 `找不到或无法加载主类 net.fabricmc.loader.impl.launch.knot.KnotClient`。
- 根因是父子版本合并在两处都写错，加载器的库被整批丢掉：
  1. `install.js` 的 `collect()` 判断的是 `json.inheritFrom`（少一个 s），而 Mojang 字段叫 `inheritsFrom` —— 加载器 profile 从来没进过合并分支，写盘的 json 只有自己那几行。
  2. `launch.js` 的合并写反了：`own` 是子版本自己的库名集合，却拿它去过滤子版本 `!own.has(...)`，结果子库全被丢掉，只剩父版本的库。`KnotClient` 在 fabric-loader 的 jar 里，classpath 上没有，自然 ClassNotFound。
- 现在 `collect()` 正确合并：子版本的库全部保留，父版本里同名的那几份让给子版本；`arguments.game` / `arguments.jvm` 也做拼接（之前会被子版本整体覆盖，丢掉 `--username` 之类的参数）。合并完删除 `inheritsFrom` 字段再落盘，避免启动时二次继承把参数拼两遍。
- `launch.js` 同样的合并逻辑也改正了，所以**已经装好的旧加载器实例不用重装**，启动时会自己把父版本的库补齐。
- 验证：用父 `26.1.2` + 子 `fabric-loader-0.20.0-26.1.2` 的假版本目录跑合并，结果 mainClass 是 KnotClient、libraries 同时含父库与 fabric-loader / asm、game 参数与 jvm 参数都在、`inheritsFrom` 已清掉。

## v27：自定义皮肤在游戏里不生效

- **最要命的一处**：离线账号启动时传的是 `--userType legacy`。这个值下客户端不走标准 profile 拉取流程，authlib-injector 根本拦不到，游戏里永远是默认皮肤。现在离线账号统一用 `mojang`（微软账号仍是 `msa`）。
- **高清皮肤被原版忽略**：上传 128×128 这类皮肤，原版客户端只认 64×64。现在启动前用 `nativeImage` 规范成 64×64（64×32 老皮肤保持原样），上传时也会提示「高清会自动压缩」。
- **纹理地址带版本参数**：`/textures/<hash>?v=<启动时间>`，避免客户端抱着上次失败时的缓存不放。
- **补齐 authserver 端点**：`/authserver/authenticate`、`/refresh`、`/validate`、`/invalidate` 之前都是 404，客户端会把 token 判成失效、放弃 profile 属性。现在返回 accessToken `0` 与 selectedProfile。
- **皮肤链路单独留日志**：每次启动清空并写 `数据目录/logs/skin-latest.log`，记录 profile 请求、纹理哈希与尺寸；启动 40 秒后自检一次——一次 profile 请求都没有，就在日志里明说「注入器可能没生效」。

## v29

- 皮肤：上传/保存时统一压到 64×64（64×32 老皮肤保持），高清图会被原版当成没有皮肤
- 启动前对旧账号的皮肤文件做一次规范化，缩好后落盘并改账号指向，避免每次启动重算
- 补 `-Dauthlibinjector.yggdrasil.prefetched=<base64>`，并把 `-javaagent` 的地址补上尾斜杠（与 FCL/HMCL 一致的做法）
- 新增本地皮肤兜底：`resourcepacks/AEL-Skin.zip` 替换默认 Steve/Alex 纹理，并自动写进 `options.txt` 的启用列表；注入万一不生效，自己看到的仍是自己的皮肤
- 新增 `logs/skin-latest.log`：记录皮肤尺寸、本地 Yggdrasil 状态、profile 请求次数，以及 40 秒无请求的告警
- 新增 Windows 输入法处理：对游戏窗口调用 `ImmAssociateContext(hwnd, NULL)` 解绑输入法（只影响该窗口，不改系统设置），由一个小守护进程每 3 秒复查句柄，全屏切换或窗口重建后重新解绑，直到游戏退出；启动器启动后主动让出焦点
- 设置 → 启动器设置新增「游戏窗口关闭输入法」开关（默认开启）

## v28：许可证改为 GPL-3.0

- `package.json` 的 `license` 从 `MIT` 改为 `GPL-3.0-only`。
- 根目录新增 `LICENSE`（GNU GPL v3 官方全文）与 `LICENSE.txt`（同内容，给 NSIS 安装器的许可页用），`build.files` 已把两份都打进安装包。
- NSIS 安装向导新增许可页（`build.nsis.license = LICENSE.txt`），安装时会展示 GPLv3 全文。
- 设置页「启动器设置」新增「关于」区块，写明版本、GPL-3.0、许可证文件位置以及第三方组件各自的许可。
- README 顶部新增「许可证」章节，说明分发义务（随附许可证与源码）与第三方组件（three.js MIT、Terracotta AGPL-3.0、Temurin JRE GPLv2+CE、authlib-injector GPL-3.0）。

## v30：对着 FCL 源码重做离线皮肤，输入法改成"临时改热键"

这一版不是再猜参数，而是把 FCL（`FCL-Team/FoldCraftLauncher`，GPL-3.0，只读参考、没有拷贝代码）的那套离线皮肤实现逐项读完，把能用的组合对齐过来，并补齐新版客户端会走的端点。

- **聊天签名与账号类型**：装好注入器时 `--userType` 直接用 `msa`（FCL 的 `OfflineAccount.logIn()` 就是 `USER_TYPE_MSA`）；没装注入器时仍用 `mojang`，避免客户端去请求微软接口。
- **注入参数只留两条**：`-javaagent:<jar>=http://127.0.0.1:<port>` 与 `-Dauthlibinjector.side=client`。去掉了 `prefetched`（FCL 不用；注入器若解析失败会直接初始化失败）和多余的尾斜杠。另外加 `-Dauthlibinjector.debug=verbose`，注入器会写 `authlib-injector.log`。
- **profile 不再挑 UUID 写法**：`/sessionserver/session/minecraft/profile/*` 一律返回本角色，32 位、带连字符、大写都认（之前只认 32 位小写，客户端换一种写法就是 404，皮肤直接没了）。
- **补齐 `api.minecraftservices.com` 被重定向后的端点**：`/minecraftservices/minecraft/profile`（含 `skins` / `capes` 数组、`variant` 为 `CLASSIC`/`SLIM`）、`/profile/skins`、`/profile/capes`、`/player/attributes`、`/publickeys`、`/player/certificates`，其余 `/minecraftservices/*` 返回 204。旧版客户端走 sessionserver，新版会走这一套，缺了就只能看到默认皮肤。
- **纹理响应头按规范补齐**：`Etag`、`Cache-Control: max-age=2592000, public`，纹理 URL 不再带 `?v=`（换皮肤时内容哈希本身就变了）。
- **`hasJoined` 按规范**：没有 `username` 参数返回 204，名字不匹配也 204，不再无脑返回完整 profile。
- 顺手补了老式的 `/skins/MinecraftSkins/<name>.png`。
- **新增「皮肤诊断」**（设置 → 全局游戏设置）：一次列出账号、皮肤文件、注入器路径、游戏目录、`AEL-Skin.zip` 是否生成、`options.txt` 里的 `resourcePacks` 实际内容，再加上本次启动的 `skin-latest.log` 尾部与 `authlib-injector.log` 尾部。

输入法（Ctrl+空格 跳不起来）：

- 之前只对窗口 `ImmAssociateContext(hwnd, NULL)`。但 Ctrl+空格是系统级的中英切换热键，在按键进入窗口之前就被 TSF 吃掉了，解绑窗口治不了它。
- 现在启动游戏时**临时**做三件事：备份并清空 `HKCU\Control Panel\Input Method\Hot Keys\00000010` 的 `Key Modifiers` / `Virtual Key`（就是 Ctrl+空格）；把 `HKCU\Keyboard Layout\Toggle` 的 `Hotkey` / `Language Hotkey` / `Layout Hotkey` 设为 3（关闭输入法热键）；游戏窗口出现后解绑 IME 并把这个窗口切到 0409 键盘布局。
- 游戏进程退出后脚本自动写回原值；如果启动器被强杀没来得及恢复，设置页有「恢复输入法热键」按钮一键还原。
- PowerShell 改成写到 `数据目录/cache/ael-ime.ps1` 再用 `-File` 执行，避免 `-Command` 里的 here-string 被转义搞坏；过程写在 `cache/ime-latest.log`，启动器主日志会提示成功或没等到窗口。

## v31：许可证改为 AGPL-3.0

- 许可证从 GPL-3.0 换成 **AGPL-3.0**（SPDX：`AGPL-3.0-only`）。GPL 只管「分发」，把程序改成网络服务供人使用、却不分发副本，GPL 第 13 条补不上这个缺口；AGPL 第 13 条（Remote Network Interaction）要求：通过网络与用户交互时必须向这些用户提供 Corresponding Source。
- `LICENSE` 与 `LICENSE.txt` 换成 AGPL v3 官方全文（661 行，34,523 字节，取自 gnu.org）；NSIS 安装许可页照旧读 `LICENSE.txt`。
- `package.json` 的 `license` 字段、`app:bootstrap` 返回的 `license`、设置页「关于」区块全部改为 AGPL-3.0，并写明第 13 条的义务。
- README 的许可证章节重写：说明为什么选 AGPL、分发与网络服务两种场景下的义务、第 13 条与 GPLv3 代码组合的兼容路径；顺带把 authlib-injector 的许可证标注修正为 AGPL-3.0（附 AUTHLIB-INJECTOR 例外）。

## v33：皮肤资源包不再"说成功"，微软登录变成填一次

三个反馈各打一处：

**皮肤资源包（离线皮肤的第 5 次反馈）**
- 之前 `skinpack` 里所有 `catch` 都是空的，写失败也当成功——这正是"日志说已生成、目录里没有"的来源。现在 `build()` 写完逐个校验：文件在不在、字节数有没有比皮肤还小，不对就抛错；`enable()` 写完回读 `options.txt`，确认 `file/AEL-Skin.zip` 真的在启用列表里，不在就抛错。异常写进 `logs/skin-latest.log`，不再吞。
- 启动日志把资源包的**绝对路径 + 字节数 + 条目数**打出来，`options.txt` 是新建还是更新也标出来。
- 设置页「皮肤诊断」旁边新增**重建皮肤资源包**：不启动游戏，立刻写两个候选目录并回报每个目录的结果（成功给路径/字节/条目，失败给原因）。这样可以先确认包落地，再谈注入器。
- 诊断里资源包那段补了字节数与"是否真的在 options.txt 里启用"。

**Ctrl+空格**
- 跳跃已经好了，剩下的是双入口的闭环：设置页新增「当前状态」——读 `cache/ime-hotkey-backup.json` 判断热键是否被临时改写，旁边两个按钮「立即关闭切换」「恢复输入法热键」，点完立即刷新状态。

**微软 client_id（体验断层）**
- 新增 `electron/clientid.js`，取值顺序：设置页手填 > 环境变量 `AEL_CLIENT_ID`。启动器不预置、也不写回任何打包配置。
- 粘贴容错：整段「应用程序(客户端) ID：xxxx」也能识别，自动抠出 GUID。
- 账号页弹窗改成「还差一个 client_id」，带**打开 Azure 申请页**和「两步就能拿到」说明；文案里直说：不能用别人启动器注册的 ID（会被吊销），自己注册一个填进去就行。
- **关于「社区通用 client_id」**：说法是真的，来源是 HMCL 早期用过的微软官方启动器 ID `00000000402b5328`。但 2026-12 实测，拿它请求 `POST login.microsoftonline.com/consumers/oauth2/v2.0/devicecode` 返回 `AADSTS700016`（应用已不在目录里），这条路已经死了。所以 AEL **不做失效 ID 兜底**——塞进去只会让用户点登录先撞一个看不懂的报错。

## v32：资源包兜底真的落地，输入法双向入口

上一版诊断暴露了一个乌龙：日志写「已生成/更新本地皮肤资源包并启用」，但游戏目录里根本找不到 `AEL-Skin.zip`，`options.txt` 也不存在——包写到了游戏不读的那个目录里。

- `AEL-Skin.zip` 现在同时写进 **实例目录**（`versions/<id>`）与 **游戏根目录**（`minecraft`），写完后校验文件是否真的存在并记录字节数；`options.txt` 的 `resourcePacks` 启用列表两处都写。
- 资源包覆盖的纹理路径加全：`entity/player/wide|slim/{steve,alex,ari}.png`（1.19.3+）与老的 `entity/{steve,alex}.png`。
- 启动日志改成实时落盘到 `logs/launch-latest.log`（每 400ms 刷一次，退出时追加退出码与启动命令），不再只在崩溃时写一份。
- 「皮肤诊断」新增：两个候选目录各自的资源包与 `options.txt` 状态、**启动日志里与注入器相关的行**（`Authentication server`、`agent`、异常等）。诊断截图显示：注入器确实加载了、metadata 请求也到了本地服务，但客户端 40 秒内一次 profile 都没请求——问题不在响应内容，而在客户端没走这条链路，需要靠启动日志里的注入器输出继续定位。
- 输入法设置变成双向：除了「恢复输入法热键」，新增「立即关闭切换」——不启动游戏也能马上把 Ctrl+空格 的中英切换关掉（脚本 `-ApplyOnly` 模式，改完即退出）。

## v39：一次只装一件事，并且不再替用户装 Java

这一版的起因是三句抱怨，都指同一类问题：**流程里存在"没人按的按钮"和"用户没要求的动作"**。

### 1. 装整合包时不再顺手装 Java

`loaders.resolveJava()` 以前找不到合适的 Java 会调 `javaauto.ensure()` 自己拉一份 Temurin JRE，日志里刷「没有 Java 21，先自动安装 Temurin JRE 21」。用户看到的就是「装个整合包怎么还在下 Java」，而且这一步经常比安装本身还慢。

现在只使用**已经装好的**（设置里指定的 → 内置 JRE → 系统里的），一个都没有就直接报错并说明去哪选：

> 没有可用的 Java 21：装这个加载器要用 Java 21，请到「设置 → Java 运行时」里选一个（内置的 8/17/21/25 都能直接启用），装好后再点一次安装

### 2. 导入不再"一直被取消"

两个原因叠在一起：

- 主进程三个整合包 handler 全都写死 `taskSignal('modpack')`，同一个 key 第二次进来会先 abort 旧的，于是第一次导入立刻弹「已取消导入」。
- 前端没有互斥，连点几次就会连续 abort 好几次，看起来就是"点一下取消一下"。

现在：

- 每次导入带独立任务 id（`modpack-<时间戳36进制>`），进度和取消都按 id 走，互不干扰；主进程读 `payload.taskId`，没传才回落到默认值。
- 前端 `importpack.js` 用模块级 `busy` 做单飞锁，导入进行中再点会提示「正在导入，等它装完或者先点取消」，不再新开任务。
- 下载页在线装整合包（`content.js`）复用同一把锁（`acquireImport` / `releaseImport`），两条路不会互相踩。

### 3. 同时只允许一个安装

原版、加载器、整合包都会往同一个 gameDir 写文件，同时跑两个必然互相覆盖。新增 `beginInstall(label)` 互斥：后来的直接拒绝，并告诉用户当前在装什么、去哪取消。原版 / 加载器 / 三个整合包入口全部接入。

### 4. `assets/objects/... → ENOENT` 的真正修法

报错长这样：

```
resources.download.minecraft.net/8b/8b65d…fdc30f → ENOENT: no such file or directory,
open 'E:\…\minecraft\assets\objects\8b\8b65d…fdc30f.part'
```

`assets/objects` 有 256 个子目录，装 1.21.11 时是 32 路并发去创建它们。Windows 上 `mkdirSync(recursive)` 偶发"返回成功但目录还没就绪"，紧接着 `createWriteStream` 就 ENOENT。

- 新增 `ensureDir()`：逐级 `statSync` + `mkdirSync`，建完再 stat 验证；某个组件是同名文件就先删掉重建。
- 写文件前先 `openSync(tmp, 'w')` 拿到句柄，失败立刻能报出真实原因，不再等流跑到一半才炸。
- 每次尝试用独立的 `.part` 名字（`<pid><seq>`），不再共享一个可能被占用的 `xxx.part`。
- 文件系统类错误（ENOENT / EPERM / EACCES / EBUSY / EMFILE）原地退避重试 3 次；`renameSync` 落盘遇到占用也重试 6 次。
- 并发从 32 降到 8，库文件从 16 降到 8 —— 在 Windows 杀软环境下反而更快。

### 5. 单个文件失败不再炸掉整次安装

库文件、资源文件、natives 的下载都套了 `soft()`：失败只记一条日志、继续装剩下的，结束时汇总一句「有 N 个文件没下下来，游戏仍可启动，缺的声音/贴图会显示为默认值」。客户端 jar 仍然必须成功。

而 `versions/1.21.11/json` 那个 404 是 v38 修的旧账（`launchermeta.mojang.com/mc/game/version/<id>/json` 这个地址根本不存在），本版复测：清单里 `1.21.11` 存在，真实地址是 `piston-meta.mojang.com/v1/packages/c31ecfe…/1.21.11.json`，`bmclapi2/version/1.21.11/json` 返回 302 可跟随。

## v40：为什么导入要二十分钟，以及怎么变成两分钟

先说结论：**慢的不是整合包，是原版底座，而且是被"每个文件都从头试一遍源"拖死的。**

一个 1.21.11 的实例，光资源文件就有 **4593 个、435 MB**，加上 61 个库、29.7 MB 客户端 jar。旧代码是这么干的：

- `assets/objects` 用 **8 路**并发，逐个文件先试 `bmclapi2`、再试 `resources.download.minecraft.net`；
- 每个源连接超时 30 秒、空闲超时 30 秒，文件系统类错误还会再重试两次；
- 没有任何"这个源挂了就别再试"的记忆。

于是只要有一个源不可达（国内 `resources.download.minecraft.net` 基本是黑洞），**每个文件都要在它身上白等 30 秒 × 2 次**。4593 × 60 秒 / 8 并发 ≈ 十个小时的量级；实际表现就是「二十分钟走了 5%」。进度条的前 22% 全是原版底座，走到 5% 时还没进入模组阶段。

FCL 快，是因为它不做这种逐文件重试：源是可用的就直接一把并发拉完，源不可用直接报错。

这一版改成：

1. **先探源再开工**：下载前用一次 3.5 秒的探测问两个资源源"回不回话"（302 就算活，不跟跳到下载节点）。两个都不回话就立刻报错，而不是磨二十分钟：

   > 资源下载源连不上（bmclapi2.bangbang93.com 和 resources.download.minecraft.net 都超时）。这不是包的问题：换一下网络、或者把系统代理打开再试一次。已经下好的东西不会白下，再点安装会接着下。

2. **记住源的健康状态**：连续失败两次的 host 拉黑 3 分钟，后续文件直接跳过它，不再"每个文件都先撞一次墙"。
3. **超时大幅收紧**：连接 6 秒、空闲 10 秒（原来 30/30）。
4. **并发提高到 40**（资源）、12（库）。256 个子目录事先一次性建好，不再每个文件走一遍 `stat`。
5. **已存在且大小一致就认**（`trustSize`）：435 MB 的资源文件不再每次进设置页/重装都重新算一遍 sha1。
6. **原版和整合包文件同时下**：mods 走 Modrinth/CurseForge CDN，和 Mojang 资源是两条互不相干的链路，以前是"装完原版再装模组"，现在是并行；下载好的先落暂存目录，加载器装好后再整体 rename 进实例。
7. **CurseForge 文件改成并发 6**（原来是 `for` 循环串行，400 个模组的包就是 400 次"查 API + 下载"，一次 1.5 秒起，二十分钟也就跑了个开头）。
8. **进度按字节和速度显示**：`资源 3175/4593 · 148/435 MB · 3.6 MB/s`，不再是一个干巴巴的百分比。

本机实测（云主机，3–5 MB/s 出口，冷启动全新目录）：

| 阶段 | 旧 | 新 |
| --- | --- | --- |
| 1.21.11 资源 4593 个 / 435 MB | 卡在 5% 十几分钟 | 约 100 秒 |
| 整个原版底座 | — | 约 155 秒（3.5 MB/s 出口） |
| 已装过一次后再装 | — | 24 秒（只补缺失文件） |
| 小整合包回归（mods + overrides） | — | 3 秒 |

带宽正常的机器第一次导入在 1–2 分钟；同一个包第二次导入基本秒过。

## v41：跟 FCL 联不上，是因为内核版本太高

结论与实测一致，而且有据可查：

### 证据一：FCL 仓库里就带着内核

`FCL-Team/FoldCraftLauncher` 仓库里有个 `Terracotta` 模块，`jniLibs/*/libterracotta.so` 是它的安卓内核。把那个 so 拉下来 `strings` 一遍，版本串是：

```
protocols  Terracotta 050b551, EasyTier v2.5.0-terracotta.2
```

也就是说 FCL 那一代内核基于 commit `050b551`、EasyTier `v2.5.0-terracotta.2`，**正好是 Terracotta 0.4.1 的一代**（0.4.1 的更新说明里就写着 "Bump EasyTier to v2.5.0-terracotta.2"）。它还在用 scaffold 房间（so 里能看到 `scaffolding-mc-server-`、`[RoomExperiment]: Cannot find scaffolding server`）。

### 证据二：0.4.2 把旧房间格式删了

Terracotta v0.4.2 的发行说明里有一条：

> 移除对 TerracottaLegacy 和 PCL2CE 房间格式的支持（PR #118）

所以 0.4.2 只能和同样 0.4.2 的人待在同一个房间；对面是 FCL（0.4.1 一代）时，房间列表里根本看不到对方。跟 EasyTier 无关 —— 两个内核的 EasyTier 都是 `v2.5.0-terracotta.2`（我用 Linux 版实测过 `/meta`，`version` 分别是 0.4.1 / 0.4.2，`easytier_version` 完全一致）。

### 这一版改了什么

1. **默认内核改成 0.4.1**，并且内置了两个包（`vendor/terracotta/` 下 0.4.1 与 0.4.2 各一份，各 7.8 MB），切版本不用联网。
2. 内核按版本分文件名存（`bin/terracotta-0.4.1.exe` / `terracotta-0.4.2.exe`），切换不覆盖、不重下；启动时发现版本变了会自动重启内核进程。
3. 联机页底部多了一个胶囊：`内核 0.4.1 · EasyTier 2.5.0-terracotta.2`。点它可以切 0.4.2，两边版本号摆在明面上，跟朋友核对一眼就知道问题在哪。
4. 选了 0.4.2 时，联机页会直接提示：

   > 当前内核 0.4.2 已移除旧房间格式（官方更新说明：「移除对 TerracottaLegacy 和 PCL2CE 房间格式的支持」）：FCL 内置的内核还是 0.4.1 一代（EasyTier v2.5.0-terracotta.2），所以和它看不到同一个房间。把底部内核切到 0.4.1 再试。

5. 解包内核时把包里的 `VCRUNTIME140.DLL` 也一起落到 `bin/`，不再只拷 exe（0.4.1 的 Windows 包里带了这个 DLL）。
6. 联机页加了一层兜底：内核回了没见过的状态不会再给一张空白页。

### 结论（联机怎么配对）

- 和 **FCL / PCL2CE / 老版 HMCL** 联机 → 内核用 **0.4.1**（默认已是）。
- 只有确认两边都是 AEL、都切成 **0.4.2** 时，才用 0.4.2。
- 判断方法：底部那行 `内核 x · EasyTier y`，两端 x 一致、y 一致才连得上。

## v42：联机自检（把"启动器的问题"和"内核/系统的问题"分开）

先把责任边界划清：AEL 只做三件事——拉起内核、把端口写进握手文件、按官方 HTTP API 调 `/state/scanning`；之后节点建没建起来、网卡有没有、房间在不在网上，全在陶瓦内核里。但「启动器没问题」这句话不能只靠声明，得有点一下就能看到的事实，所以这一版把排查做进了界面。

联机页底部多了一个 **自检** 胶囊，点开是一张面板，四项并列：

1. **内核**：版本 + EasyTier 版本 + 进程端口（`0.4.1 · EasyTier v2.5.0-terracotta.2`）。端口空 = 内核没起来，跟网络无关。
2. **虚拟网卡**：`ipconfig /all`（Windows）/ `ifconfig`（macOS）/ `ip addr`（Linux）里找 `10.144.144.x`。找不到就直说：

   > 没找到 10.144.144.x：虚拟网卡没建起来（WinTun 驱动或权限问题）

   如果只有 wintun/easytier 命名的接口但没地址，会单独说"驱动装上了但没启用"，这两种情况修法不一样。
3. **公共节点**：TCP 连 `public.easytier.top:11010`、`public2.easytier.cn:54321`、`etnode.zkitefly.eu.org:443`，逐个给结果和耗时（`通 509 ms` / `不通 ENOTFOUND`），右上角直接写 `1/3 可用`。
4. **内核日志尾部**：从工作目录的 `terracotta/<时间戳>/application.log` 抓最后 60 行（`[Core]: Setting to state SCANNING.`、`[RoomExperiment]: Cannot find scaffolding server.` 这类都在里面），可以在面板里滚，也能一键"复制结论"整段发给别人。

结论是按上面这些事实拼出来的，不猜：

- 三个节点全不通 → 「房间能开、码能出，但你的节点进不了组网，别人永远看不到你。先换网络（手机热点）或挂代理」。
- 节点通、但没网卡 → 「EasyTier 没把隧道建起来，房客连不到你的 LAN 端口，多半是 WinTun 驱动没装好或被安全软件拦住」。
- 网卡和节点都正常、房客还是看不到 → 「把日志最后几十行发出来」，并提示这种时候问题在房主那边的 scaffold 广播，不在启动器。

顺带一提，`etnode.zkitefly.eu.org` 在云主机上实测是通的（509 ms），两个国内节点在这台机器上 DNS 都解析不到 —— 这也说明「节点通不通」和「单台机器能不能联机」本来就是两件事，值得分开看。
