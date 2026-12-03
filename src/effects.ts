import { imageDataRGBA } from 'stackblur-canvas';
import { bounds, clamp, type Region } from './model';

export function canvas(width: number, height: number): HTMLCanvasElement {
  const result = document.createElement('canvas');
  result.width = Math.max(1, Math.round(width));
  result.height = Math.max(1, Math.round(height));
  return result;
}
export function context(surface: HTMLCanvasElement) {
  const ctx = surface.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('当前浏览器无法创建图片画布，请换用较新的浏览器。');
  return ctx;
}

/** All coordinates remain in original-image pixels; only this renderer scales them. */
function maskPath(ctx: CanvasRenderingContext2D, region: Region, scale: number, x: number, y: number) {
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#fff';
  ctx.beginPath();
  if (region.shape === 'brush') {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = region.brushSize * scale;
    region.points.forEach((p, i) => {
      if (!i) ctx.moveTo(p.x * scale - x, p.y * scale - y);
      else ctx.lineTo(p.x * scale - x, p.y * scale - y);
    });
    if (region.points.length === 1) {
      const p = region.points[0];
      ctx.arc(p.x * scale - x, p.y * scale - y, region.brushSize * scale / 2, 0, Math.PI * 2);
      ctx.fill();
    } else ctx.stroke();
  } else {
    const left = region.x * scale - x, top = region.y * scale - y;
    const w = region.width * scale, h = region.height * scale;
    if (region.shape === 'ellipse') ctx.ellipse(left + w / 2, top + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    else ctx.rect(left, top, w, h);
    ctx.fill();
  }
}

interface Patch { image: HTMLCanvasElement; mask: HTMLCanvasElement; x: number; y: number }
function effectPatch(source: HTMLCanvasElement, region: Region, scale: number): Patch | null {
  const b = bounds(region);
  const shortSide = Math.min(source.width, source.height);
  const radius = clamp(Math.round(shortSide * (0.0007 + region.strength * 0.0004)), 1, 254);
  const padding = region.effect === 'blur' ? radius + 2 : 0;
  const x = Math.max(0, Math.floor(b.x * scale) - padding);
  const y = Math.max(0, Math.floor(b.y * scale) - padding);
  const right = Math.min(source.width, Math.ceil((b.x + b.width) * scale) + padding);
  const bottom = Math.min(source.height, Math.ceil((b.y + b.height) * scale) + padding);
  const width = right - x, height = bottom - y;
  if (width <= 0 || height <= 0) return null;
  const image = canvas(width, height), ctx = context(image);
  ctx.drawImage(source, x, y, width, height, 0, 0, width, height);
  if (region.effect === 'blur') {
    const pixels = ctx.getImageData(0, 0, width, height);
    imageDataRGBA(pixels, 0, 0, width, height, radius);
    ctx.putImageData(pixels, 0, 0);
  } else {
    const block = Math.max(2, Math.round(shortSide * (0.002 + region.strength * 0.001)));
    const tiny = canvas(Math.ceil(width / block), Math.ceil(height / block));
    context(tiny).drawImage(image, 0, 0, tiny.width, tiny.height);
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tiny, 0, 0, width, height);
    tiny.width = tiny.height = 1;
  }
  const mask = canvas(width, height);
  maskPath(context(mask), region, scale, x, y);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(mask, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  return { image, mask, x, y };
}

function composite(ctx: CanvasRenderingContext2D, patch: Patch) {
  // Replace the covered pixels, rather than stacking semi-transparent pixels on themselves.
  ctx.globalCompositeOperation = 'destination-out';
  ctx.drawImage(patch.mask, patch.x, patch.y);
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(patch.image, patch.x, patch.y);
}
function release(patch: Patch) {
  patch.image.width = patch.image.height = patch.mask.width = patch.mask.height = 1;
}

export class PreviewRenderer {
  readonly source: HTMLCanvasElement;
  readonly output: HTMLCanvasElement;
  readonly scale: number;
  private cache = new Map<string, Patch>();
  constructor(original: HTMLCanvasElement) {
    this.scale = Math.min(1, 1600 / Math.max(original.width, original.height));
    this.source = canvas(original.width * this.scale, original.height * this.scale);
    context(this.source).drawImage(original, 0, 0, this.source.width, this.source.height);
    this.output = canvas(this.source.width, this.source.height);
  }
  render(regions: Region[]) {
    const ctx = context(this.output);
    ctx.clearRect(0, 0, this.output.width, this.output.height);
    ctx.drawImage(this.source, 0, 0);
    const keep = new Set<string>();
    for (const region of regions) {
      const key = JSON.stringify(region);
      keep.add(key);
      let patch = this.cache.get(key);
      if (!patch) {
        patch = effectPatch(this.source, region, this.scale) ?? undefined;
        if (patch) this.cache.set(key, patch);
      }
      if (patch) composite(ctx, patch);
    }
    for (const [key, patch] of this.cache) {
      if (!keep.has(key)) { release(patch); this.cache.delete(key); }
    }
    return this.output;
  }
  destroy() {
    for (const patch of this.cache.values()) release(patch);
    this.cache.clear();
    this.source.width = this.source.height = this.output.width = this.output.height = 1;
  }
}

export async function exportImage(original: HTMLCanvasElement, regions: Region[], format: 'png' | 'jpeg', quality: number, progress: (text: string) => void): Promise<Blob> {
  const result = canvas(original.width, original.height);
  try {
    const ctx = context(result);
    ctx.drawImage(original, 0, 0);
    for (let i = 0; i < regions.length; i++) {
      progress(`正在处理区域 ${i + 1} / ${regions.length}…`);
      await new Promise(resolve => setTimeout(resolve, 0));
      const patch = effectPatch(original, regions[i], 1);
      if (patch) { composite(ctx, patch); release(patch); }
    }
    if (format === 'jpeg') {
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, result.width, result.height);
    }
    progress('正在生成原尺寸图片…');
    return await new Promise<Blob>((resolve, reject) => {
      result.toBlob(blob => blob ? resolve(blob) : reject(new Error('图片过大，当前设备无法导出。请尝试较小的原图。')), `image/${format}`, quality);
    });
  } finally { result.width = result.height = 1; }
}
