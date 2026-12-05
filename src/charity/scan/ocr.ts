import { createWorker, type Worker } from 'tesseract.js';

let workerPromise: Promise<Worker> | null = null;

async function worker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = createWorker('eng');
  }
  return workerPromise;
}

/** OCR a photo. Tesseract.js is Apache-2.0. The English model is Apache-2.0. */
export async function terminateOcr(): Promise<void> {
  if (!workerPromise) return;
  const engine = await workerPromise;
  await engine.terminate();
  workerPromise = null;
}

export async function readImageText(image: Blob | string): Promise<string> {
  const engine = await worker();
  const { data } = await engine.recognize(image);
  return data.text ?? '';
}
