export interface NativeSaveResult {
  id: string;
  ok: boolean;
  cancelled?: boolean;
  message: string;
  location?: string;
  canOpenImage?: boolean;
  canOpenFolder?: boolean;
}
interface NativeBridge {
  getCapabilities(): string;
  beginSave(id: string, name: string, mime: string, destination: string): string;
  appendSave(id: string, chunk: string): string;
  finishSave(id: string): void;
  cancelSave(id: string): void;
  openSavedImage?(id: string): string;
  openSavedFolder?(id: string): string;
}
declare global {
  interface Window {
    FoggyNative?: NativeBridge;
    foggyHandleBack?: () => boolean;
  }
}

export function nativeCapabilities(): { gallery: boolean; documents: boolean } | null {
  try {
    if (!window.FoggyNative) return null;
    const value = JSON.parse(window.FoggyNative.getCapabilities());
    return { gallery: value.gallery === true, documents: value.documents === true };
  } catch { return null; }
}

export function openNativeSavedImage(id: string, folder = false): string {
  const bridge = window.FoggyNative;
  const open = folder ? bridge?.openSavedFolder : bridge?.openSavedImage;
  if (!open) return '当前安装包不支持直接查看，请安装最新版“雾图（相册版）”。';
  try { return open.call(bridge, id) || ''; }
  catch { return '无法打开系统查看窗口。图片仍保存在下方显示的位置。'; }
}

/** Small chunks avoid holding another full-size base64 copy of a large image. */
export async function saveNativeImage(blob: Blob, name: string, destination: 'gallery' | 'documents', signal: AbortSignal): Promise<NativeSaveResult> {
  const bridge = window.FoggyNative;
  if (!bridge) throw new Error('当前版本不支持本机保存，请安装新版应用。');
  const id = `save_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  let receive: (result: NativeSaveResult) => void = () => {};
  let rejectResult: (reason: unknown) => void = () => {};
  const result = new Promise<NativeSaveResult>((resolve, reject) => { receive = resolve; rejectResult = reject; });
  // Attach a rejection handler before asynchronous chunk transfer starts.
  void result.catch(() => {});
  const onResult = (event: Event) => {
    const detail = (event as CustomEvent<NativeSaveResult>).detail;
    if (detail?.id === id) receive(detail);
  };
  const onAbort = () => {
    bridge.cancelSave(id);
    rejectResult(new DOMException('已取消保存', 'AbortError'));
  };
  window.addEventListener('foggy-save-result', onResult);
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    signal.throwIfAborted();
    const beginError = bridge.beginSave(id, name, blob.type, destination);
    if (beginError) throw new Error(beginError);
    const chunkBytes = 192 * 1024;
    for (let offset = 0; offset < blob.size; offset += chunkBytes) {
      signal.throwIfAborted();
      const bytes = new Uint8Array(await blob.slice(offset, offset + chunkBytes).arrayBuffer());
      signal.throwIfAborted();
      const parts: string[] = [];
      for (let i = 0; i < bytes.length; i += 8192) parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
      const error = bridge.appendSave(id, btoa(parts.join('')));
      if (error) throw new Error(error);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    signal.throwIfAborted();
    bridge.finishSave(id);
    return await result;
  } catch (error) {
    bridge.cancelSave(id);
    throw error;
  } finally {
    window.removeEventListener('foggy-save-result', onResult);
    signal.removeEventListener('abort', onAbort);
  }
}
