// 版本 / 加载器图标：使用项目自带的像素方块图（assets/blocks），取自 Minecraft 原版贴图整理而成
// 界面控件（侧边栏、按钮）仍用线性 SVG，两者分工不混

const LOADER_BLOCK = {
  vanilla: 'Grass',
  forge: 'Anvil',
  neoforge: 'NeoForge',
  fabric: 'Fabric',
  quilt: 'Fabric',
  optifine: 'GrassPath',
  liteloader: 'Egg',
  unknown: 'RedstoneBlock',
};

// 对应关系：原版草方块、快照命令方块、远古圆石、愚人节金块
const STATE_BLOCK = {
  release: 'Grass',
  snapshot: 'CommandBlock',
  old: 'CobbleStone',
  fool: 'GoldBlock',
};

export function blockImg(name, cls = '') {
  return `<img class="block-icon ${cls}" src="/assets/blocks/${name}.png" alt="" draggable="false" />`;
}

export function loaderBlock(loader = 'vanilla', cls = '') {
  return blockImg(LOADER_BLOCK[loader] || LOADER_BLOCK.unknown, cls);
}

// 版本类型：按状态映射（原版/快照/远古/愚人节）
export function typeBlock(inst) {
  if (!inst) return blockImg('Grass');
  if (inst.loader && inst.loader !== 'vanilla') return loaderBlock(inst.loader);
  const t = inst.type || 'release';
  return blockImg(STATE_BLOCK[t] || 'Grass');
}

export function loaderLabel(loader) {
  const map = { vanilla: '原版', forge: 'Forge', neoforge: 'NeoForge', fabric: 'Fabric', quilt: 'Quilt', optifine: 'OptiFine' };
  return map[loader] || loader;
}
