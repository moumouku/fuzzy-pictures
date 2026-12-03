import './style.css';
import { layout, icon } from './ui';
import { canvas, context, PreviewRenderer, exportImage } from './effects';
import { loadImage, makeDemo } from './image';
import { nativeCapabilities, openNativeSavedImage, saveNativeImage } from './native-save';
import { History, bounds, clamp, clone, contains, fingerprint, shapeNames, translated, type Effect, type Point, type Region, type Tool } from './model';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
document.querySelector<HTMLDivElement>('#app')!.innerHTML = layout;
const display = $<HTMLCanvasElement>('editor-canvas');
const viewport = $('viewport');
const fileInput = $<HTMLInputElement>('file-input');
const strengthInput = $<HTMLInputElement>('strength');
const exportDialog = $<HTMLDialogElement>('export-dialog');
const helpDialog = $<HTMLDialogElement>('help-dialog');
const history = new History();
const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let original: HTMLCanvasElement | null = null;
let renderer: PreviewRenderer | null = null;
let processed: HTMLCanvasElement | null = null;
let regions: Region[] = [];
let selectedId: string | null = null;
let tool: Tool = 'rect';
let defaultEffect: Effect = 'blur';
let defaultStrength = 65;
let brushSize = 6;
let filename = '图片';
let savedFingerprint = '[]';
let operationBusy = false;
let compare = false;
let spaceHeld = false;
let draft: Region | null = null;
let view = { x: 0, y: 0, scale: 1, fit: 1 };
let cssWidth = 0, cssHeight = 0;
let drawRequested = false, previewRequested = false;
let toastTimer: ReturnType<typeof setTimeout>;
const checker = canvas(24, 24);
const checkerCtx = context(checker);
checkerCtx.fillStyle = '#e6e7eb'; checkerCtx.fillRect(0, 0, 24, 24);
checkerCtx.fillStyle = '#f8f8fa'; checkerCtx.fillRect(0, 0, 12, 12); checkerCtx.fillRect(12, 12, 12, 12);

function toast(message: string, error = false) {
  clearTimeout(toastTimer);
  const node = $('toast');
  (exportDialog.open ? exportDialog : helpDialog.open ? helpDialog : document.body).append(node);
  node.textContent = message;
  node.classList.toggle('error', error);
  node.hidden = false;
  toastTimer = setTimeout(() => { node.hidden = true; }, error ? 6500 : 3600);
}
function selected() { return regions.find(r => r.id === selectedId); }
function dirty() { return !!original && fingerprint(regions) !== savedFingerprint; }
function confirmReplace() { return !dirty() || window.confirm('当前编辑尚未导出。导入另一张图片将丢失这些编辑，仍要继续吗？'); }
function setBusy(busy: boolean, message = '正在读取图片…') {
  operationBusy = busy;
  $('busy').hidden = !busy;
  $('busy-text').textContent = message;
  document.querySelector<HTMLElement>('.editor')!.inert = busy;
  refreshUI(false);
}
function setTool(next: Tool) {
  cancelDrag();
  tool = next;
  refreshUI(false);
  scheduleDraw();
}
function refreshUI(rebuildList = true) {
  const region = selected();
  const effect = region?.effect ?? defaultEffect;
  const strength = region?.strength ?? defaultStrength;
  const loaded = !!original;
  $('empty-state').hidden = loaded;
  display.hidden = !loaded;
  $('tool-rail').hidden = !loaded;
  $('canvas-controls').hidden = !loaded;
  $<HTMLButtonElement>('export').disabled = !loaded || operationBusy;
  $<HTMLButtonElement>('undo').disabled = !history.canUndo || operationBusy;
  $<HTMLButtonElement>('redo').disabled = !history.canRedo || operationBusy;
  $<HTMLButtonElement>('clear-regions').disabled = !regions.length || operationBusy;
  $('region-count').textContent = String(regions.length);
  $('region-empty').hidden = regions.length > 0;
  $('settings-scope').textContent = region ? `正在调整区域 ${regions.indexOf(region) + 1}` : '新区域默认设置';
  strengthInput.value = String(strength);
  strengthInput.style.setProperty('--range-progress', `${strength}%`);
  $('strength-value').textContent = String(strength);
  $('brush-settings').hidden = tool !== 'brush';
  document.querySelectorAll<HTMLButtonElement>('[data-effect]').forEach(button => {
    const active = button.dataset.effect === effect;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach(button => {
    const active = button.dataset.tool === tool;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  display.style.cursor = compare ? 'default' : tool === 'hand' || spaceHeld ? 'grab' : tool === 'select' ? 'default' : 'crosshair';
  const hints: Record<Tool, string> = {
    rect: '拖动绘制矩形 · 可连续添加多个区域', ellipse: '拖动绘制椭圆 · 可连续添加多个区域',
    brush: '按住并涂抹 · 松开后应用效果', select: '点选区域后拖动 · 拖动四角调整大小 · 方向键微调', hand: '拖动画布 · 滚轮或双指缩放',
  };
  $('canvas-hint').textContent = loaded ? hints[tool] : '从一张图片开始，所有处理都在本机完成。';
  if (rebuildList) {
    $('region-list').innerHTML = regions.map((r, i) => `<li class="region-item ${r.id === selectedId ? 'selected' : ''}"><button class="region-select" data-region="${r.id}" aria-pressed="${r.id === selectedId}" aria-label="选择区域 ${i + 1}，${shapeNames[r.shape]}，${r.effect === 'blur' ? '柔化模糊' : '马赛克'}"><span class="region-symbol">${icon(r.shape, 18)}</span><span class="region-description"><strong>区域 ${String(i + 1).padStart(2, '0')}</strong><small>${shapeNames[r.shape]} · ${r.effect === 'blur' ? '柔化模糊' : '马赛克'} · ${r.strength}</small></span></button><button class="region-delete icon-button" data-delete="${r.id}" title="删除区域 ${i + 1}" aria-label="删除区域 ${i + 1}">${icon('trash', 16)}</button></li>`).join('');
  }
}
function commit() {
  history.commit(regions);
  refreshUI();
  schedulePreview();
}
function updateSelected(change: Partial<Region>, save = true) {
  if (!selected()) return;
  regions = regions.map(r => r.id === selectedId ? { ...r, ...change } : r);
  if (save) commit();
  else { refreshUI(false); schedulePreview(); }
}
function schedulePreview() {
  if (previewRequested) return;
  previewRequested = true;
  requestAnimationFrame(() => {
    previewRequested = false;
    if (!renderer) return;
    try { processed = renderer.render(regions); }
    catch { toast('当前设备内存不足，无法预览这个区域。请减少区域大小或导入较小的图片。', true); }
    scheduleDraw();
  });
}
function scheduleDraw() {
  if (drawRequested) return;
  drawRequested = true;
  requestAnimationFrame(() => { drawRequested = false; draw(); });
}
function fitImage() {
  if (!original || !cssWidth || !cssHeight) return;
  const horizontal = cssWidth < 640 ? 30 : 130;
  const vertical = cssWidth < 640 ? 160 : 100;
  view.fit = Math.max(0.001, Math.min((cssWidth - horizontal) / original.width, (cssHeight - vertical) / original.height));
  view.scale = view.fit;
  view.x = (cssWidth - original.width * view.scale) / 2;
  view.y = (cssHeight - original.height * view.scale) / 2;
  scheduleDraw();
}
function zoom(factor: number, anchor: Point = { x: cssWidth / 2, y: cssHeight / 2 }) {
  if (!original) return;
  const next = clamp(view.scale * factor, view.fit * 0.25, Math.max(12, view.fit * 20));
  const p = toOriginal(anchor);
  view.scale = next; view.x = anchor.x - p.x * next; view.y = anchor.y - p.y * next;
  scheduleDraw();
}
function toOriginal(p: Point): Point { return { x: (p.x - view.x) / view.scale, y: (p.y - view.y) / view.scale }; }
function localPoint(event: PointerEvent | WheelEvent): Point {
  const rect = display.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}
function inImage(p: Point) { return !!original && p.x >= 0 && p.y >= 0 && p.x <= original.width && p.y <= original.height; }
function clampedPoint(p: Point): Point { return { x: clamp(p.x, 0, original!.width), y: clamp(p.y, 0, original!.height) }; }
function corners(r: Region) {
  const b = bounds(r);
  return [{ x: b.x, y: b.y }, { x: b.x + b.width, y: b.y }, { x: b.x + b.width, y: b.y + b.height }, { x: b.x, y: b.y + b.height }];
}
function outline(ctx: CanvasRenderingContext2D, r: Region, active: boolean) {
  const b = bounds(r);
  ctx.save();
  ctx.lineWidth = (active ? 1.8 : 1) / view.scale;
  ctx.strokeStyle = active ? '#c4b5ff' : '#ffffff88';
  ctx.setLineDash([5 / view.scale, 4 / view.scale]);
  ctx.beginPath();
  if (r.shape === 'ellipse') ctx.ellipse(b.x + b.width / 2, b.y + b.height / 2, Math.max(0.01, b.width / 2), Math.max(0.01, b.height / 2), 0, 0, 2 * Math.PI);
  else ctx.rect(b.x, b.y, b.width, b.height);
  ctx.stroke();
  ctx.setLineDash([]);
  if (active && r.shape !== 'brush' && tool === 'select' && !draft) {
    const size = 8 / view.scale;
    for (const p of corners(r)) {
      ctx.fillStyle = '#fff'; ctx.fillRect(p.x - size / 2, p.y - size / 2, size, size);
      ctx.strokeStyle = '#8064e6'; ctx.strokeRect(p.x - size / 2, p.y - size / 2, size, size);
    }
  }
  if (r.shape === 'brush' && draft) {
    ctx.beginPath(); ctx.strokeStyle = '#bba8ff88'; ctx.fillStyle = '#bba8ff88';
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = r.brushSize;
    r.points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    if (r.points.length === 1) { ctx.arc(r.points[0].x, r.points[0].y, r.brushSize / 2, 0, Math.PI * 2); ctx.fill(); }
    else ctx.stroke();
  }
  ctx.restore();
}
function draw() {
  const ctx = display.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssWidth, cssHeight);
  if (!original || !renderer) return;
  ctx.save();
  ctx.translate(view.x, view.y); ctx.scale(view.scale, view.scale);
  const pattern = ctx.createPattern(checker, 'repeat')!;
  pattern.setTransform(new DOMMatrix().scale(1 / view.scale));
  ctx.fillStyle = pattern; ctx.fillRect(0, 0, original.width, original.height);
  ctx.drawImage(compare ? renderer.source : processed ?? renderer.source, 0, 0, original.width, original.height);
  if (!compare) {
    for (const r of regions) if (r.shape !== 'brush' || r.id === selectedId) outline(ctx, r, r.id === selectedId);
    if (draft) outline(ctx, draft, true);
  }
  ctx.restore();
  $('zoom-label').textContent = `${Math.round(view.scale * 100)}%`;
}
new ResizeObserver(() => {
  const rect = viewport.getBoundingClientRect();
  const nextWidth = Math.round(rect.width), nextHeight = Math.round(rect.height);
  if (nextWidth === cssWidth && nextHeight === cssHeight) return;
  const oldCenter = cssWidth ? toOriginal({ x: cssWidth / 2, y: cssHeight / 2 }) : null;
  const fitted = Math.abs(view.scale - view.fit) < 0.0001;
  cssWidth = nextWidth; cssHeight = nextHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  display.width = Math.round(cssWidth * dpr); display.height = Math.round(cssHeight * dpr);
  if (fitted || !oldCenter) fitImage();
  else { view.x = cssWidth / 2 - oldCenter.x * view.scale; view.y = cssHeight / 2 - oldCenter.y * view.scale; }
  scheduleDraw();
}).observe(viewport);

function installImage(source: HTMLCanvasElement, name: string) {
  cancelDrag();
  renderer?.destroy();
  if (original) original.width = original.height = 1;
  original = source; filename = name; renderer = new PreviewRenderer(source);
  processed = renderer.render([]);
  regions = []; selectedId = null; savedFingerprint = '[]'; history.reset(); tool = 'rect';
  $('file-name').textContent = name;
  $('file-name').title = name;
  $('file-size').textContent = `${source.width} × ${source.height}`;
  refreshUI(); fitImage();
}
async function importFile(file?: File) {
  if (!file || operationBusy || !confirmReplace()) return;
  setBusy(true);
  try {
    const source = await loadImage(file, text => { $('busy-text').textContent = text; });
    installImage(source, file.name);
    toast('图片已就绪，选择工具开始标记。');
  } catch (error) { toast(error instanceof Error ? error.message : '图片导入失败，请尝试其他图片。', true); }
  finally { setBusy(false); fileInput.value = ''; }
}
function chooseFile() { if (!operationBusy) fileInput.click(); }
$('import').onclick = chooseFile;
$('choose-image').onclick = chooseFile;
fileInput.onchange = () => { void importFile(fileInput.files?.[0]); };
$('demo').onclick = () => {
  if (!confirmReplace()) return;
  installImage(makeDemo(), '山海之间 · 示例.png');
  toast('试试框住卡片上的姓名和手机号。');
};
let dragDepth = 0;
document.addEventListener('dragenter', event => {
  if (!event.dataTransfer?.types.includes('Files') || exportDialog.open || helpDialog.open) return;
  event.preventDefault(); dragDepth++; $('drop-overlay').hidden = false;
});
document.addEventListener('dragover', event => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault(); });
document.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('drop-overlay').hidden = true; } });
document.addEventListener('drop', event => {
  event.preventDefault(); dragDepth = 0; $('drop-overlay').hidden = true;
  if (!exportDialog.open && !helpDialog.open) void importFile(event.dataTransfer?.files[0]);
});
document.addEventListener('paste', event => {
  if (exportDialog.open || helpDialog.open || operationBusy) return;
  const item = Array.from(event.clipboardData?.items ?? []).find(i => i.type.startsWith('image/'));
  const file = item?.getAsFile();
  if (file) { event.preventDefault(); void importFile(file); }
});

type Drag = { kind: 'draw' | 'pan' | 'move' | 'resize'; start: Point; screen: Point; oldView: typeof view; region?: Region; corner?: number; before: Region[] };
let drag: Drag | null = null;
const pointers = new Map<number, Point>();
let gesture: { distance: number; scale: number; anchor: Point } | null = null;
function cancelDrag() {
  if (drag && (drag.kind === 'move' || drag.kind === 'resize')) regions = drag.before;
  drag = null; draft = null; gesture = null; pointers.clear();
}
function pointerStart(event: PointerEvent) {
  if (!original || operationBusy || (event.pointerType === 'mouse' && event.button !== 0 && event.button !== 1)) return;
  event.preventDefault();
  display.focus({ preventScroll: true });
  display.setPointerCapture(event.pointerId);
  const screen = localPoint(event), p = toOriginal(screen);
  pointers.set(event.pointerId, screen);
  if (pointers.size === 2) {
    if (drag && (drag.kind === 'move' || drag.kind === 'resize')) regions = drag.before;
    drag = null; draft = null;
    const [a, b] = [...pointers.values()];
    gesture = { distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)), scale: view.scale,
      anchor: toOriginal({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }) };
    scheduleDraw(); return;
  }
  if (pointers.size > 2) return;
  const base = { start: p, screen, oldView: { ...view }, before: clone(regions) };
  if (tool === 'hand' || spaceHeld || event.button === 1) { drag = { ...base, kind: 'pan' }; return; }
  if (tool === 'select') {
    const r = selected();
    const corner = r && r.shape !== 'brush' ? corners(r).findIndex(c => Math.hypot(c.x - p.x, c.y - p.y) < 13 / view.scale) : -1;
    if (r && corner >= 0) drag = { ...base, kind: 'resize', region: clone(r), corner };
    else {
      const hit = [...regions].reverse().find(r => contains(r, p, 4 / view.scale));
      selectedId = hit?.id ?? null;
      if (hit) drag = { ...base, kind: 'move', region: clone(hit) };
    }
    refreshUI(); scheduleDraw(); return;
  }
  if (!inImage(p)) return;
  selectedId = null;
  const start = clampedPoint(p);
  draft = { id: typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `r${Date.now()}${Math.random().toString(36).slice(2)}`,
    shape: tool, effect: defaultEffect, strength: defaultStrength, x: start.x, y: start.y, width: 0, height: 0,
    points: tool === 'brush' ? [start] : [], brushSize: Math.min(original.width, original.height) * brushSize / 100 };
  drag = { ...base, start, kind: 'draw' };
  refreshUI(); scheduleDraw();
}
function pointerMove(event: PointerEvent) {
  if (!pointers.has(event.pointerId) || !original) return;
  const screen = localPoint(event); pointers.set(event.pointerId, screen);
  if (gesture && pointers.size >= 2) {
    const [a, b] = [...pointers.values()];
    view.scale = clamp(gesture.scale * Math.hypot(b.x - a.x, b.y - a.y) / gesture.distance, view.fit * 0.25, Math.max(12, view.fit * 20));
    view.x = (a.x + b.x) / 2 - gesture.anchor.x * view.scale;
    view.y = (a.y + b.y) / 2 - gesture.anchor.y * view.scale;
    scheduleDraw(); return;
  }
  if (!drag) return;
  const p = toOriginal(screen);
  if (drag.kind === 'pan') {
    view.x = drag.oldView.x + screen.x - drag.screen.x; view.y = drag.oldView.y + screen.y - drag.screen.y;
  } else if (drag.kind === 'draw' && draft) {
    const end = clampedPoint(p);
    if (draft.shape === 'brush') {
      const last = draft.points[draft.points.length - 1];
      if (Math.hypot(last.x - end.x, last.y - end.y) * view.scale >= 1.5 && draft.points.length < 20000) draft.points.push(end);
    } else {
      draft.x = Math.min(drag.start.x, end.x); draft.y = Math.min(drag.start.y, end.y);
      draft.width = Math.abs(end.x - drag.start.x); draft.height = Math.abs(end.y - drag.start.y);
    }
  } else if (drag.kind === 'move' && drag.region) {
    const moved = translated(drag.region, p.x - drag.start.x, p.y - drag.start.y, original.width, original.height);
    regions = regions.map(r => r.id === moved.id ? moved : r);
  } else if (drag.kind === 'resize' && drag.region) {
    const opposite = corners(drag.region)[(drag.corner! + 2) % 4], end = clampedPoint(p);
    const resized = { ...drag.region, x: Math.min(opposite.x, end.x), y: Math.min(opposite.y, end.y), width: Math.max(1, Math.abs(end.x - opposite.x)), height: Math.max(1, Math.abs(end.y - opposite.y)) };
    regions = regions.map(r => r.id === resized.id ? resized : r);
  }
  scheduleDraw();
}
function pointerEnd(event: PointerEvent) {
  pointers.delete(event.pointerId);
  if (gesture) { if (pointers.size < 2) gesture = null; drag = null; return; }
  if (!drag) return;
  if (event.type === 'pointercancel') {
    if (drag.kind === 'move' || drag.kind === 'resize') regions = drag.before;
    draft = null; drag = null; refreshUI(); scheduleDraw(); return;
  }
  if (drag.kind === 'draw' && draft) {
    if (draft.shape === 'brush' || (draft.width * view.scale >= 3 && draft.height * view.scale >= 3)) {
      regions = [...regions, clone(draft)]; selectedId = draft.id;
    }
    draft = null;
  }
  const changed = drag.kind !== 'pan'; drag = null;
  if (changed) commit();
  scheduleDraw();
}
display.addEventListener('pointerdown', pointerStart);
display.addEventListener('pointermove', pointerMove);
display.addEventListener('pointerup', pointerEnd);
display.addEventListener('pointercancel', pointerEnd);
display.addEventListener('wheel', event => {
  if (!original) return;
  event.preventDefault(); zoom(Math.exp(-event.deltaY * 0.002), localPoint(event));
}, { passive: false });

function deleteRegion(id: string) {
  regions = regions.filter(r => r.id !== id);
  if (selectedId === id) selectedId = null;
  commit();
}
function navigateHistory(redo = false) {
  cancelDrag(); regions = redo ? history.redo() : history.undo();
  if (!regions.some(r => r.id === selectedId)) selectedId = regions.at(-1)?.id ?? null;
  refreshUI(); schedulePreview();
}
$('undo').onclick = () => navigateHistory();
$('redo').onclick = () => navigateHistory(true);
$('clear-regions').onclick = () => {
  if (!regions.length || !window.confirm('确定清除所有处理区域吗？此操作可以撤销。')) return;
  regions = []; selectedId = null; commit();
};
$('region-list').onclick = event => {
  const target = event.target as Element;
  const remove = target.closest<HTMLElement>('[data-delete]');
  if (remove) { deleteRegion(remove.dataset.delete!); return; }
  const button = target.closest<HTMLElement>('[data-region]');
  if (button) { selectedId = button.dataset.region!; setTool('select'); refreshUI(); }
};
document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach(button => { button.onclick = () => setTool(button.dataset.tool as Tool); });
document.querySelectorAll<HTMLButtonElement>('[data-effect]').forEach(button => {
  button.onclick = () => {
    defaultEffect = button.dataset.effect as Effect;
    if (selected()) updateSelected({ effect: defaultEffect }); else refreshUI(false);
  };
});
strengthInput.oninput = () => {
  defaultStrength = Number(strengthInput.value);
  if (selected()) updateSelected({ strength: defaultStrength }, false);
  else refreshUI(false);
};
strengthInput.onchange = () => { if (selected()) commit(); };
$<HTMLInputElement>('brush-size').oninput = event => {
  brushSize = Number((event.target as HTMLInputElement).value);
  $('brush-value').textContent = String(brushSize);
};
$('zoom-in').onclick = () => zoom(1.25);
$('zoom-out').onclick = () => zoom(0.8);
$('fit').onclick = fitImage;
function endCompare() { compare = false; scheduleDraw(); }
$('compare').addEventListener('pointerdown', event => {
  compare = true; $('compare').setPointerCapture(event.pointerId); scheduleDraw();
});
$('compare').addEventListener('pointerup', endCompare);
$('compare').addEventListener('pointercancel', endCompare);
$('compare').addEventListener('keydown', event => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); compare = true; scheduleDraw(); } });
$('compare').addEventListener('keyup', endCompare);
$('compare').addEventListener('blur', endCompare);
window.addEventListener('blur', () => { spaceHeld = false; endCompare(); cancelDrag(); refreshUI(false); scheduleDraw(); });
window.addEventListener('beforeunload', event => { if (dirty()) { event.preventDefault(); event.returnValue = ''; } });
document.addEventListener('keydown', event => {
  if (operationBusy || exportDialog.open || helpDialog.open || (event.target instanceof HTMLElement && event.target.matches('input, textarea, select, [contenteditable="true"]'))) return;
  const mod = event.ctrlKey || event.metaKey;
  if (mod && event.key.toLowerCase() === 'z') { event.preventDefault(); navigateHistory(event.shiftKey); return; }
  if (mod && event.key.toLowerCase() === 'y') { event.preventDefault(); navigateHistory(true); return; }
  if (mod) return;
  if (event.key === 'Escape') { cancelDrag(); selectedId = null; refreshUI(); scheduleDraw(); return; }
  if (event.key === ' ' && event.target === display) { event.preventDefault(); spaceHeld = true; refreshUI(false); return; }
  if (event.target instanceof HTMLButtonElement || event.target instanceof HTMLAnchorElement) return;
  const shortcuts: Record<string, Tool> = { v: 'select', r: 'rect', e: 'ellipse', b: 'brush', h: 'hand' };
  if (shortcuts[event.key.toLowerCase()]) { setTool(shortcuts[event.key.toLowerCase()]); return; }
  if ((event.key === 'Delete' || event.key === 'Backspace') && selectedId) { event.preventDefault(); deleteRegion(selectedId); }
  if (event.key.startsWith('Arrow') && selected() && original) {
    event.preventDefault();
    const step = event.shiftKey ? 10 : 1;
    const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
    const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
    const moved = translated(selected()!, dx, dy, original.width, original.height);
    regions = regions.map(r => r.id === moved.id ? moved : r); commit();
  }
});
document.addEventListener('keyup', event => { if (event.key === ' ') { spaceHeld = false; refreshUI(false); } });

// Export is prepared before a save/share click so browser user-gesture permission is preserved.
let exportFormat: 'png' | 'jpeg' = 'png';
let exportBlob: Blob | null = null;
let exportUrl = '';
let exportGeneration = 0;
let exporting = false;
let saveOperation: AbortController | null = null;
let savedImageId = '';
function unsupportedAndroidPackage() {
  return /Android/i.test(navigator.userAgent) && location.hostname === 'appassets.androidplatform.net' && !nativeCapabilities();
}
function clearSavedActions() {
  savedImageId = '';
  $('saved-actions').hidden = true;
  $('view-saved-image').hidden = true;
  $('view-saved-folder').hidden = true;
  $('saved-location-guide').hidden = true;
}
function exportName() {
  const base = filename.includes('.') ? filename.slice(0, filename.lastIndexOf('.')) : filename;
  const cleaned = [...base].filter(c => !'<>:"/|?*'.includes(c) && c.charCodeAt(0) !== 92 && c.charCodeAt(0) > 31).join('').replace(/\.{2,}/g, '.').replace(/^\.+|[ .]+$/g, '');
  return `${[...cleaned].slice(0, 50).join('') || '图片'}-已处理.${exportFormat === 'jpeg' ? 'jpg' : 'png'}`;
}
function invalidateExport() {
  exportBlob = null;
  $<HTMLButtonElement>('save-image').disabled = true;
  $<HTMLButtonElement>('share-image').disabled = true;
  $<HTMLButtonElement>('save-file').disabled = true;
}
function revokeExportUrl() {
  if (exportUrl) URL.revokeObjectURL(exportUrl);
  exportUrl = '';
}
function markExported() { savedFingerprint = fingerprint(regions); }
function bytes(size: number) { return size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`; }
async function prepareExport() {
  if (!original || !exportDialog.open) return;
  const generation = ++exportGeneration;
  exporting = true; invalidateExport();
  $('save-result').hidden = true;
  clearSavedActions();
  const format = exportFormat;
  $('export-progress').hidden = false;
  $('export-progress-text').textContent = '正在生成图片…';
  $('export-progress').classList.remove('failed');
  $('export-preview').classList.add('generating');
  document.querySelectorAll<HTMLButtonElement>('[data-format]').forEach(b => { b.disabled = true; });
  $<HTMLInputElement>('quality').disabled = true;
  await new Promise(resolve => setTimeout(resolve, 30));
  try {
    const blob = await exportImage(original, clone(regions), format, Number($<HTMLInputElement>('quality').value) / 100,
      text => { if (generation === exportGeneration) $('export-progress-text').textContent = text; });
    if (generation !== exportGeneration || !exportDialog.open) return;
    revokeExportUrl(); exportBlob = blob; exportUrl = URL.createObjectURL(blob);
    $<HTMLImageElement>('export-preview').src = exportUrl;
    $('export-preview').classList.remove('generating');
    $('export-progress').hidden = true;
    $('export-detail').textContent = `${original.width} × ${original.height} 像素 · ${bytes(blob.size)} · 已移除原始附加信息`;
    const file = new File([blob], exportName(), { type: blob.type });
    let canShare = false;
    try { canShare = !!navigator.canShare?.({ files: [file] }); } catch { /* A browser may expose the API but deny file sharing. */ }
    $('share-image').hidden = !canShare;
    $<HTMLButtonElement>('share-image').disabled = false;
    $<HTMLButtonElement>('save-image').disabled = unsupportedAndroidPackage();
    $<HTMLButtonElement>('save-file').disabled = false;
  } catch (error) {
    if (generation !== exportGeneration) return;
    $('export-progress').classList.add('failed');
    $('export-progress-text').textContent = error instanceof Error ? error.message : '图片生成失败，请减少区域或使用较小的原图。';
    $('export-detail').textContent = '可尝试切换格式重新生成，或返回编辑器调整图片。';
  } finally {
    if (generation === exportGeneration) {
      exporting = false;
      document.querySelectorAll<HTMLButtonElement>('[data-format]').forEach(b => { b.disabled = false; });
      $<HTMLInputElement>('quality').disabled = false;
    }
  }
}
$('export').onclick = () => {
  if (!original || operationBusy) return;
  endCompare(); cancelDrag();
  $('export-dimensions').textContent = `${original.width} × ${original.height}`;
  const capabilities = nativeCapabilities();
  const unsupportedPackage = unsupportedAndroidPackage();
  $('save-label').textContent = capabilities?.gallery || unsupportedPackage ? '保存到相册' : capabilities?.documents ? '选择保存位置' : isMobile ? '下载图片' : '保存图片';
  $('save-file').hidden = !capabilities?.gallery || !capabilities.documents;
  $('mobile-save-tip').hidden = !isMobile && !capabilities;
  $('mobile-save-tip').textContent = unsupportedPackage
    ? '当前安装包是旧版，不能保存到相册。请安装最新版“雾图（相册版）”。'
    : capabilities?.gallery
    ? '直接保存到系统相册的“雾图”相册。保存后可点“查看刚保存的图片”，或打开保存文件夹。'
    : capabilities?.documents ? '点击后选择文件夹并确认保存。此系统版本通过文件选择器保存图片。'
    : '下载图片通常保存在“文件”或“文件管理”的 Download / 下载目录，不会自动存入相册。可使用系统分享选择其他应用。';
  exportDialog.showModal();
  void prepareExport();
};
document.querySelectorAll<HTMLButtonElement>('[data-format]').forEach(button => {
  button.onclick = () => {
    if (exporting || saveOperation) return;
    exportFormat = button.dataset.format as 'png' | 'jpeg';
    document.querySelectorAll<HTMLButtonElement>('[data-format]').forEach(b => {
      b.classList.toggle('active', b === button); b.setAttribute('aria-pressed', String(b === button));
    });
    $('quality-settings').hidden = exportFormat !== 'jpeg';
    void prepareExport();
  };
});
$<HTMLInputElement>('quality').oninput = event => {
  $('quality-value').textContent = `${(event.target as HTMLInputElement).value}%`;
  invalidateExport();
};
$<HTMLInputElement>('quality').onchange = () => { void prepareExport(); };
interface SavePickerWindow extends Window {
  showSaveFilePicker?: (options: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<{ createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }> }>;
}
function showSaveResult(message: string, error = false) {
  $('save-result').textContent = message;
  $('save-result').classList.toggle('error', error);
  $('save-result').hidden = false;
  $('save-result').scrollIntoView({ block: 'center' });
}
async function saveToDevice(destination: 'gallery' | 'documents') {
  if (!exportBlob || exporting || saveOperation) return;
  const operation = new AbortController();
  saveOperation = operation;
  clearSavedActions();
  const generation = exportGeneration;
  $<HTMLButtonElement>('save-image').disabled = true;
  $<HTMLButtonElement>('save-file').disabled = true;
  $<HTMLButtonElement>('share-image').disabled = true;
  document.querySelectorAll<HTMLButtonElement>('[data-format]').forEach(b => { b.disabled = true; });
  $<HTMLInputElement>('quality').disabled = true;
  showSaveResult(destination === 'gallery' ? '正在保存到相册…' : '请选择保存位置，并在系统窗口中确认。');
  try {
    const result = await saveNativeImage(exportBlob, exportName(), destination, operation.signal);
    if (!exportDialog.open || generation !== exportGeneration) return;
    if (result.ok) {
      markExported();
      savedImageId = result.id;
      $('view-saved-image').hidden = !result.canOpenImage;
      $('view-saved-folder').hidden = !result.canOpenFolder;
      $('saved-location-guide').hidden = destination !== 'gallery';
      $('saved-actions').hidden = !result.canOpenImage && !result.canOpenFolder;
      showSaveResult([result.message, result.location].filter(Boolean).join('\n'));
    } else showSaveResult(result.cancelled ? '已取消保存，图片仍保留在这里，可重新保存或返回编辑。' : result.message, !result.cancelled);
  } catch (error) {
    if (!operation.signal.aborted && exportDialog.open) showSaveResult(error instanceof Error ? error.message : '保存失败，请重试。', true);
  } finally {
    if (saveOperation === operation) saveOperation = null;
    if (exportDialog.open && generation === exportGeneration) {
      $<HTMLButtonElement>('save-image').disabled = false;
      $<HTMLButtonElement>('save-file').disabled = false;
      $<HTMLButtonElement>('share-image').disabled = false;
      document.querySelectorAll<HTMLButtonElement>('[data-format]').forEach(b => { b.disabled = false; });
      $<HTMLInputElement>('quality').disabled = false;
    }
  }
}
$('view-saved-image').onclick = () => {
  if (!savedImageId) return;
  const error = openNativeSavedImage(savedImageId);
  if (error) showSaveResult(error, true);
};
$('view-saved-folder').onclick = () => {
  if (!savedImageId) return;
  const error = openNativeSavedImage(savedImageId, true);
  if (error) showSaveResult(error, true);
};
window.addEventListener('foggy-open-result', event => {
  const result = (event as CustomEvent<{ id: string; message: string }>).detail;
  if (result?.id === savedImageId && exportDialog.open) showSaveResult(result.message, true);
});
$('save-file').onclick = () => { void saveToDevice('documents'); };
$('save-image').onclick = async () => {
  if (!exportBlob || exporting || saveOperation || unsupportedAndroidPackage()) return;
  const capabilities = nativeCapabilities();
  if (capabilities?.gallery || capabilities?.documents) {
    await saveToDevice(capabilities.gallery ? 'gallery' : 'documents');
    return;
  }
  const blob = exportBlob;
  const picker = (window as SavePickerWindow).showSaveFilePicker;
  if (picker && window.isSecureContext && !isMobile) {
    try {
      const handle = await picker.call(window, { suggestedName: exportName(), types: [{ description: '图片', accept: { [blob.type]: [exportFormat === 'png' ? '.png' : '.jpg'] } }] });
      const writable = await handle.createWritable(); await writable.write(blob); await writable.close();
      markExported(); showSaveResult('图片已保存到你选择的位置。');
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) showSaveResult('无法保存到该位置，请检查浏览器权限或选择其他文件夹。', true);
    }
  } else {
    const link = document.createElement('a'); link.href = exportUrl; link.download = exportName();
    document.body.append(link); link.click(); link.remove();
    markExported(); showSaveResult(isMobile
      ? `已发起下载：${exportName()}\n请到“文件 / 文件管理”的 Download（下载）目录或浏览器下载记录查看；这不表示已存入相册。`
      : `已发起下载：${exportName()}\n请在浏览器下载记录中查看保存位置。`);
  }
};
$('share-image').onclick = async () => {
  if (!exportBlob) return;
  try {
    await navigator.share({ files: [new File([exportBlob], exportName(), { type: exportBlob.type })] });
    markExported(); showSaveResult('已完成系统分享。图片去向由你选择的应用决定。');
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) showSaveResult('无法使用系统分享，请使用保存图片或另存为文件。', true);
  }
};
$('help').onclick = () => helpDialog.showModal();
document.querySelectorAll<HTMLButtonElement>('[data-close]').forEach(button => {
  button.onclick = () => $<HTMLDialogElement>(button.dataset.close!).close();
});
for (const dialog of [helpDialog, exportDialog]) {
  dialog.addEventListener('close', () => {
    $(dialog === helpDialog ? 'help' : 'export').focus({ preventScroll: true });
  });
  dialog.addEventListener('click', event => {
    const rect = dialog.getBoundingClientRect();
    if (event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) dialog.close();
  });
}
window.foggyHandleBack = () => {
  if (exportDialog.open) { exportDialog.close(); return true; }
  if (helpDialog.open) { helpDialog.close(); return true; }
  if (operationBusy) return true;
  if (dirty()) return !window.confirm('当前编辑尚未导出，确定退出吗？');
  return false;
};
exportDialog.addEventListener('close', () => {
  saveOperation?.abort(); saveOperation = null;
  clearSavedActions();
  exportGeneration++; exporting = false; invalidateExport(); revokeExportUrl();
  $<HTMLImageElement>('export-preview').removeAttribute('src');
});
refreshUI();
