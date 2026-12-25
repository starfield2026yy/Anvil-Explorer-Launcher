// 安装 / 卸载向导的界面。
// 顺序按需求：欢迎 → 安装位置与选项 → 界面语言 → 装 → 完成。
// 卸载是另一条流程：先列出「会删什么、会留什么」，再删，删完给一行「已卸干净」。
const W = window.wiz;
const stage = document.getElementById('wizStage');
const qs = new URLSearchParams(location.search);
const MODE = qs.get('mode') === 'uninstall' ? 'uninstall' : 'install';

/* ---------------- 文案 ---------------- */

const LANGS = [
  { id: 'zh-CN', name: '简体中文' },
  { id: 'zh-TW', name: '繁體中文' },
  { id: 'en', name: 'English' },
  { id: 'ja', name: '日本語' },
  { id: 'ko', name: '한국어' },
  { id: 'es', name: 'Español' },
  { id: 'ru', name: 'Русский' },
  { id: 'fr', name: 'Français' },
];

const T = {
  'zh-CN': {
    welcome: '欢迎使用', install: '安装', sysLang: '跟随系统', sysNow: '（现在会是 {x}）',
    welcomeSub: '版本 {v} · 自带 Java 运行时，装完就能开玩；没装 .NET / VC 运行库也能装。',
    willDelete: '会删除', errTitle: '安装没有完成',
    iApp: '程序本体（含内置 Java 运行时）', iDesk: '桌面快捷方式', iMenu: '开始菜单快捷方式', iReg: '控制面板里的卸载项（注册表）', iCrash: '崩溃报告（Crashpad）', next: '下一步', back: '上一步', browse: '浏览…',
    locTitle: '装到哪台电脑的哪个位置', locLabel: '程序目录', locHint: '需要约 {need}，这个磁盘还剩 {free}',
    dataLabel: '数据目录（存档 / 实例 / 皮肤库 / 配置）', dataHint: '默认放这里，卸载时默认保留；想跟程序一起搬到别的盘可以改', dataReset: '用默认位置', dataInInstall: '放在程序目录里了：卸载删程序时这份数据会一起没。',
    scDesktopFail: '桌面快捷方式没建成（可能被安全软件拦了），可以直接去安装目录双击启动。', scMenuFail: '开始菜单快捷方式没建成。',
    optDesktop: '创建桌面快捷方式', optMenu: '创建开始菜单快捷方式', optLaunch: '安装完成后立即启动',
    langTitle: '先选一个语言', langHint: '下面这些字会跟着变；装好之后也能在「设置」里改',
    installing: '正在安装', doneTitle: '安装完成', doneSub: '装到了 {dir}\n双击桌面图标就能开始。玩家数据放在 {data}，以后卸载默认会保留。',
    adoptedSub: '原来便携版的存档、实例、皮肤已经复制到 {data}，源目录没动，确认没问题可以自己删。',
    finish: '完成', launchNow: '现在就启动',
    unTitle: '卸载 Anvil Explorer Launcher', unSub: '下面这些会被清掉。存档和实例默认保留，你可以自己决定。',
    unData: '同时删除玩家数据（存档 / 实例 / 皮肤库 / 配置）', unDataHint: '不勾就留着，重装后还能接着玩',
    unWarn: '程序目录、快捷方式、控制面板里的卸载项一定会删。', go: '卸载',
    uninstalling: '正在卸载', unDone: '卸载完成', unDoneSub: '程序本体、快捷方式、卸载项都清掉了。',
    unKept: '玩家数据留在了 {data}，想彻底删干净可以手动删掉这个文件夹。', close: '关闭',
  },
  'zh-TW': {
    welcome: '歡迎使用', install: '安裝', sysLang: '跟隨系統', sysNow: '（現在會是 {x}）',
    welcomeSub: '版本 {v} · 自帶 Java 執行環境，裝好就能開玩；沒裝 .NET / VC 執行庫也能裝。',
    willDelete: '會刪除', errTitle: '安裝沒有完成',
    iApp: '程式本體（含內建 Java 執行環境）', iDesk: '桌面捷徑', iMenu: '開始功能表捷徑', iReg: '控制台裡的卸載項目（登錄檔）', iCrash: '當機報告（Crashpad）', next: '下一步', back: '上一步', browse: '瀏覽…',
    locTitle: '要裝到哪個位置', locLabel: '程式目錄', locHint: '需要約 {need}，這個磁碟還剩 {free}',
    dataLabel: '資料目錄（存檔 / 實例 / 皮膚庫 / 設定）', dataHint: '預設放這裡，卸載時預設保留；想跟程式一起搬到別的磁碟可以改', dataReset: '用預設位置', dataInInstall: '放在程式目錄裡了：卸載刪程式時這份資料會一起消失。',
    scDesktopFail: '桌面捷徑沒建成（可能被安全軟體攔了），可以直接到安裝目錄雙擊啟動。', scMenuFail: '開始功能表捷徑沒建成。',
    optDesktop: '建立桌面捷徑', optMenu: '建立開始功能表捷徑', optLaunch: '安裝完成後立即啟動',
    langTitle: '先選一個語言', langHint: '下面這些字會跟著變；裝好之後也能在「設定」裡改',
    installing: '正在安裝', doneTitle: '安裝完成', doneSub: '裝到了 {dir}\n雙擊桌面圖示就能開始。玩家資料放在 {data}，之後卸載預設會保留。',
    adoptedSub: '原本可攜版的存檔、實例、皮膚已複製到 {data}，來源目錄沒動，確認沒問題可以自行刪除。',
    finish: '完成', launchNow: '現在就啟動',
    unTitle: '卸載 Anvil Explorer Launcher', unSub: '下面這些會被清掉。存檔和實例預設保留，你可以自己決定。',
    unData: '同時刪除玩家資料（存檔 / 實例 / 皮膚庫 / 設定）', unDataHint: '不勾就留著，重裝後還能接著玩',
    unWarn: '程式目錄、捷徑、控制台裡的卸載項目一定會刪。', go: '卸載',
    uninstalling: '正在卸載', unDone: '卸載完成', unDoneSub: '程式本體、捷徑、卸載項目都清掉了。',
    unKept: '玩家資料留在 {data}，想徹底刪乾淨可以手動刪掉這個資料夾。', close: '關閉',
  },
  en: {
    welcome: 'Welcome to', install: 'Install', sysLang: 'Follow system', sysNow: ' (currently {x})',
    welcomeSub: 'Version {v} · ships with its own Java runtime, ready to play; no .NET / VC++ redistributable needed.',
    willDelete: 'Will remove', errTitle: 'Installation did not finish',
    iApp: 'Program files (including the bundled Java runtime)', iDesk: 'Desktop shortcut', iMenu: 'Start menu shortcut', iReg: 'Control Panel uninstall entry (registry)', iCrash: 'Crash reports (Crashpad)', next: 'Next', back: 'Back', browse: 'Browse…',
    locTitle: 'Where should it go?', locLabel: 'Program folder', locHint: 'Needs about {need}, this drive has {free} free',
    dataLabel: 'Data folder (saves / instances / skins / config)', dataHint: 'Kept by default when uninstalling. Change it to keep your world on another drive.', dataReset: 'Use default', dataInInstall: 'This is inside the program folder — uninstalling will wipe it too.',
    scDesktopFail: 'The desktop shortcut could not be created (maybe blocked by security software). Start it from the install folder.', scMenuFail: 'The Start menu shortcut could not be created.',
    optDesktop: 'Create a desktop shortcut', optMenu: 'Create a Start menu shortcut', optLaunch: 'Launch when finished',
    langTitle: 'Choose your language', langHint: 'This screen follows it; you can change it later in Settings',
    installing: 'Installing', doneTitle: 'All set', doneSub: 'Installed to {dir}\nDouble-click the desktop icon to play. Your data lives in {data} and is kept by default when uninstalling.',
    adoptedSub: 'Your portable saves, instances and skins were copied into {data}. The old folder is untouched — delete it yourself once you are happy.',
    finish: 'Done', launchNow: 'Launch now',
    unTitle: 'Uninstall Anvil Explorer Launcher', unSub: 'These will be removed. Saves and instances are kept by default.',
    unData: 'Also delete player data (saves / instances / skins / settings)', unDataHint: 'Leave unchecked to keep them for a reinstall',
    unWarn: 'The program folder, shortcuts and the Control Panel entry are always removed.', go: 'Uninstall',
    uninstalling: 'Uninstalling', unDone: 'Uninstalled', unDoneSub: 'Program files, shortcuts and the uninstall entry are gone.',
    unKept: 'Player data is still in {data}. Delete that folder manually if you want it gone for good.', close: 'Close',
  },
  ja: {
    welcome: 'ようこそ', install: 'インストール', sysLang: 'システムに従う', sysNow: '（現在は {x}）',
    welcomeSub: 'バージョン {v} · Java ランタイム同梱、すぐ遊べます。.NET / VC++ ランタイムは不要です。',
    willDelete: '削除します', errTitle: 'インストールが完了しませんでした',
    iApp: 'プログラム本体（同梱の Java を含む）', iDesk: 'デスクトップのショートカット', iMenu: 'スタートメニューのショートカット', iReg: 'コントロールパネルの登録項目（レジストリ）', iCrash: 'クラッシュレポート（Crashpad）', next: '次へ', back: '戻る', browse: '参照…',
    locTitle: 'インストール先', locLabel: 'プログラムの場所', locHint: '約 {need} 必要、このドライブの空き {free}',
    dataLabel: 'データの場所（セーブ / インスタンス / スキン / 設定）', dataHint: 'アンインストール時は既定で残します。別ドライブに置きたい場合は変更できます。', dataReset: '既定の場所', dataInInstall: 'プログラム内に置かれています。アンインストール時に一緒に削除されます。',
    scDesktopFail: 'デスクトップのショートカットを作成できませんでした（セキュリティソフトに止められた可能性）。インストール先から直接起動できます。', scMenuFail: 'スタートメニューのショートカットを作成できませんでした。',
    optDesktop: 'デスクトップにショートカットを作成', optMenu: 'スタートメニューに作成', optLaunch: '完了後に起動する',
    langTitle: '言語を選んでください', langHint: 'この画面も切り替わります。後から設定で変更できます',
    installing: 'インストール中', doneTitle: 'インストール完了', doneSub: '{dir} にインストールしました\nデスクトップのアイコンから起動できます。データは {data} に保存され、アンインストール時も既定で残します。',
    adoptedSub: 'ポータブル版のセーブ・インスタンス・スキンを {data} にコピーしました。元のフォルダーはそのままです。',
    finish: '完了', launchNow: '今すぐ起動',
    unTitle: 'Anvil Explorer Launcher をアンインストール', unSub: '以下が削除されます。セーブとインスタンスは既定で残します。',
    unData: 'プレイヤーデータも削除（セーブ / インスタンス / スキン / 設定）', unDataHint: 'チェックしなければ再インストール後に続きから遊べます',
    unWarn: 'プログラム本体、ショートカット、コントロールパネルの項目は必ず削除されます。', go: 'アンインストール',
    uninstalling: 'アンインストール中', unDone: 'アンインストール完了', unDoneSub: 'プログラム本体、ショートカット、登録項目を削除しました。',
    unKept: 'プレイヤーデータは {data} に残っています。完全に消す場合は手動で削除してください。', close: '閉じる',
  },
  ko: {
    welcome: '환영합니다', install: '설치', sysLang: '시스템 설정 따르기', sysNow: ' (현재 {x})',
    welcomeSub: '버전 {v} · Java 런타임이 포함되어 바로 플레이할 수 있습니다. .NET / VC++ 런타임은 필요 없습니다.',
    willDelete: '삭제됩니다', errTitle: '설치가 완료되지 않았습니다',
    iApp: '프로그램 본체 (내장 Java 포함)', iDesk: '바탕 화면 바로 가기', iMenu: '시작 메뉴 바로 가기', iReg: '제어판 제거 항목 (레지스트리)', iCrash: '충돌 보고서 (Crashpad)', next: '다음', back: '이전', browse: '찾아보기…',
    locTitle: '설치 위치', locLabel: '프로그램 폴더', locHint: '약 {need} 필요, 이 드라이브 여유 {free}',
    dataLabel: '데이터 폴더 (세이브 / 인스턴스 / 스킨 / 설정)', dataHint: '제거할 때 기본으로 유지됩니다. 다른 드라이브로 옮기려면 변경하세요.', dataReset: '기본 위치', dataInInstall: '프로그램 폴더 안에 있습니다. 제거 시 함께 삭제됩니다.',
    scDesktopFail: '바탕 화면 바로 가기를 만들지 못했습니다(보안 프로그램이 막았을 수 있음). 설치 폴더에서 직접 실행하세요.', scMenuFail: '시작 메뉴 바로 가기를 만들지 못했습니다.',
    optDesktop: '바탕 화면 바로 가기 만들기', optMenu: '시작 메뉴 바로 가기 만들기', optLaunch: '설치 후 바로 실행',
    langTitle: '언어를 선택하세요', langHint: '이 화면도 함께 바뀝니다. 나중에 설정에서 변경할 수 있습니다',
    installing: '설치 중', doneTitle: '설치 완료', doneSub: '{dir} 에 설치했습니다\n바탕 화면 아이콘으로 실행하세요. 데이터는 {data} 에 저장되며 제거할 때 기본으로 유지됩니다.',
    adoptedSub: '포터블 버전의 세이브·인스턴스·스킨을 {data} 로 복사했습니다. 원본 폴더는 그대로입니다.',
    finish: '완료', launchNow: '지금 실행',
    unTitle: 'Anvil Explorer Launcher 제거', unSub: '아래 항목이 삭제됩니다. 저장과 인스턴스는 기본으로 유지됩니다.',
    unData: '플레이어 데이터도 삭제 (저장 / 인스턴스 / 스킨 / 설정)', unDataHint: '체크하지 않으면 재설치 후 이어서 플레이할 수 있습니다',
    unWarn: '프로그램 폴더, 바로 가기, 제어판 항목은 반드시 삭제됩니다.', go: '제거',
    uninstalling: '제거 중', unDone: '제거 완료', unDoneSub: '프로그램, 바로 가기, 등록 항목을 삭제했습니다.',
    unKept: '플레이어 데이터는 {data} 에 남아 있습니다. 완전히 지우려면 직접 삭제하세요.', close: '닫기',
  },
  es: {
    welcome: 'Bienvenido a', install: 'Instalar', sysLang: 'Seguir al sistema', sysNow: ' (ahora {x})',
    welcomeSub: 'Versión {v} · incluye su propio Java, listo para jugar; no hace falta .NET ni VC++.',
    willDelete: 'Se elimina', errTitle: 'La instalación no terminó',
    iApp: 'Archivos del programa (incluye Java)', iDesk: 'Acceso directo del escritorio', iMenu: 'Acceso del menú Inicio', iReg: 'Entrada del Panel de control (registro)', iCrash: 'Informes de fallos (Crashpad)', next: 'Siguiente', back: 'Atrás', browse: 'Examinar…',
    locTitle: '¿Dónde lo instalamos?', locLabel: 'Carpeta del programa', locHint: 'Necesita unos {need}, quedan {free} libres',
    dataLabel: 'Carpeta de datos (partidas / instancias / skins / config)', dataHint: 'Se conserva al desinstalar. Cámbiala para tener el mundo en otro disco.', dataReset: 'Usar la predeterminada', dataInInstall: 'Está dentro de la carpeta del programa: se borrará al desinstalar.',
    scDesktopFail: 'No se pudo crear el acceso directo del escritorio (quizá lo bloqueó el antivirus). Abre el programa desde la carpeta de instalación.', scMenuFail: 'No se pudo crear el acceso del menú Inicio.',
    optDesktop: 'Crear acceso directo en el escritorio', optMenu: 'Crear acceso en el menú Inicio', optLaunch: 'Abrir al terminar',
    langTitle: 'Elige tu idioma', langHint: 'Esta pantalla también cambia. Puedes cambiarlo en Ajustes',
    installing: 'Instalando', doneTitle: 'Listo', doneSub: 'Instalado en {dir}\nAbre el icono del escritorio para jugar. Tus datos están en {data} y se conservan al desinstalar.',
    adoptedSub: 'Tus partidas, instancias y skins de la versión portátil se copiaron a {data}. La carpeta original sigue intacta.',
    finish: 'Terminar', launchNow: 'Abrir ahora',
    unTitle: 'Desinstalar Anvil Explorer Launcher', unSub: 'Se eliminará lo siguiente. Las partidas e instancias se conservan por defecto.',
    unData: 'Borrar también los datos del jugador (partidas / instancias / skins / ajustes)', unDataHint: 'Sin marcar, se conservan para una reinstalación',
    unWarn: 'La carpeta del programa, los accesos y la entrada del Panel de control se borran siempre.', go: 'Desinstalar',
    uninstalling: 'Desinstalando', unDone: 'Desinstalado', unDoneSub: 'Programa, accesos y entrada de desinstalación eliminados.',
    unKept: 'Los datos siguen en {data}. Bórralos a mano si quieres eliminarlos del todo.', close: 'Cerrar',
  },
  ru: {
    welcome: 'Добро пожаловать в', install: 'Установить', sysLang: 'Как в системе', sysNow: ' (сейчас {x})',
    welcomeSub: 'Версия {v} · со своей средой Java, играть можно сразу; .NET и VC++ не нужны.',
    willDelete: 'Будет удалено', errTitle: 'Установка не завершена',
    iApp: 'Файлы программы (включая Java)', iDesk: 'Ярлык на рабочем столе', iMenu: 'Ярлык в меню «Пуск»', iReg: 'Запись в панели управления (реестр)', iCrash: 'Отчёты о сбоях (Crashpad)', next: 'Далее', back: 'Назад', browse: 'Обзор…',
    locTitle: 'Куда установить', locLabel: 'Папка программы', locHint: 'Нужно около {need}, свободно {free}',
    dataLabel: 'Папка данных (сохранения / сборки / скины / настройки)', dataHint: 'При удалении сохраняется. Можно перенести на другой диск.', dataReset: 'По умолчанию', dataInInstall: 'Лежит внутри папки программы — удалится вместе с ней.',
    scDesktopFail: 'Не удалось создать ярлык на рабочем столе (возможно, блокирует антивирус). Запускайте из папки установки.', scMenuFail: 'Не удалось создать ярлык в меню «Пуск».',
    optDesktop: 'Создать ярлык на рабочем столе', optMenu: 'Создать ярлык в меню «Пуск»', optLaunch: 'Запустить после установки',
    langTitle: 'Выберите язык', langHint: 'Этот экран тоже переключится. Позже можно поменять в настройках',
    installing: 'Установка', doneTitle: 'Готово', doneSub: 'Установлено в {dir}\nЗапускайте с ярлыка на рабочем столе. Данные лежат в {data} и сохраняются при удалении.',
    adoptedSub: 'Сохранения, сборки и скины портативной версии скопированы в {data}. Исходная папка не тронута.',
    finish: 'Готово', launchNow: 'Запустить',
    unTitle: 'Удаление Anvil Explorer Launcher', unSub: 'Перечисленное будет удалено. Сохранения и сборки по умолчанию сохраняются.',
    unData: 'Удалить данные игрока (сохранения / сборки / скины / настройки)', unDataHint: 'Не отмечайте, если хотите продолжить после переустановки',
    unWarn: 'Папка программы, ярлыки и запись в панели управления удаляются всегда.', go: 'Удалить',
    uninstalling: 'Удаление', unDone: 'Удалено', unDoneSub: 'Программа, ярлыки и запись удаления удалены.',
    unKept: 'Данные остались в {data}. Удалите папку вручную, если нужно полностью.', close: 'Закрыть',
  },
  fr: {
    welcome: 'Bienvenue dans', install: 'Installer', sysLang: 'Suivre le système', sysNow: ' (actuellement {x})',
    welcomeSub: 'Version {v} · Java inclus, prêt à jouer ; aucun .NET ni VC++ requis.',
    willDelete: 'Sera supprimé', errTitle: 'L installation ne s est pas terminée',
    iApp: 'Fichiers du programme (Java inclus)', iDesk: 'Raccourci du Bureau', iMenu: 'Raccourci du menu Démarrer', iReg: 'Entrée du Panneau de configuration (registre)', iCrash: 'Rapports de plantage (Crashpad)', next: 'Suivant', back: 'Retour', browse: 'Parcourir…',
    locTitle: "Où l'installer ?", locLabel: "Dossier du programme", locHint: 'Environ {need} requis, {free} libres',
    dataLabel: 'Dossier des données (sauvegardes / instances / skins / config)', dataHint: 'Conservé à la désinstallation. Changez-le pour mettre votre monde sur un autre disque.', dataReset: 'Emplacement par défaut', dataInInstall: 'Il est dans le dossier du programme : il sera supprimé avec lui.',
    scDesktopFail: 'Le raccourci du Bureau n a pas pu être créé (antivirus ?). Lancez le programme depuis le dossier d installation.', scMenuFail: 'Le raccourci du menu Démarrer n a pas pu être créé.',
    optDesktop: 'Créer un raccourci sur le Bureau', optMenu: 'Créer un raccourci dans le menu Démarrer', optLaunch: 'Lancer à la fin',
    langTitle: 'Choisissez votre langue', langHint: 'Cet écran suit aussi. Modifiable plus tard dans les réglages',
    installing: 'Installation', doneTitle: 'Terminé', doneSub: 'Installé dans {dir}\nDouble-cliquez sur l’icône du Bureau. Vos données sont dans {data} et conservées à la désinstallation.',
    adoptedSub: 'Vos sauvegardes, instances et skins de la version portable ont été copiées dans {data}. Le dossier d’origine est intact.',
    finish: 'Terminer', launchNow: 'Lancer',
    unTitle: 'Désinstaller Anvil Explorer Launcher', unSub: 'Ces éléments seront supprimés. Sauvegardes et instances sont conservées par défaut.',
    unData: 'Supprimer aussi les données de jeu (sauvegardes / instances / skins / réglages)', unDataHint: 'Laissez décoché pour reprendre après une réinstallation',
    unWarn: 'Le dossier du programme, les raccourcis et l’entrée du Panneau de configuration sont toujours supprimés.', go: 'Désinstaller',
    uninstalling: 'Désinstallation', unDone: 'Désinstallé', unDoneSub: 'Programme, raccourcis et entrée de désinstallation supprimés.',
    unKept: 'Les données restent dans {data}. Supprimez ce dossier à la main pour tout effacer.', close: 'Fermer',
  },
};

// langChoice：用户选了哪个（'auto' = 跟随系统）；lang：现在实际用哪套文案
let langChoice = 'auto';
let lang = 'zh-CN';
function sysLang() {
  const sys = String(navigator.language || 'en').toLowerCase();
  if (sys.startsWith('zh')) return /(tw|hk|mo|hant)/.test(sys) ? 'zh-TW' : 'zh-CN';
  const short = sys.split('-')[0];
  return LANGS.some((L) => L.id === short) ? short : 'en';
}
const t = (k, vars) => {
  let s = (T[lang] && T[lang][k]) || T['zh-CN'][k] || k;
  for (const [kk, vv] of Object.entries(vars || {})) s = s.split(`{${kk}}`).join(vv);
  return s;
};

const fmtSize = (n) => {
  if (n == null) return '—';
  if (n >= 1024 ** 3) return (n / 1024 ** 3).toFixed(1) + ' GB';
  if (n >= 1024 ** 2) return Math.round(n / 1024 ** 2) + ' MB';
  return Math.max(1, Math.round(n / 1024)) + ' KB';
};

const el = (html) => {
  const d = document.createElement('div');
  d.innerHTML = html.trim();
  return d.firstElementChild;
};

function btn(label, { primary, danger, onClick, disabled } = {}) {
  const b = document.createElement('button');
  b.className = 'wiz-btn' + (primary ? ' primary' : '') + (danger ? ' danger' : '');
  b.textContent = label;
  if (disabled) b.disabled = true;
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

/* ---------------- 安装流程 ---------------- */

let info = { version: '', target: '', dataRoot: '', needBytes: null, freeBytes: null };
const opts = { desktopShortcut: true, startMenuShortcut: true, launchAfter: true };

function shell(children) {
  const panel = el('<div class="wiz-panel"></div>');
  panel.append(...children);
  stage.innerHTML = '';
  stage.appendChild(panel);
  return panel;
}

function brand() {
  return el(`<div class="wiz-brand">
    <div class="wiz-logo"><img src="/assets/icon.png" alt="AEL"></div>
    <div><div class="wiz-name">Anvil Explorer Launcher</div><div class="wiz-en">以铁砧之名，重铸你的 Minecraft 世界</div></div>
  </div>`);
}

function screenWelcome() {
  const acts = el('<div class="wiz-actions"></div>');
  acts.append(
    btn(t('back'), { onClick: () => screenLanguage(true) }),
    btn(t('install'), { primary: true, onClick: screenLocation }),
  );
  shell([
    brand(),
    el(`<div class="wiz-title">${t('welcome')} Anvil Explorer Launcher</div>`),
    el(`<div class="wiz-sub">${t('welcomeSub', { v: info.version || '—' })}</div>`),
    el('<div class="wiz-grow"></div>'),
    acts,
  ]);
}

function screenLocation() {
  const grow = el('<div class="wiz-grow"></div>');
  const defData = info.dataRoot || info.dataRootDefault || '';

  // 程序目录
  const input = el(`<input class="wiz-input" id="wizTarget" spellcheck="false" value="${info.target || ''}">`);
  const browse = btn(t('browse'));
  const row = el('<div class="wiz-row"></div>');
  row.append(input, browse);

  // 数据目录：跟程序分开选，装在 C 盘也能把存档丢到 D 盘
  const dInput = el(`<input class="wiz-input" id="wizData" spellcheck="false" value="${defData}">`);
  const dBrowse = btn(t('browse'));
  const dRow = el('<div class="wiz-row"></div>');
  dRow.append(dInput, dBrowse);
  const dReset = el(`<a class="wiz-link" href="#">${t('dataReset')}</a>`);

  const hint = el(`<div class="wiz-hint"></div>`);
  const warn = el(`<div class="wiz-hint wiz-warn"></div>`);
  const refreshHint = () => {
    hint.textContent = t('locHint', { need: fmtSize(info.needBytes), free: fmtSize(info.freeBytes) });
    hint.appendChild(el(`<div>${t('dataHint')}</div>`));
  };
  refreshHint();

  const inside = () => {
    const a = (input.value || '').trim().replace(/[\\/]+$/, '').toLowerCase();
    const b = (dInput.value || '').trim().replace(/[\\/]+$/, '').toLowerCase();
    return a && b && (b === a || b.startsWith(a + '\\') || b.startsWith(a + '/'));
  };

  browse.addEventListener('click', async () => {
    const dir = await W.pickDir();
    if (dir) { input.value = dir; refreshHint(); }
  });
  dBrowse.addEventListener('click', async () => {
    const dir = await W.pickDataDir(dInput.value.trim());
    if (dir) { dInput.value = dir; warn.textContent = inside() ? t('dataInInstall') : ''; }
  });
  dReset.addEventListener('click', (e) => {
    e.preventDefault();
    dInput.value = info.dataRootDefault || info.dataRoot || '';
    warn.textContent = '';
  });

  const check = (label, key) => {
    const r = el(`<label class="wiz-check"><input type="checkbox" ${opts[key] ? 'checked' : ''}><span>${label}</span></label>`);
    r.querySelector('input').addEventListener('change', (e) => { opts[key] = e.target.checked; });
    return r;
  };

  const acts = el('<div class="wiz-actions"></div>');
  acts.append(
    btn(t('back'), { onClick: () => screenWelcome() }),
    btn(t('next'), {
      primary: true,
      onClick: () => {
        const d = (dInput.value || '').trim();
        if (inside()) { warn.textContent = t('dataInInstall'); return; }
        info.target = input.value.trim() || info.target;
        info.dataRoot = d || info.dataRoot;
        doInstall();
      },
    }),
  );

  const checks = el('<div class="wiz-checks"></div>');
  checks.append(
    check(t('optDesktop'), 'desktopShortcut'),
    check(t('optMenu'), 'startMenuShortcut'),
    check(t('optLaunch'), 'launchAfter'),
  );

  grow.append(
    el(`<div class="wiz-title">${t('locTitle')}</div>`),
    el(`<div class="wiz-label">${t('locLabel')}</div>`),
    row,
    el(`<div class="wiz-label-row"><div class="wiz-label">${t('dataLabel')}</div></div>`),
    dRow,
  );
  grow.querySelector('.wiz-label-row').appendChild(dReset);
  grow.append(hint, warn, checks);

  shell([brand(), grow, acts]);
}

function screenLanguage(isFirst = false) {
  const grow = el('<div class="wiz-grow"></div>');
  grow.append(
    el(`<div class="wiz-title">${t('langTitle')}</div>`),
    el(`<div class="wiz-hint">${t('langHint')}</div>`),
  );
  const grid = el('<div class="wiz-langs"></div>');
  const sysId = sysLang();
  const sysName = (LANGS.find((L) => L.id === sysId) || {}).name || sysId;
  // 「跟随系统」永远排第一：不知道选什么的人直接下一步就是对的
  const items = [{ id: 'auto', name: `${t('sysLang')}${t('sysNow', { x: sysName })}`, span: true }, ...LANGS];
  for (const L of items) {
    const b = el(`<button class="wiz-lang${L.id === langChoice ? ' on' : ''}${L.span ? ' wide' : ''}">${L.name}</button>`);
    b.addEventListener('click', () => {
      langChoice = L.id;
      lang = L.id === 'auto' ? sysLang() : L.id;
      // 选了就整页重画：向导自己的界面也要跟着变语言
      screenLanguage(isFirst);
    });
    grid.appendChild(b);
  }
  grow.append(grid);
  const acts = el('<div class="wiz-actions"></div>');
  if (isFirst) {
    // 语言放在最前面：后面的欢迎页、按钮、勾选全部立刻是玩家看得懂的字
    acts.appendChild(btn(t('next'), { primary: true, onClick: () => screenWelcome() }));
  } else {
    acts.append(
      btn(t('back'), { onClick: screenLocation }),
      btn(t('install'), { primary: true, onClick: () => doInstall() }),
    );
  }
  shell([brand(), grow, acts]);
}

async function doInstall() {
  const bar = el('<div class="wiz-bar"><i></i></div>');
  const status = el(`<div class="wiz-status"><span>${t('installing')}</span><span>0%</span></div>`);
  shell([
    brand(),
    el(`<div class="wiz-title">${t('installing')}</div>`),
    el('<div class="wiz-grow"></div>'),
    bar, status,
  ]);
  const fill = bar.querySelector('i');
  const pct = status.querySelector('span:last-child');
  const text = status.querySelector('span:first-child');
  const off = W.onProgress(({ p, text: label }) => {
    const v = Math.max(0, Math.min(1, p || 0));
    fill.style.width = (v * 100).toFixed(1) + '%';
    pct.textContent = Math.round(v * 100) + '%';
    if (label) text.textContent = label;
  });
  try {
    const out = await W.install({
      target: info.target,
      dataRoot: info.dataRoot,
      desktopShortcut: opts.desktopShortcut,
      startMenuShortcut: opts.startMenuShortcut,
      language: langChoice === 'auto' ? 'auto' : lang,
    });
    info.installed = out;
    screenDone(out);
    // 勾了「安装完成后立即启动」就该自己起来，不能只多一个按钮让人再点一次
    if (opts.launchAfter && out && out.exe) {
      setTimeout(() => { try { W.launch(out.exe); } catch {} }, 600);
    }
  } catch (e) {
    screenError(e && e.message ? e.message : String(e));
  }
  if (off) off();
}

function shortcutWarn(out) {
  const sc = out && out.shortcuts;
  if (!sc) return '';
  const bad = [];
  if (sc.desktop && sc.desktop.ok === false) bad.push(t('scDesktopFail'));
  if (sc.startmenu && sc.startmenu.ok === false) bad.push(t('scMenuFail'));
  return bad.length ? el(`<div class="wiz-hint wiz-warn">${bad.join(' ')}</div>`) : '';
}

function screenDone(out) {
  const dir = (out && out.target) || info.target;
  const data = (out && out.dataRoot) || info.dataRoot;
  const acts = el('<div class="wiz-actions"></div>');
  if (opts.launchAfter) {
    acts.appendChild(btn(t('launchNow'), {
      primary: true,
      onClick: async () => { await W.launch(out && out.exe); },
    }));
  }
  acts.appendChild(btn(t('finish'), { primary: !opts.launchAfter, onClick: () => W.quit() }));
  shell([
    brand(),
    el(`<div class="wiz-ok">${t('doneTitle')}</div>`),
    el(`<div class="wiz-done-sub">${t('doneSub', { dir, data }).replace(/\n/g, '<br>')}</div>`),
    out && out.adopted ? el(`<div class="wiz-hint">${t('adoptedSub', { data })}</div>`) : '',
    shortcutWarn(out),
    el('<div class="wiz-grow"></div>'),
    acts,
  ]);
}

function screenError(msg) {
  const acts = el('<div class="wiz-actions"></div>');
  acts.append(
    btn(t('back'), { onClick: screenLocation }),
    btn(t('close'), { onClick: () => W.quit() }),
  );
  shell([
    brand(),
    el(`<div class="wiz-ok" style="color:#b3382f">${t('errTitle')}</div>`),
    el(`<div class="wiz-done-sub">${String(msg).replace(/</g, '&lt;')}</div>`),
    el('<div class="wiz-grow"></div>'),
    acts,
  ]);
}

/* ---------------- 卸载流程 ---------------- */

async function screenUninstall() {
  const plan = await W.uninfo();
  const grow = el('<div class="wiz-grow"></div>');
  grow.append(
    el(`<div class="wiz-title">${t('unTitle')}</div>`),
    el(`<div class="wiz-sub">${t('unSub')}</div>`),
  );
  const mustList = el('<div class="wiz-list"></div>');
  const ITEM_KEY = { app: 'iApp', desktop: 'iDesk', startmenu: 'iMenu', registry: 'iReg', crash: 'iCrash' };
  for (const it of plan.items) {
    if (it.key === 'data') continue;
    const nm = ITEM_KEY[it.key] ? t(ITEM_KEY[it.key]) : it.label;
    mustList.appendChild(el(`<div class="wiz-item"><span class="nm">${nm}</span><span class="tag">${t('willDelete')}</span></div>`));
  }

  const dataItem = plan.items.find((x) => x.key === 'data') || { size: 0 };
  let deleteData = false;
  const dataRow = el(`<label class="wiz-check wiz-check-big">
    <input type="checkbox">
    <span>${t('unData')}<span class="sub">${t('unDataHint')}</span>
      <span class="wiz-data-path">${plan.dataRoot} · ${fmtSize(dataItem.size)}</span>
    </span>
  </label>`);
  dataRow.querySelector('input').addEventListener('change', (e) => {
    deleteData = e.target.checked;
    dataRow.classList.toggle('danger', deleteData);
  });

  grow.append(
    el(`<div class="wiz-hint" style="margin-top:2px">${t('unWarn')}</div>`),
    mustList,
    el('<div class="wiz-sep"></div>'),
    dataRow,
  );

  const acts = el('<div class="wiz-actions"></div>');
  acts.append(
    btn(t('close'), { onClick: () => W.quit() }),
    btn(t('go'), { danger: true, onClick: () => doUninstall(deleteData, plan) }),
  );
  shell([brand(), grow, acts]);
}

async function doUninstall(deleteData, plan) {
  const bar = el('<div class="wiz-bar"><i></i></div>');
  const status = el(`<div class="wiz-status"><span>${t('uninstalling')}</span><span>0%</span></div>`);
  shell([brand(), el(`<div class="wiz-title">${t('uninstalling')}</div>`), el('<div class="wiz-grow"></div>'), bar, status]);
  const fill = bar.querySelector('i');
  const pct = status.querySelector('span:last-child');
  const text = status.querySelector('span:first-child');
  W.onProgress(({ p, text: label }) => {
    const v = Math.max(0, Math.min(1, p || 0));
    fill.style.width = (v * 100).toFixed(1) + '%';
    pct.textContent = Math.round(v * 100) + '%';
    if (label) text.textContent = label;
  });
  try {
    const out = await W.uninstall({ deleteData });
    const acts = el('<div class="wiz-actions"></div>');
    acts.appendChild(btn(t('close'), { primary: true, onClick: () => W.quit() }));
    const kept = (!deleteData && plan && plan.dataRoot) ? `<div class="wiz-done-sub" style="margin-top:8px">${t('unKept', { data: plan.dataRoot })}</div>` : '';
    shell([
      brand(),
      el(`<div class="wiz-ok">${t('unDone')}</div>`),
      el(`<div class="wiz-done-sub">${t('unDoneSub')}</div>`),
      el(kept),
      el('<div class="wiz-grow"></div>'),
      acts,
    ]);
  } catch (e) {
    screenError(e && e.message ? e.message : String(e));
  }
}

/* ---------------- 启动 ---------------- */

// 关闭：先让主进程退，退不动就直接关窗口——两条路都堵上才叫「能用」
function quitNow() {
  let done = false;
  try { Promise.resolve(W.quit()).then(() => { done = true; }); } catch { /* 主进程没接住就往下走 */ }
  setTimeout(() => {
    if (done) return;
    try { window.close(); } catch {}
    setTimeout(() => { try { location.replace('about:blank'); } catch {} }, 200);
  }, 450);
}
document.getElementById('wizClose').addEventListener('click', quitNow);
document.getElementById('wizMin').addEventListener('click', () => W.minimize());
// Esc 也能关（安装中除外，避免手滑）
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !document.querySelector('.wiz-bar')) quitNow();
});

(async () => {
  try {
    info = await W.info();
  // 壁纸跟启动器对齐：装的时候玩家能看出「这是我那个启动器」
  if (info && info.wallpaperUrl) {
    document.documentElement.style.setProperty('--wiz-wall', `url("${info.wallpaperUrl}")`);
  }
    // 语言默认跟系统：装完第一次打开就是自己的语言
    // 默认「跟随系统」：语言页第一项就是亮的，直接下一步不会再有语言落差
    langChoice = 'auto';
    lang = sysLang();
  } catch (e) {
    // 拿不到环境也让人手动装，不要卡在空白页
  }
  if (MODE === 'uninstall') screenUninstall();
  else screenLanguage(true);
})();
