export type Effect = 'blur' | 'mosaic';
export type Shape = 'rect' | 'ellipse' | 'brush';
export type Tool = Shape | 'select' | 'hand';
export interface Point { x: number; y: number }
export interface Region {
  id: string;
  shape: Shape;
  effect: Effect;
  strength: number;
  x: number;
  y: number;
  width: number;
  height: number;
  points: Point[];
  brushSize: number;
}
export interface Bounds { x: number; y: number; width: number; height: number }
export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export const clone = <T>(value: T): T => structuredClone(value);
export const fingerprint = (regions: Region[]) => JSON.stringify(regions);
export const shapeNames: Record<Shape, string> = { rect: '矩形', ellipse: '椭圆', brush: '涂抹' };

export function bounds(region: Region): Bounds {
  if (region.shape !== 'brush') return { x: region.x, y: region.y, width: region.width, height: region.height };
  const xs = region.points.map(p => p.x), ys = region.points.map(p => p.y);
  const radius = region.brushSize / 2;
  const x = Math.min(...xs) - radius, y = Math.min(...ys) - radius;
  return { x, y, width: Math.max(...xs) + radius - x, height: Math.max(...ys) + radius - y };
}

export function translated(region: Region, dx: number, dy: number, width: number, height: number): Region {
  const box = bounds(region);
  // Brushes may extend beyond the image at its edges. Preserve that original overhang.
  dx = clamp(dx, -Math.max(0, box.x), Math.max(0, width - box.x - box.width));
  dy = clamp(dy, -Math.max(0, box.y), Math.max(0, height - box.y - box.height));
  return { ...region, x: region.x + dx, y: region.y + dy,
    points: region.points.map(p => ({ x: p.x + dx, y: p.y + dy })) };
}

export function contains(region: Region, p: Point, tolerance = 0): boolean {
  const b = bounds(region);
  if (p.x < b.x - tolerance || p.x > b.x + b.width + tolerance || p.y < b.y - tolerance || p.y > b.y + b.height + tolerance) return false;
  if (region.shape === 'rect') return true;
  if (region.shape === 'ellipse') {
    return ((p.x - b.x - b.width / 2) / (b.width / 2 + tolerance)) ** 2 +
      ((p.y - b.y - b.height / 2) / (b.height / 2 + tolerance)) ** 2 <= 1;
  }
  const radius = region.brushSize / 2 + tolerance;
  for (let i = 0; i < region.points.length; i++) {
    const a = region.points[i], b = region.points[Math.max(0, i - 1)];
    const dx = b.x - a.x, dy = b.y - a.y;
    const length = dx * dx + dy * dy;
    const t = length ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / length, 0, 1) : 0;
    if (Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) <= radius) return true;
  }
  return false;
}

export class History {
  private entries: Region[][] = [[]];
  private index = 0;
  get canUndo() { return this.index > 0; }
  get canRedo() { return this.index < this.entries.length - 1; }
  reset() { this.entries = [[]]; this.index = 0; }
  commit(regions: Region[]) {
    if (fingerprint(regions) === fingerprint(this.entries[this.index])) return;
    this.entries = this.entries.slice(0, this.index + 1);
    this.entries.push(clone(regions));
    if (this.entries.length > 101) this.entries.shift();
    this.index = this.entries.length - 1;
  }
  undo() { if (this.canUndo) this.index--; return clone(this.entries[this.index]); }
  redo() { if (this.canRedo) this.index++; return clone(this.entries[this.index]); }
}
