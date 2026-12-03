/// <reference lib="webworker" />
import { heicTo } from 'heic-to/next';

self.onmessage = async (event: MessageEvent<File>) => {
  try {
    // Transfer decoded pixels without requiring OffscreenCanvas or re-encoding as PNG.
    const bitmap = await heicTo({ blob: event.data, type: 'bitmap' });
    self.postMessage({ bitmap }, [bitmap]);
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'HEIC 转换失败' });
  }
};
