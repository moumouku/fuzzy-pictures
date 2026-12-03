import { test, expect, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); });
async function loadFixture(page: Page) {
  const bytes = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 800; c.height = 600;
    const ctx = c.getContext('2d')!;
    const pixels = ctx.createImageData(800, 600);
    let seed = 123456789;
    for (let i = 0; i < pixels.data.length; i += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      pixels.data[i] = seed & 255; pixels.data[i + 1] = (seed >>> 8) & 255;
      pixels.data[i + 2] = (seed >>> 16) & 255; pixels.data[i + 3] = 255;
    }
    ctx.putImageData(pixels, 0, 0);
    const blob = await new Promise<Blob>(resolve => c.toBlob(b => resolve(b!)));
    return [...new Uint8Array(await blob.arrayBuffer())];
  });
  await page.locator('#file-input').setInputFiles({ name: '测试.png', mimeType: 'image/png', buffer: Buffer.from(bytes) });
  await expect(page.locator('#file-size')).toHaveText('800 × 600');
}
async function openExport(page: Page) {
  await page.locator('#export').click();
  await expect(page.locator('#save-image')).toBeEnabled();
  await expect(page.locator('#export-progress')).toBeHidden();
}
async function installMock(page: Page, gallery = true) {
  await page.evaluate(({ gallery }) => {
    const state = { mode: 'success', id: '', name: '', mime: '', destination: '', chunks: [] as string[], cancelled: [] as string[], opened: [] as string[] };
    Object.assign(window, { nativeSaveState: state });
    window.FoggyNative = {
      getCapabilities: () => JSON.stringify({ gallery, documents: true }),
      beginSave: (id, name, mime, destination) => { Object.assign(state, { id, name, mime, destination, chunks: [] }); return ''; },
      appendSave: (_id, chunk) => { state.chunks.push(chunk); return ''; },
      finishSave: id => {
        if (state.mode === 'pending') return;
        const ok = state.mode === 'success';
        window.dispatchEvent(new CustomEvent('foggy-save-result', { detail: {
          id, ok, cancelled: state.mode === 'cancelled',
          message: ok ? '已保存到系统相册的“雾图”相册。' : '存储空间不足，请重试。',
          location: ok ? 'DCIM/雾图/' + state.name : undefined,
          canOpenImage: ok, canOpenFolder: ok && gallery,
        } }));
      },
      cancelSave: id => { state.cancelled.push(id); },
      openSavedImage: id => { if (id !== state.id) return '图片编号无效'; state.opened.push('image:' + id); return ''; },
      openSavedFolder: id => { if (id !== state.id) return '图片编号无效'; state.opened.push('folder:' + id); return ''; },
    };
  }, { gallery });
}
type State = { mode: string; id: string; destination: string; chunks: string[]; cancelled: string[]; opened: string[] };

// The bridge is simulated here; device MediaStore writing requires Android acceptance.
test('native gallery save sends the exact image and shows its location above the modal backdrop', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await installMock(page);
  await loadFixture(page);
  await openExport(page);
  await expect(page.locator('#save-label')).toHaveText('保存到相册');
  const expected = await page.locator('#export-preview').evaluate(async e => {
    const blob = await fetch((e as HTMLImageElement).src).then(r => r.blob());
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))];
  });
  const url = page.url();
  await page.locator('#save-image').click();
  await expect(page.locator('#save-result')).toContainText('DCIM/雾图/');
  const actual = await page.evaluate(async () => {
    const state = (window as unknown as { nativeSaveState: State }).nativeSaveState;
    const bytes = state.chunks.map(c => Uint8Array.from(atob(c), char => char.charCodeAt(0)));
    return { digest: [...new Uint8Array(await crypto.subtle.digest('SHA-256', await new Blob(bytes).arrayBuffer()))],
      destination: state.destination, chunkCount: state.chunks.length };
  });
  expect(actual.digest).toEqual(expected);
  expect(actual.destination).toBe('gallery');
  expect(actual.chunkCount).toBeGreaterThan(1);
  await page.locator('#save-result').scrollIntoViewIfNeeded();
  expect(await page.locator('#save-result').evaluate(e => {
    const r = e.getBoundingClientRect();
    return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  }), 'Save message must not be covered by the backdrop or footer').toBe(true);
  await expect(page.locator('#view-saved-image')).toBeVisible();
  await expect(page.locator('#view-saved-folder')).toBeVisible();
  await page.locator('#view-saved-image').click();
  await page.locator('#view-saved-folder').click();
  const opened = await page.evaluate(() => (window as unknown as { nativeSaveState: State }).nativeSaveState);
  expect(opened.opened).toEqual(['image:' + opened.id, 'folder:' + opened.id]);
  expect(page.url()).toBe(url);
  expect(page.context().pages()).toHaveLength(1);
  await expect(page.locator('#open-image')).toHaveCount(0);
  await page.getByRole('button', { name: '返回编辑', exact: true }).click();
  await expect(page.locator('#export-dialog')).toBeHidden();
});

test('native failure and cancellation preserve unsaved changes and permit retry', async ({ page }) => {
  await installMock(page);
  await loadFixture(page);
  await page.locator('#editor-canvas').scrollIntoViewIfNeeded();
  const box = (await page.locator('#editor-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('#region-count')).toHaveText('1');
  await openExport(page);
  await page.evaluate(() => { (window as unknown as { nativeSaveState: State }).nativeSaveState.mode = 'failure'; });
  await page.locator('#save-image').click();
  await expect(page.locator('#save-result')).toContainText('存储空间不足');
  await expect(page.locator('#save-result')).toHaveClass(/error/);
  await expect(page.locator('#save-image')).toBeEnabled();
  await page.evaluate(() => { (window as unknown as { nativeSaveState: State }).nativeSaveState.mode = 'cancelled'; });
  await page.locator('#save-file').click();
  await expect(page.locator('#save-result')).toContainText('已取消保存');
  await page.getByRole('button', { name: '返回编辑', exact: true }).click();
  let confirmations = 0;
  page.on('dialog', async dialog => { confirmations++; await dialog.dismiss(); });
  await loadFixture(page);
  expect(confirmations).toBe(1);
  await expect(page.locator('#region-count')).toHaveText('1');
});

test('Android back cancels a pending save and a second image remains zoomable', async ({ page }) => {
  await installMock(page);
  await loadFixture(page);
  await openExport(page);
  await page.evaluate(() => { (window as unknown as { nativeSaveState: State }).nativeSaveState.mode = 'pending'; });
  await page.locator('#save-image').click();
  await expect(page.locator('#save-image')).toBeDisabled();
  expect(await page.evaluate(() => window.foggyHandleBack!())).toBe(true);
  await expect(page.locator('#export-dialog')).toBeHidden();
  await expect.poll(() => page.evaluate(() => (window as unknown as { nativeSaveState: State }).nativeSaveState.cancelled.length)).toBeGreaterThan(0);
  await page.locator('#demo').evaluate((button: HTMLButtonElement) => button.click());
  await expect(page.locator('#file-size')).toHaveText('1440 × 1000');
  // Canvas fitting and its zoom label update on the next animation frame.
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const scale = await page.locator('#zoom-label').textContent();
  await page.locator('#zoom-in').click();
  await expect(page.locator('#zoom-label')).not.toHaveText(scale!);
  await page.locator('#fit').click();
  await expect(page.locator('#zoom-label')).toHaveText(scale!);
  await openExport(page);
  await expect(page.locator('#export-preview')).toHaveJSProperty('naturalWidth', 1440);
  await expect(page.locator('#save-result')).toBeHidden();
  await page.getByRole('button', { name: '返回编辑', exact: true }).click();
  await expect(page.locator('#editor-canvas')).toBeVisible();
});

test('saved-image shortcuts survive an opener error and reset when a different export is generated', async ({ page }) => {
  await installMock(page);
  await loadFixture(page);
  await openExport(page);
  await page.locator('#save-image').click();
  await expect(page.locator('#view-saved-image')).toBeVisible();
  const id = await page.evaluate(() => (window as unknown as { nativeSaveState: State }).nativeSaveState.id);
  await page.evaluate(id => window.dispatchEvent(new CustomEvent('foggy-open-result', {
    detail: { id, message: '系统无法打开保存文件夹，请使用查看刚保存的图片。' },
  })), id);
  await expect(page.locator('#save-result')).toContainText('系统无法打开');
  await expect(page.locator('#view-saved-image')).toBeEnabled();
  await page.locator('[data-format="jpeg"]').click();
  await expect(page.locator('#save-image')).toBeEnabled();
  await expect(page.locator('#saved-actions')).toBeHidden();
  await page.evaluate(id => window.dispatchEvent(new CustomEvent('foggy-open-result', {
    detail: { id, message: '过期图片的错误' },
  })), id);
  await expect(page.locator('#save-result')).toBeHidden();
  await page.locator('#save-image').click();
  await expect(page.locator('#view-saved-image')).toBeVisible();
  const nextId = await page.evaluate(() => (window as unknown as { nativeSaveState: State }).nativeSaveState.id);
  expect(nextId).not.toBe(id);
  await page.locator('#view-saved-image').click();
  expect(await page.evaluate(() => (window as unknown as { nativeSaveState: State }).nativeSaveState.opened)).toEqual(['image:' + nextId]);
});

test('old Android wrappers without a gallery bridge cannot claim a successful album save', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('chromium'), 'Android APK wrappers use Chromium WebView.');
  const source = new URL(page.url());
  await page.addInitScript(() => Object.defineProperty(navigator, 'userAgent', {
    value: 'Mozilla/5.0 (Linux; Android 14; Phone Build/Test; wv) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36',
  }));
  await page.route('https://appassets.androidplatform.net/**', async route => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: new URL(url.pathname + url.search, source).href });
    await route.fulfill({ response });
  });
  await page.goto('https://appassets.androidplatform.net/');
  await page.locator('#demo').click();
  await page.locator('#export').click();
  await expect(page.locator('#export-progress')).toBeHidden();
  await expect(page.locator('#save-label')).toHaveText('保存到相册');
  await expect(page.locator('#save-image')).toBeDisabled();
  await expect(page.locator('#mobile-save-tip')).toContainText('不能保存到相册');
  await expect(page.locator('#save-result')).toBeHidden();
  await expect(page.locator('#saved-actions')).toBeHidden();
});

test('older Android offers a document destination and browser downloads show their location inside the dialog', async ({ page }) => {
  await installMock(page, false);
  await loadFixture(page);
  await openExport(page);
  await expect(page.locator('#save-label')).toHaveText('选择保存位置');
  await expect(page.locator('#save-file')).toBeHidden();
  await page.locator('#save-image').click();
  expect(await page.evaluate(() => (window as unknown as { nativeSaveState: State }).nativeSaveState.destination)).toBe('documents');
  await page.getByRole('button', { name: '返回编辑', exact: true }).click();
  await page.evaluate(() => {
    delete window.FoggyNative;
    Object.defineProperty(window, 'showSaveFilePicker', { configurable: true, value: undefined });
  });
  await openExport(page);
  const downloading = page.waitForEvent('download');
  await page.locator('#save-image').click();
  expect(await (await downloading).failure()).toBeNull();
  await expect(page.locator('#save-result')).toContainText('下载');
  expect(await page.locator('#save-result').evaluate(e => !!e.closest('dialog[open]'))).toBe(true);
});
