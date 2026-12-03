import { test, expect, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  errors.set(page, []);
  page.on('pageerror', error => errors.get(page)!.push(error.message));
  await page.goto('/');
});
test.afterEach(async ({ page }) => { expect(errors.get(page), 'No uncaught browser errors').toEqual([]); });

async function fixture(page: Page, alpha = false, jpeg = false) {
  return Buffer.from(await page.evaluate(async ({ alpha, jpeg }) => {
    const canvas = document.createElement('canvas'); canvas.width = 800; canvas.height = 600;
    const ctx = canvas.getContext('2d')!;
    const pixels = ctx.createImageData(800, 600);
    for (let y = 0; y < 600; y++) for (let x = 0; x < 800; x++) {
      const i = (y * 800 + x) * 4;
      pixels.data[i] = x % 8 < 4 ? 220 : 40;
      pixels.data[i + 1] = y % 8 < 4 ? 50 : 180;
      pixels.data[i + 2] = (x + y) % 16 < 8 ? 80 : 190;
      pixels.data[i + 3] = alpha ? 128 : 255;
    }
    ctx.putImageData(pixels, 0, 0);
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(b => resolve(b!), jpeg ? 'image/jpeg' : 'image/png', 0.95));
    return [...new Uint8Array(await blob.arrayBuffer())];
  }, { alpha, jpeg }));
}
async function importFixture(page: Page, alpha = false) {
  await page.locator('#file-input').setInputFiles({ name: '隐私测试.png', mimeType: 'image/png', buffer: await fixture(page, alpha) });
  await expect(page.locator('#file-size')).toHaveText('800 × 600');
  await expect(page.locator('#busy')).toBeHidden();
}
async function imageBox(page: Page) {
  await page.locator('#editor-canvas').scrollIntoViewIfNeeded();
  return page.locator('#editor-canvas').evaluate(canvas => {
    const surface = canvas as HTMLCanvasElement, ctx = surface.getContext('2d')!;
    const { width, height } = surface, rect = surface.getBoundingClientRect();
    const data = ctx.getImageData(0, Math.floor(height / 2), width, 1).data;
    let left = 0, right = width - 1;
    while (left < width && !data[left * 4 + 3]) left++;
    while (right > 0 && !data[right * 4 + 3]) right--;
    const vertical = ctx.getImageData(Math.floor(width / 2), 0, 1, height).data;
    let top = 0;
    while (top < height && !vertical[top * 4 + 3]) top++;
    const ratio = rect.width / width;
    return { x: rect.x + left * ratio, y: rect.y + top * ratio, scale: (right - left + 1) * ratio / 800 };
  });
}
async function draw(page: Page, shape: 'rect' | 'ellipse' | 'brush', start: number[], end: number[]) {
  await page.locator(`[data-tool="${shape}"]`).click();
  const b = await imageBox(page);
  await page.mouse.move(b.x + start[0] * b.scale, b.y + start[1] * b.scale);
  await page.mouse.down();
  await page.mouse.move(b.x + end[0] * b.scale, b.y + end[1] * b.scale, { steps: 15 });
  await page.mouse.up();
}
async function openExport(page: Page) {
  await page.locator('#export').click();
  await expect(page.locator('#save-image')).toBeEnabled();
  await expect(page.locator('#export-progress')).toBeHidden();
  await page.locator('#export-preview').evaluate(async image => { await (image as HTMLImageElement).decode(); });
}
async function inspectExport(page: Page) {
  return page.locator('#export-preview').evaluate(async element => {
    const image = element as HTMLImageElement;
    await image.decode();
    const canvas = document.createElement('canvas'); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d')!; ctx.drawImage(image, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let outsideDifferences = 0, insideDifferences = 0, insideCount = 0;
    for (let y = 0; y < 600; y++) for (let x = 0; x < 800; x++) {
      const i = (y * 800 + x) * 4;
      const differs = data[i] !== (x % 8 < 4 ? 220 : 40) || data[i + 1] !== (y % 8 < 4 ? 50 : 180) || data[i + 2] !== ((x + y) % 16 < 8 ? 80 : 190);
      if (x < 180 || x > 540 || y < 140 || y > 460) { if (differs) outsideDifferences++; }
      if (x > 240 && x < 480 && y > 200 && y < 400) { insideCount++; if (differs) insideDifferences++; }
    }
    const blob = await fetch(image.src).then(r => r.blob());
    return { width: image.naturalWidth, height: image.naturalHeight, type: blob.type,
      outsideDifferences, changedRatio: insideDifferences / insideCount,
      centerAlpha: data[(300 * 800 + 300) * 4 + 3], outsideAlpha: data[(50 * 800 + 50) * 4 + 3] };
  });
}

async function exportDigest(page: Page) {
  return page.locator('#export-preview').evaluate(async element => {
    const image = element as HTMLImageElement;
    await image.decode();
    const bytes = await fetch(image.src).then(r => r.arrayBuffer());
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return [...hash].map(byte => byte.toString(16).padStart(2, '0')).join('');
  });
}

test('import, blur and export preserve original size and every pixel outside the region', async ({ page }) => {
  const requests: string[] = [];
  const localBase = new URL('/', page.url()).href;
  page.on('request', request => { if (request.method() !== 'GET' || /^https?:/.test(request.url()) && !request.url().startsWith(localBase)) requests.push(request.url()); });
  await importFixture(page);
  await draw(page, 'rect', [200, 160], [520, 440]);
  await expect(page.locator('#region-count')).toHaveText('1');
  await openExport(page);
  const result = await inspectExport(page);
  expect(result).toMatchObject({ width: 800, height: 600, type: 'image/png', outsideDifferences: 0 });
  expect(result.changedRatio).toBeGreaterThan(0.95);
  expect(requests).toEqual([]);
});

test('mosaic also changes only the selected area and keeps partial transparency', async ({ page }) => {
  await importFixture(page, true);
  await draw(page, 'rect', [200, 160], [520, 440]);
  await page.locator('[data-effect="mosaic"]').click();
  await openExport(page);
  const result = await inspectExport(page);
  expect(result.centerAlpha).toBeGreaterThanOrEqual(127);
  expect(result.centerAlpha).toBeLessThanOrEqual(129);
  expect(result.outsideAlpha).toBe(128);
  expect(result.changedRatio).toBeGreaterThan(0.95);
});

test('independent rectangle, ellipse and brush regions support undo, redo and deletion', async ({ page }) => {
  await importFixture(page);
  await draw(page, 'rect', [200, 160], [400, 360]);
  await page.locator('[data-effect="mosaic"]').click();
  await draw(page, 'ellipse', [530, 260], [730, 430]);
  await page.locator('[data-effect="blur"]').click();
  await draw(page, 'brush', [200, 470], [450, 500]);
  await expect(page.locator('#region-count')).toHaveText('3');
  await expect(page.locator('.region-description small').nth(0)).toContainText('矩形 · 马赛克');
  await expect(page.locator('.region-description small').nth(1)).toContainText('椭圆 · 柔化模糊');
  await expect(page.locator('.region-description small').nth(2)).toContainText('涂抹 · 柔化模糊');
  await page.locator('#undo').click();
  await expect(page.locator('#region-count')).toHaveText('2');
  await page.locator('#redo').click();
  await expect(page.locator('#region-count')).toHaveText('3');
  await page.locator('.region-delete').first().click();
  await expect(page.locator('#region-count')).toHaveText('2');
  await page.locator('#undo').click();
  await expect(page.locator('#region-count')).toHaveText('3');
  await openExport(page);
});

test('ellipse corners and brush bounding-box corners remain unmodified', async ({ page }) => {
  await importFixture(page);
  await draw(page, 'ellipse', [200, 160], [520, 440]);
  await draw(page, 'brush', [580, 200], [700, 390]);
  await openExport(page);
  const samples = await page.locator('#export-preview').evaluate(async element => {
    const image = element as HTMLImageElement; await image.decode();
    const c = document.createElement('canvas'); c.width = 800; c.height = 600;
    const ctx = c.getContext('2d')!; ctx.drawImage(image, 0, 0);
    return [[210, 170], [590, 370], [350, 300], [640, 295]].map(([x, y]) => {
      const p = ctx.getImageData(x, y, 1, 1).data;
      return p[0] !== (x % 8 < 4 ? 220 : 40) || p[1] !== (y % 8 < 4 ? 50 : 180) || p[2] !== ((x + y) % 16 < 8 ? 80 : 190);
    });
  });
  expect(samples).toEqual([false, false, true, true]);
});

test('invalid import preserves existing edits and replacement requires confirmation', async ({ page }) => {
  await importFixture(page);
  await draw(page, 'rect', [200, 160], [520, 440]);
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#file-input').setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('not an image') });
  await expect(page.locator('#toast')).toContainText('请导入');
  await expect(page.locator('#region-count')).toHaveText('1');
  page.once('dialog', dialog => dialog.dismiss());
  await page.locator('#file-input').setInputFiles({ name: 'other.png', mimeType: 'image/png', buffer: await fixture(page) });
  await expect(page.locator('#region-count')).toHaveText('1');
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#file-input').setInputFiles({ name: 'another.png', mimeType: 'image/png', buffer: await fixture(page) });
  await expect(page.locator('#region-count')).toHaveText('0');
  await expect(page.locator('#file-name')).toHaveText('another.png');
});

test('JPEG EXIF orientation is applied on import and original EXIF is absent on export', async ({ page }) => {
  const jpeg = await fixture(page, false, true);
  const orientation = Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000600000000000000', 'hex');
  const oriented = Buffer.concat([jpeg.subarray(0, 2), orientation, jpeg.subarray(2)]);
  await page.locator('#file-input').setInputFiles({ name: 'oriented.jpg', mimeType: 'image/jpeg', buffer: oriented });
  await expect(page.locator('#file-size')).toHaveText('600 × 800');
  await openExport(page);
  await page.locator('[data-format="jpeg"]').click();
  await expect(page.locator('#save-image')).toBeEnabled();
  const exported = await page.locator('#export-preview').evaluate(async element => {
    const image = element as HTMLImageElement; await image.decode();
    const blob = await fetch(image.src).then(r => r.blob());
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return { width: image.naturalWidth, height: image.naturalHeight, type: blob.type, hasExif: new TextDecoder('latin1').decode(bytes).includes('Exif') };
  });
  expect(exported).toEqual({ width: 600, height: 800, type: 'image/jpeg', hasExif: false });
});

test('responsive editor and export dialog fit without horizontal overflow', async ({ page }, testInfo) => {
  await expect(page.getByRole('heading', { name: '只留下你想分享的部分。' })).toBeVisible();
  await page.screenshot({ path: `test-results/${testInfo.project.name}-empty.png`, fullPage: true });
  await page.locator('#demo').click();
  await expect(page.locator('#file-size')).toHaveText('1440 × 1000');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
  await expect(page.locator('[data-tool="brush"]')).toBeVisible();
  await page.screenshot({ path: `test-results/${testInfo.project.name}-editor.png`, fullPage: true });
  await openExport(page);
  expect(await page.locator('#export-dialog').evaluate(e => e.scrollWidth > e.clientWidth)).toBe(false);
  await page.getByRole('button', { name: '关闭导出窗口' }).click();
  await page.locator('#help').click();
  await expect(page.getByRole('heading', { name: '三步，安心分享。' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#help-dialog')).toBeHidden();
});

test('HEIC is decoded locally and can be exported at its original dimensions', async ({ page }) => {
  const path = process.env.HEIC_TEST_FILE;
  test.skip(!path || !existsSync(path), 'Set HEIC_TEST_FILE to a valid local HEIC fixture.');
  test.setTimeout(150_000);
  const outgoing: string[] = [];
  const localBase = new URL('/', page.url()).href;
  page.on('request', r => { if (r.method() === 'POST' || /^https?:/.test(r.url()) && !r.url().startsWith(localBase)) outgoing.push(r.url()); });
  await page.locator('#file-input').setInputFiles(path!);
  await expect(page.locator('#busy')).toBeHidden({ timeout: 120_000 });
  await expect(page.locator('#file-size')).toHaveText('1280 × 854');
  await openExport(page);
  expect(await page.locator('#export-preview').evaluate(e => [(e as HTMLImageElement).naturalWidth, (e as HTMLImageElement).naturalHeight])).toEqual([1280, 854]);
  expect(outgoing).toEqual([]);
});

for (const format of ['png', 'jpeg'] as const) {
  test(`${format.toUpperCase()} download contains the generated image and marks edits exported`, async ({ page }) => {
    await page.evaluate(() => Object.defineProperty(window, 'showSaveFilePicker', { configurable: true, value: undefined }));
    await importFixture(page, true);
    await draw(page, 'rect', [200, 160], [520, 440]);
    await openExport(page);
    if (format === 'jpeg') {
      await page.locator('[data-format="jpeg"]').click();
      await expect(page.locator('#save-image')).toBeEnabled();
    }
    const digest = await exportDigest(page);
    const downloading = page.waitForEvent('download');
    await page.locator('#save-image').click();
    const download = await downloading;
    expect(await download.failure()).toBeNull();
    expect(download.suggestedFilename()).toBe(`隐私测试-已处理.${format === 'png' ? 'png' : 'jpg'}`);
    const bytes = readFileSync((await download.path())!);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(digest);
    if (format === 'png') expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    else expect(bytes.subarray(0, 3).toString('hex')).toBe('ffd8ff');
    await page.getByRole('button', { name: '关闭导出窗口' }).click();
    let confirmations = 0;
    page.on('dialog', async dialog => { confirmations++; await dialog.dismiss(); });
    await page.locator('#file-input').setInputFiles({ name: 'next.png', mimeType: 'image/png', buffer: await fixture(page) });
    await expect(page.locator('#file-name')).toHaveText('next.png');
    expect(confirmations).toBe(0);
  });
}

test('desktop save picker cancellation preserves edits and successful writing marks them exported', async ({ page }, testInfo) => {
  test.skip(!!testInfo.project.use.isMobile, 'Desktop file picker is not used on phones.');
  await page.evaluate(() => {
    const state = { cancel: true, calls: 0, written: 0, closed: false };
    Object.assign(window, { pickerState: state });
    Object.defineProperty(window, 'showSaveFilePicker', { configurable: true, value: async () => {
      state.calls++;
      if (state.cancel) throw new DOMException('Cancelled', 'AbortError');
      return { createWritable: async () => ({
        write: async (blob: Blob) => { state.written = blob.size; },
        close: async () => { state.closed = true; },
      }) };
    } });
  });
  const picker = () => page.evaluate(() => (window as unknown as { pickerState: { cancel: boolean; calls: number; written: number; closed: boolean } }).pickerState);
  await importFixture(page);
  await draw(page, 'rect', [200, 160], [520, 440]);
  await openExport(page);
  await page.locator('#save-image').click();
  await expect.poll(async () => (await picker()).calls).toBe(1);
  await page.getByRole('button', { name: '关闭导出窗口' }).click();
  let confirmations = 0;
  page.on('dialog', async dialog => { confirmations++; await dialog.dismiss(); });
  await page.locator('#file-input').setInputFiles({ name: 'discard.png', mimeType: 'image/png', buffer: await fixture(page) });
  expect(confirmations).toBe(1);
  await expect(page.locator('#region-count')).toHaveText('1');
  await page.evaluate(() => { (window as unknown as { pickerState: { cancel: boolean } }).pickerState.cancel = false; });
  await openExport(page);
  const expectedSize = await page.locator('#export-preview').evaluate(image => fetch((image as HTMLImageElement).src).then(r => r.blob()).then(b => b.size));
  await page.locator('#save-image').click();
  await expect.poll(async () => (await picker()).closed).toBe(true);
  expect((await picker()).written).toBe(expectedSize);
  await page.getByRole('button', { name: '关闭导出窗口' }).click();
  await page.locator('#file-input').setInputFiles({ name: 'saved.png', mimeType: 'image/png', buffer: await fixture(page) });
  await expect(page.locator('#file-name')).toHaveText('saved.png');
  expect(confirmations).toBe(1);
});

test('clearing exported regions remains an unsaved change and can be undone', async ({ page }) => {
  await page.evaluate(() => Object.defineProperty(window, 'showSaveFilePicker', { configurable: true, value: undefined }));
  await importFixture(page);
  await draw(page, 'rect', [200, 160], [520, 440]);
  await openExport(page);
  const downloading = page.waitForEvent('download');
  await page.locator('#save-image').click();
  expect(await (await downloading).failure()).toBeNull();
  await page.getByRole('button', { name: '关闭导出窗口' }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#clear-regions').click();
  await expect(page.locator('#region-count')).toHaveText('0');
  await page.locator('#undo').click();
  await expect(page.locator('#region-count')).toHaveText('1');
  await page.locator('#redo').click();
  await expect(page.locator('#region-count')).toHaveText('0');
  let confirmations = 0;
  page.on('dialog', async dialog => { confirmations++; await dialog.dismiss(); });
  await page.locator('#file-input').setInputFiles({ name: 'replacement.png', mimeType: 'image/png', buffer: await fixture(page) });
  expect(confirmations).toBe(1);
  await expect(page.locator('#file-name')).toHaveText('隐私测试.png');
  await openExport(page);
  const result = await inspectExport(page);
  expect(result.outsideDifferences).toBe(0);
  expect(result.changedRatio).toBe(0);
});

test('zooming and panning do not change the exported pixels', async ({ page }) => {
  await importFixture(page);
  await draw(page, 'rect', [200, 160], [520, 440]);
  await openExport(page);
  const originalDigest = await exportDigest(page);
  await page.getByRole('button', { name: '关闭导出窗口' }).click();
  const beforeZoom = await page.locator('#zoom-label').textContent();
  await page.locator('#zoom-in').click();
  await expect(page.locator('#zoom-label')).not.toHaveText(beforeZoom!);
  await page.locator('[data-tool="hand"]').click();
  await page.locator('#editor-canvas').scrollIntoViewIfNeeded();
  const box = (await page.locator('#editor-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 25, box.y + box.height / 2 + 20, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('#region-count')).toHaveText('1');
  await openExport(page);
  expect(await exportDigest(page)).toBe(originalDigest);
});

test('keyboard movement is undoable and Escape cancels an unfinished region', async ({ page }) => {
  await importFixture(page);
  await draw(page, 'rect', [200, 160], [520, 440]);
  await openExport(page);
  const originalDigest = await exportDigest(page);
  await page.getByRole('button', { name: '关闭导出窗口' }).click();
  await page.locator('.region-select').click();
  await page.locator('#editor-canvas').focus();
  await page.keyboard.press('Shift+ArrowRight');
  await openExport(page);
  expect(await exportDigest(page)).not.toBe(originalDigest);
  await page.getByRole('button', { name: '关闭导出窗口' }).click();
  await page.locator('#editor-canvas').focus();
  await page.keyboard.press('Control+z');
  await openExport(page);
  expect(await exportDigest(page)).toBe(originalDigest);
  await page.getByRole('button', { name: '关闭导出窗口' }).click();
  await page.locator('[data-tool="rect"]').click();
  const b = await imageBox(page);
  await page.mouse.move(b.x + 600 * b.scale, b.y + 100 * b.scale);
  await page.mouse.down();
  await page.mouse.move(b.x + 720 * b.scale, b.y + 220 * b.scale, { steps: 5 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.locator('#region-count')).toHaveText('1');
  await openExport(page);
  expect(await exportDigest(page)).toBe(originalDigest);
});

test('small portrait and landscape dialogs keep controls reachable with reduced motion', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 375, height: 667 });
  await expect(page.getByRole('heading', { name: '只留下你想分享的部分。' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator('#demo').click();
  for (const size of [{ width: 375, height: 667 }, { width: 812, height: 375 }]) {
    await page.setViewportSize(size);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator('#export').focus();
    await openExport(page);
    expect(await page.locator('#export-dialog').evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
    await page.locator('#save-image').scrollIntoViewIfNeeded();
    await expect(page.locator('#save-image')).toBeInViewport();
    await page.locator('#save-image').focus();
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      expect(await page.locator('#export-dialog').evaluate(e =>
        document.activeElement === document.body || e.contains(document.activeElement),
      ), 'Tab may visit browser chrome, but must not focus the editor behind the modal').toBe(true);
    }
    await page.screenshot({ path: `test-results/${testInfo.project.name}-${size.width}-export.jpg`, scale: 'css', type: 'jpeg', quality: 65 });
    await page.keyboard.press('Escape');
    await expect(page.locator('#export-dialog')).toBeHidden();
    await expect(page.locator('#export')).toBeFocused();
  }
});

test('phone touch drawing and pinch zoom preserve the committed region', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-mobile', 'CDP provides real multitouch input in Chromium.');
  await importFixture(page);
  const b = await imageBox(page);
  const session = await page.context().newCDPSession(page);
  const point = (x: number, y: number, id: number) => ({ x, y, id, radiusX: 1, radiusY: 1, force: 1 });
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(b.x + 200 * b.scale, b.y + 160 * b.scale, 1)] });
  for (let i = 1; i <= 10; i++) {
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(b.x + (200 + 32 * i) * b.scale, b.y + (160 + 28 * i) * b.scale, 1)] });
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('#region-count')).toHaveText('1');
  const beforeZoom = await page.locator('#zoom-label').textContent();
  const x = b.x + 400 * b.scale, y = b.y + 300 * b.scale;
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(x - 30, y, 1), point(x + 30, y, 2)] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(x - 50, y, 1), point(x + 50, y, 2)] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('#zoom-label')).not.toHaveText(beforeZoom!);
  await expect(page.locator('#region-count')).toHaveText('1');
  await openExport(page);
  const result = await inspectExport(page);
  expect(result.outsideDifferences).toBe(0);
  expect(result.changedRatio).toBeGreaterThan(0.95);
  await session.detach();
});
