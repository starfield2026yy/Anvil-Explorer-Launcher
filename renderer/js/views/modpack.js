// 整合包：本地文件安装 + Modrinth 在线整合包
import { state, refresh } from '../app.js';
import { capsule, icon, panel, toast, taskFloat } from '../ui.js';
import { renderContent } from './content.js';
import { ensureJavaPrompt } from '../ui.js';

const W = window.ael;

export function renderModpack(data, ctx) {
  const box = document.createElement('div');
  box.style.cssText = 'display:flex;flex-direction:column;gap:10px;flex:1;min-height:0';

  const bar = panel('caps-bar');
  bar.style.cssText = 'padding:10px 14px;display:flex;align-items:center;gap:12px;flex:0 0 auto';

  const text = document.createElement('div');
  text.style.cssText = 'flex:1;min-width:0';
  text.innerHTML = `<div style="font-size:13.5px;font-weight:650">从文件安装整合包</div>
    <div style="font-size:11.5px;color:rgba(24,25,29,.6);margin-top:3px">支持 Modrinth 的 .mrpack，也支持直接塞了 mods 目录的 .zip</div>`;

  let picked = null;
  const nameEl = document.createElement('div');
  nameEl.style.cssText = 'font-size:11.5px;color:rgba(24,25,29,.55);max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';

  const pickBtn = capsule({
    label: '选择文件', cls: 'sm',
    onClick: async () => {
      const p = await W.pickModpack();
      if (!p) return;
      picked = p;
      nameEl.textContent = p.name;
      nameEl.title = p.path;
    },
  });

  const installBtn = capsule({
    label: '安装', icon: 'download', cls: 'sm selected',
    onClick: async () => {
      if (!picked) return toast('先选一个整合包文件');
      const task = taskFloat(`安装整合包 ${picked.name}`);
      try {
        await ensureJavaPrompt({});
        const res = await W.installModpack({ file: picked.path, name: picked.name });
        task.update(1, '安装完成');
        await refresh('instances');
        toast(res.id ? `已创建实例 ${res.name}` : '已解压到游戏目录');
      } catch (e) {
        toast('安装失败：' + e.message);
      } finally { task.done(); }
    },
  });

  bar.append(text, nameEl, pickBtn, installBtn);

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
