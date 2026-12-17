/** Karaoke's vocal masks, off the page's thread: one model window in, its 8-bit mask out. */
import * as ort from 'onnxruntime-web/wasm';
import { stemVocalMask, vocalMask } from '@/playback/automix/analysis/models';

/**
 * SCNet wants more than one thread to keep up with a song. Threads need SharedArrayBuffer,
 * which the desktop app turns on (web/desktop/src/main.ts); a plain browser tab without
 * cross-origin isolation has none, and runs on one thread like Automix's analysis.
 */
ort.env.wasm.numThreads =
  typeof SharedArrayBuffer === 'undefined' ? 1 : Math.min(4, Math.max(1, Math.ceil(navigator.hardwareConcurrency / 2)));

/** `stems` is SCNet, the phone's model; `vocals` is open-unmix, for a computer too slow for it. */
export type MaskModel = 'stems' | 'vocals';

export interface MaskRequest {
  id: string;
  index: number;
  model: MaskModel;
  left: Float32Array;
  right: Float32Array;
}

export type MaskResponse =
  | { id: string; index: number; model: MaskModel; ms: number; values: Uint8Array; frames: number }
  | { id: string; index: number; model: MaskModel; error: string };

// ONNX Runtime's threads are workers started from this same script, named em-pthread: they
// keep the runtime's own message handler.
if (!self.name.startsWith('em-pthread')) self.onmessage = async (e: MessageEvent<MaskRequest>) => {
  const { id, index, model, left, right } = e.data;
  try {
    const started = performance.now();
    const mask = await (model === 'stems' ? stemVocalMask(left, right) : vocalMask(left, right));
    if (!mask) {
      postMessage({ id, index, model, error: `the ${model} model could not run` } satisfies MaskResponse);
      return;
    }
    postMessage(
      { id, index, model, ms: performance.now() - started, values: mask.values, frames: mask.frames } satisfies MaskResponse,
      { transfer: [mask.values.buffer as ArrayBuffer] },
    );
  } catch (error) {
    postMessage({ id, index, model, error: String(error) } satisfies MaskResponse);
  }
};
