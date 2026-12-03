const paths: Record<string, string> = {
  upload: '<path d="M12 16V3m-4 4 4-4 4 4M4 15v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m21 15-5-5-7 8-3-3-3 3"/>',
  select: '<path d="m5 3 15 9-7 1-3 7L5 3Z"/>',
  rect: '<rect x="4" y="5" width="16" height="14" rx="1"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="9" ry="7"/>',
  brush: '<path d="m14 6 4-4a2.2 2.2 0 0 1 3 3l-8 8-4-4 5-3Z"/><path d="M11 14c2 5-3 7-8 7 2-2 0-6 3-7a4 4 0 0 1 5 0Z"/>',
  hand: '<path d="M8 13V5a1.5 1.5 0 0 1 3 0v6-8a1.5 1.5 0 0 1 3 0v8-6a1.5 1.5 0 0 1 3 0v7-3a1.5 1.5 0 0 1 3 0v6c0 5-3 7-7 7-3 0-5-2-7-5l-3-4a1.7 1.7 0 0 1 2-2l3 2Z"/>',
  blur: '<circle cx="12" cy="12" r="8" stroke-dasharray="1 3"/><circle cx="12" cy="12" r="4" stroke-dasharray="1 2"/><circle cx="12" cy="12" r="1"/>',
  mosaic: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  undo: '<path d="m8 4-5 5 5 5M3 9h11a6 6 0 0 1 0 12"/>',
  redo: '<path d="m16 4 5 5-5 5m5-5H10a6 6 0 0 0 0 12"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  download: '<path d="M12 3v13m-4-4 4 4 4-4M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 8.5a2.5 2.5 0 0 1 5 0c0 2-2.5 2-2.5 4m0 3v.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  fit: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  share: '<path d="M12 16V2m-4 4 4-4 4 4M5 10H3v11h18V10h-2"/>',
  arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
};
export function icon(name: string, size = 20) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] ?? paths.image}</svg>`;
}
const tool = (name: string, label: string, key: string) => `<button class="tool-button" data-tool="${name}" aria-label="${label} (${key})" title="${label} (${key})" aria-pressed="${name === 'rect'}">${icon(name)}<span>${label}</span></button>`;

export const layout = `
<header class="app-header">
  <a class="brand" href="./" aria-label="雾图首页"><img src="/favicon.svg" alt="" width="34" height="34"><span>雾图<small>FOGGY</small></span></a>
  <div class="header-middle"><span class="local-badge">${icon('lock', 14)} 图片不离开你的设备</span></div>
  <div class="header-actions"><button id="help" class="icon-button" title="使用帮助" aria-label="使用帮助">${icon('help')}</button><button id="export" class="button primary" disabled>${icon('download', 18)}<span>导出图片</span></button></div>
</header>
<main class="editor">
  <section class="workspace" aria-label="图片编辑工作区">
    <div class="workspace-bar">
      <div class="file-info"><span class="file-icon">${icon('image', 17)}</span><span id="file-name">未导入图片</span><span id="file-size" class="file-size"></span></div>
      <div class="bar-actions"><button id="import" class="text-button">${icon('plus', 16)}<span>导入图片</span></button><span class="separator"></span><button id="undo" class="icon-button" disabled title="撤销 (Ctrl / ⌘ Z)" aria-label="撤销">${icon('undo', 18)}</button><button id="redo" class="icon-button" disabled title="重做 (Ctrl / ⌘ Shift Z)" aria-label="重做">${icon('redo', 18)}</button></div>
    </div>
    <div id="viewport" class="viewport">
      <canvas id="editor-canvas" tabindex="0" aria-label="图片画布。使用工具绘制区域；选择工具可移动区域。方向键微调选中区域，Delete 删除。"></canvas>
      <div id="empty-state" class="empty-state">
        <div class="empty-art" aria-hidden="true"><div class="art-square"></div><div class="art-frame">${icon('image', 40)}</div><div class="art-dot one"></div><div class="art-dot two"></div></div>
        <span class="eyebrow">A LITTLE BLUR, MORE PRIVACY</span>
        <h1>只留下你想分享的部分。</h1>
        <p>框选或涂抹，为图片添加局部模糊与马赛克。</p>
        <button id="choose-image" class="button primary large">${icon('upload', 19)} 选择图片</button>
        <button id="demo" class="demo-button">先用示例试一试 ${icon('arrow', 16)}</button>
        <span class="supported">拖入或粘贴图片也可以<br>JPEG · PNG · WebP · HEIC</span>
      </div>
      <div id="drop-overlay" class="drop-overlay" hidden>${icon('upload', 40)}<strong>松开以导入图片</strong></div>
      <div id="tool-rail" class="tool-rail" role="group" aria-label="区域工具" hidden>
        ${tool('select', '选择', 'V')}${tool('rect', '矩形', 'R')}${tool('ellipse', '椭圆', 'E')}${tool('brush', '涂抹', 'B')}<span class="tool-divider"></span>${tool('hand', '移动', 'H')}
      </div>
      <div id="canvas-controls" class="canvas-controls" hidden>
        <button id="compare" class="compare-button" aria-label="按住查看原图">${icon('eye', 16)}<span>按住对比</span></button>
        <div class="zoom-controls"><button id="zoom-out" class="icon-button" title="缩小" aria-label="缩小">${icon('minus', 16)}</button><span id="zoom-label">100%</span><button id="zoom-in" class="icon-button" title="放大" aria-label="放大">${icon('plus', 16)}</button><span class="separator"></span><button id="fit" class="icon-button" title="适应画布" aria-label="适应画布">${icon('fit', 16)}</button></div>
      </div>
    </div>
    <div class="workspace-footer"><span id="canvas-hint">从一张图片开始，所有处理都在本机完成。</span><span class="footer-shortcut">支持拖入 / Ctrl + V</span></div>
  </section>
  <aside class="inspector" aria-label="处理设置">
    <div class="panel-heading"><div><span class="eyebrow">YOUR LITTLE PRIVACY STUDIO</span><h2>一点模糊，刚刚好。</h2></div><span class="heading-dot"></span></div>
    <section class="panel-section effects-section">
      <div class="section-heading"><h3>处理效果</h3><span id="settings-scope" class="quiet-label">新区域默认设置</span></div>
      <div class="effect-options" role="group" aria-label="处理效果"><button class="effect-option active" data-effect="blur" aria-pressed="true">${icon('blur', 26)}<span>柔化模糊</span><small>自然柔化细节</small></button><button class="effect-option" data-effect="mosaic" aria-pressed="false">${icon('mosaic', 24)}<span>马赛克</span><small>用色块隐藏细节</small></button></div>
      <div class="slider-heading"><label for="strength">处理强度</label><output id="strength-value" for="strength">65</output></div>
      <input id="strength" class="range-input" type="range" min="1" max="100" value="65" />
      <div class="range-labels"><span>轻一些</span><span>强一些</span></div>
      <div id="brush-settings" class="brush-settings" hidden><div class="slider-heading"><label for="brush-size">笔刷大小</label><output id="brush-value" for="brush-size">6</output></div><input id="brush-size" class="range-input" type="range" min="1" max="25" value="6" /><div class="range-labels"><span>细</span><span>粗</span></div></div>
      <p class="effect-tip">${icon('help', 14)}<span>轻度处理仍可能保留可辨认的细节，请在导出前放大检查。</span></p>
    </section>
    <section class="panel-section regions-section"><div class="section-heading"><h3>处理区域 <span id="region-count" class="count-badge">0</span></h3><button id="clear-regions" class="text-button subtle" disabled>全部清除</button></div><div id="region-empty" class="region-empty"><div class="region-placeholder">${icon('rect', 26)}</div><p>还没有处理区域</p><span>导入图片后，用工具标记想隐藏的部分。</span></div><ol id="region-list" class="region-list" aria-label="已添加的处理区域"></ol></section>
    <div class="privacy-note">${icon('lock', 19)}<div><strong>安心处理，放心分享。</strong><p>无需登录，不上传原图。<br>导出时移除定位等原始附加信息。</p></div></div>
    <div class="inspector-footer"><span>为每一张放心分享的图片。</span><span>雾图 / 01</span></div>
  </aside>
</main>
<input id="file-input" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" hidden />
<div id="toast" class="toast" role="status" aria-live="polite" hidden></div>
<div id="busy" class="busy-overlay" hidden><div class="busy-card"><span class="spinner"></span><strong id="busy-text">正在读取图片…</strong><span>图片正在你的设备上处理</span></div></div>
<dialog id="export-dialog" class="modal export-modal" aria-labelledby="export-title">
  <div class="modal-header"><div><span class="eyebrow">READY TO SHARE</span><h2 id="export-title">把图片带走。</h2></div><button class="icon-button" data-close="export-dialog" aria-label="关闭导出窗口">${icon('close')}</button></div>
  <div class="export-body"><div class="export-preview"><img id="export-preview" alt="处理后的导出图片预览" /><div id="export-progress" class="export-progress" role="status"><span class="spinner"></span><span id="export-progress-text">正在生成图片…</span></div></div><div class="export-settings"><div class="section-heading"><h3>图片格式</h3><span id="export-dimensions" class="quiet-label"></span></div><div class="format-options" role="group" aria-label="导出格式"><button class="format-option active" data-format="png" aria-pressed="true">PNG <span>无损 · 保留透明</span></button><button class="format-option" data-format="jpeg" aria-pressed="false">JPEG <span>更小 · 白色背景</span></button></div><div id="quality-settings" hidden><div class="slider-heading"><label for="quality">JPEG 画质</label><output id="quality-value" for="quality">92%</output></div><input id="quality" class="range-input" type="range" min="40" max="100" value="92" /></div><p id="export-detail" class="export-detail">按原图像素尺寸导出。</p><p id="mobile-save-tip" class="mobile-save-tip" hidden></p><p id="save-result" class="save-result" role="status" aria-live="polite" hidden></p><div id="saved-actions" class="saved-actions" hidden><button id="view-saved-image" class="button secondary" hidden>查看刚保存的图片</button><button id="view-saved-folder" class="button secondary" hidden>打开保存文件夹</button><p id="saved-location-guide" hidden>也可手动打开：文件管理 → 内部存储 → DCIM → 雾图</p></div></div></div>
  <div class="modal-footer"><button class="button secondary" data-close="export-dialog">返回编辑</button><button id="share-image" class="button secondary" hidden disabled>${icon('share', 18)} 系统分享</button><button id="save-file" class="button secondary" hidden disabled>另存为文件…</button><button id="save-image" class="button primary" disabled>${icon('download', 18)} <span id="save-label">保存图片</span></button></div>
</dialog>
<dialog id="help-dialog" class="modal help-modal" aria-labelledby="help-title"><div class="modal-header"><div><span class="eyebrow">A QUICK GUIDE</span><h2 id="help-title">三步，安心分享。</h2></div><button class="icon-button" data-close="help-dialog" aria-label="关闭使用帮助">${icon('close')}</button></div><div class="help-content"><div class="help-step"><span>01</span><div><h3>导入你的图片</h3><p>选择、拖入或粘贴一张图片，原文件不会被修改。HEIC 将在本机转换。</p></div></div><div class="help-step"><span>02</span><div><h3>标记要处理的部分</h3><p>用矩形、椭圆或画笔创建区域。切换到选择工具可移动区域，拖动矩形或椭圆的四角可调整大小。每个区域都能独立设置效果与强度。</p></div></div><div class="help-step"><span>03</span><div><h3>检查，然后导出</h3><p>按住对比可查看原图，放大检查遮挡效果。安卓应用可直接保存到相册或另存为文件；手机浏览器下载的图片通常在“文件”的下载目录中。点击“返回编辑”可继续调整。</p></div></div><div class="help-shortcuts"><span><kbd>V / R / E / B / H</kbd> 切换工具</span><span><kbd>Ctrl / ⌘ Z</kbd> 撤销</span><span><kbd>Ctrl / ⌘ Shift Z</kbd> 重做</span><span><kbd>Delete</kbd> 删除选区</span><span><kbd>方向键</kbd> 微调选区</span><span>手机：单指绘制，双指缩放与移动</span></div><p class="help-note">关闭后不保留编辑。建议及时导出；大图处理取决于设备内存，最高支持 3200 万像素、单边 16384 像素。</p></div></dialog>
`;
