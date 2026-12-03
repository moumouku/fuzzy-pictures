import { canvas, context } from './effects';

const MAX_PIXELS = 32_000_000;
const MAX_SIDE = 16384;

async function decode(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally { URL.revokeObjectURL(url); }
}

function convertHeic(file: File): Promise<ImageBitmap> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./heic.worker.ts', import.meta.url), { type: 'module' });
    const finish = () => { clearTimeout(timer); worker.terminate(); };
    const timer = setTimeout(() => { finish(); reject(new Error('HEIC 转换超时，请尝试导入较小的图片。')); }, 120_000);
    worker.onmessage = event => {
      finish();
      if (event.data.error) reject(new Error('无法读取这张 HEIC 图片，请尝试将其转换成 JPEG 后导入。'));
      else resolve(event.data.bitmap);
    };
    worker.onerror = () => { finish(); reject(new Error('HEIC 解码器加载失败，请检查网络或改用 JPEG / PNG。')); };
    worker.postMessage(file);
  });
}

export async function loadImage(file: File, progress: (text: string) => void): Promise<HTMLCanvasElement> {
  if (file.size > 80 * 1024 * 1024) throw new Error('图片文件超过 80 MB，请先选择较小的图片。');
  const header = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  const brand = String.fromCharCode(...header);
  const heic = /heic|heix|hevc|hevx|mif1|msf1/.test(brand) || /\.hei[cf]$/i.test(file.name) || /hei[cf]/i.test(file.type);
  const png = header[0] === 137 && header[1] === 80 && header[2] === 78 && header[3] === 71;
  const jpeg = header[0] === 255 && header[1] === 216 && header[2] === 255;
  const webp = brand.startsWith('RIFF') && brand.slice(8, 12) === 'WEBP';
  if (!heic && !png && !jpeg && !webp) throw new Error('请导入 JPEG、PNG、WebP 或 HEIC 图片。暂不支持 GIF 和 SVG。');
  progress('正在读取图片…');
  let image: HTMLImageElement | ImageBitmap;
  try { image = await decode(file); }
  catch {
    if (!heic) throw new Error('这张图片无法读取，文件可能已损坏或格式不受支持。');
    progress('正在本机转换 HEIC，较大的图片可能需要一些时间…');
    image = await convertHeic(file);
  }
  try {
    const width = image instanceof HTMLImageElement ? image.naturalWidth : image.width;
    const height = image instanceof HTMLImageElement ? image.naturalHeight : image.height;
    if (!width || !height) throw new Error('图片尺寸无效，请选择其他图片。');
    if (width * height > MAX_PIXELS || width > MAX_SIDE || height > MAX_SIDE) {
      throw new Error('为避免设备内存不足，首版支持最高 3200 万像素、单边不超过 16384 像素的图片。请先缩小原图。');
    }
    const result = canvas(width, height);
    const ctx = context(result);
    try {
      ctx.drawImage(image, 0, 0);
      ctx.getImageData(width - 1, height - 1, 1, 1);
    } catch {
      result.width = result.height = 1;
      throw new Error('当前设备没有足够的图片处理内存，请尝试较小的图片。');
    }
    return result;
  } finally {
    if (image instanceof ImageBitmap) image.close();
  }
}

export function makeDemo(): HTMLCanvasElement {
  const surface = canvas(1440, 1000), ctx = context(surface);
  const sky = ctx.createLinearGradient(0, 0, 0, 1000);
  sky.addColorStop(0, '#d8e5e8'); sky.addColorStop(0.48, '#f2e7d7'); sky.addColorStop(1, '#91afb1');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, 1440, 1000);
  ctx.fillStyle = '#f8ecd1'; ctx.beginPath(); ctx.arc(1120, 205, 76, 0, Math.PI * 2); ctx.fill();
  const mountains = (color: string, points: number[][]) => {
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, 1000);
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.lineTo(1440, 1000); ctx.fill();
  };
  mountains('#9bafb0', [[0, 430], [180, 325], [400, 485], [720, 260], [1020, 515], [1300, 330], [1440, 420]]);
  mountains('#728f8e', [[0, 560], [270, 450], [510, 580], [900, 440], [1170, 550], [1440, 460]]);
  ctx.fillStyle = '#80a5a6'; ctx.fillRect(0, 620, 1440, 380);
  for (let i = 0; i < 45; i++) {
    ctx.fillStyle = i % 2 ? '#9bb9b7' : '#b0c7c2';
    ctx.fillRect((i * 193) % 1440, 640 + i * 8, 40 + i * 3, 2);
  }
  ctx.fillStyle = '#d9ccb1'; ctx.beginPath(); ctx.moveTo(0, 1000); ctx.lineTo(0, 790); ctx.quadraticCurveTo(430, 655, 600, 1000); ctx.fill();
  ctx.save(); ctx.translate(760, 425); ctx.rotate(-0.055);
  ctx.shadowColor = '#203d4b44'; ctx.shadowBlur = 38; ctx.shadowOffsetY = 20;
  ctx.fillStyle = '#fffaf0'; ctx.beginPath(); ctx.roundRect(-280, -185, 570, 450, 14); ctx.fill(); ctx.shadowColor = 'transparent';
  ctx.fillStyle = '#253f40'; ctx.font = '500 22px sans-serif'; ctx.fillText('THE SLOW JOURNEY', -230, -127);
  ctx.font = 'bold 54px sans-serif'; ctx.fillText('山海之间', -234, -46);
  ctx.fillStyle = '#78918b'; ctx.font = '18px sans-serif'; ctx.fillText('A LITTLE ESCAPE, A LITTLE PEACE.', -230, -3);
  ctx.strokeStyle = '#dedbd0'; ctx.beginPath(); ctx.moveTo(-230, 35); ctx.lineTo(240, 35); ctx.stroke();
  ctx.fillStyle = '#75827b'; ctx.font = '18px sans-serif'; ctx.fillText('旅客 / TRAVELER', -230, 83);
  ctx.fillStyle = '#263f40'; ctx.font = 'bold 27px sans-serif'; ctx.fillText('林小满  138 0000 1234', -230, 128);
  ctx.fillStyle = '#75827b'; ctx.font = '18px sans-serif'; ctx.fillText('NO. 2025 0608  ·  仅为演示的虚构信息', -230, 190);
  ctx.restore();
  ctx.fillStyle = '#fff9eb'; ctx.font = '500 22px sans-serif'; ctx.fillText('周末，去山海之间。', 64, 910);
  ctx.font = '16px sans-serif'; ctx.fillText('WEEKEND POSTCARD / 01', 66, 942);
  return surface;
}
