// 整合包：本地文件安装 + Modrinth 在线整合包
import { capsule, panel } from '../ui.js';
import { renderContent } from './content.js';
import { importPackFlow } from '../importpack.js';

export function renderModpack(data, ctx) {
  const box = document.createElement('div');
  box.style.cssText = 'display:flex;flex-direction:column;gap:10px;flex:1;min-height:0';

  const bar = panel('caps-bar');
  bar.style.cssText = 'padding:10px 14px;display:flex;align-items:center;gap:12px;flex:0 0 auto';

  const text = document.createElement('div');
  text.style.cssText = 'flex:1;min-width:0';
  text.innerHTML = `<div style="font-size:13.5px;font-weight:650">从文件安装整合包</div>
    <div style="font-size:11.5px;color:rgba(24,25,29,.6);margin-top:3px">支持 .mrpack / CurseForge / MultiMC 实例 / 只有 mods 的 zip；选完会自己装游戏版本，没写版本的会当场问你</div>`;

  // 版本页、这里都走同一个导入流程：选文件 → 识别 → 装原版和加载器 → 铺文件
  const pickBtn = capsule({
    label: '选择文件并导入', icon: 'download', cls: 'sm selected',
    onClick: async () => { await importPackFlow(); },
  });

  bar.append(text, pickBtn);

  const sub = document.createElement('div');
  sub.className = 'panel caps-bar';
  sub.style.cssText = 'display:flex;align-items:center;gap:8px;flex:0 0 auto;align-self:flex-start;padding:8px 14px';
  sub.innerHTML = `<div style="font-size:12.5px;font-weight:650">Modrinth 在线整合包</div>
    <div style="font-size:11px;color:rgba(24,25,29,.55)">直接搜索，选中版本会连加载器一起装好</div>`;

  const content = renderContent('modpack', ctx);
  content.style.flex = '1';

  box.append(bar, sub, content);
  return box;
}
