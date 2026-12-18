export const TARGET_RELAY_SAMPLE_RATE = 16000;

export const VIDEO_QUALITY_PRESETS = {
  hd: { width: 1920, height: 1080, frameRate: 30, maxBitrate: 2_500_000 },
  sd: { width: 1280, height: 720, frameRate: 24, maxBitrate: 1_000_000 },
  screen: { width: 1920, height: 1080, frameRate: 30, maxBitrate: 3_500_000 },
} as const;

export function buildCameraConstraints(
  facingMode: "user" | "environment",
  hd: boolean,
  exactFacing = false
): MediaTrackConstraints {
  const preset = hd ? VIDEO_QUALITY_PRESETS.hd : VIDEO_QUALITY_PRESETS.sd;
  return {
    width: { ideal: preset.width, min: 640 },
    height: { ideal: preset.height, min: 480 },
    frameRate: { ideal: preset.frameRate, max: 30 },
    facingMode: exactFacing ? { exact: facingMode } : facingMode,
  };
}

export function classifyVideoQualityLabel(width: number, height: number): string | null {
  const shortSide = Math.min(width, height);
  if (!Number.isFinite(shortSide) || shortSide <= 0) return null;
  if (shortSide >= 1000) return "1080p";
  if (shortSide >= 680) return "720p";
  if (shortSide >= 440) return "480p";
  return "SD";
}

export function classifySignalBars(
  rttMs: number | null,
  packetLossPct: number | null
): 1 | 2 | 3 {
  if (rttMs === null && packetLossPct === null) return 3;
  const rtt = rttMs ?? 0;
  const loss = packetLossPct ?? 0;
  if (rtt >= 380 || loss >= 8) return 1;
  if (rtt >= 180 || loss >= 3) return 2;
  return 3;
}

/** Normalizes ArrayBuffer / TypedArray / Node Buffer JSON into an ArrayBuffer-backed Uint8Array. */
export function normalizeBinaryPayload(data: unknown): Uint8Array<ArrayBuffer> | null {
  if (!data) return null;
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  if (ArrayBuffer.isView(data)) {
    const copy = new Uint8Array(data.byteLength);
    copy.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    return copy;
  }
  if (typeof data === "object" && data !== null && Array.isArray((data as { data?: unknown }).data)) {
    const arr = (data as { data: number[] }).data;
    const out = new Uint8Array(arr.length);
    for (let i = 0; i < arr.length; i++) out[i] = arr[i] & 0xff;
    return out;
  }
  if (Array.isArray(data)) {
    const out = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) out[i] = Number(data[i]) & 0xff;
    return out;
  }
  return null;
}

/** Downsamples mono Float32 PCM audio to compact 16kHz Int16 PCM + computes RMS volume. */
export function downsampleFloat32ToInt16(
  input: Float32Array,
  inputRate: number,
  targetRate = TARGET_RELAY_SAMPLE_RATE
): { buffer: ArrayBuffer; rms: number } {
  let sumSq = 0;
  for (let i = 0; i < input.length; i++) {
    sumSq += input[i] * input[i];
  }
  const rms = input.length > 0 ? Math.sqrt(sumSq / input.length) : 0;

  if (inputRate <= targetRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const clamped = Math.max(-1, Math.min(1, input[i]));
      out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    }
    return { buffer: out.buffer, rms };
  }

  const ratio = inputRate / targetRate;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outLength);

  for (let i = 0; i < outLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let accum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      accum += input[j];
      count++;
    }
    const sample = count > 0 ? accum / count : input[start] || 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }

  return { buffer: out.buffer, rms };
}

/** Converts compact Int16 PCM bytes back to Float32 PCM for Web Audio playback. */
export function int16BytesToFloat32(bytes: Uint8Array): Float32Array<ArrayBuffer> {
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const floatOut = new Float32Array(sampleCount);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  for (let i = 0; i < sampleCount; i++) {
    const intSample = view.getInt16(i * 2, true);
    floatOut[i] = intSample < 0 ? intSample / 0x8000 : intSample / 0x7fff;
  }
  return floatOut;
}

/** Captures a lightweight JPEG frame from an active <video> element for relay streaming. */
export async function captureVideoFrameJpeg(
  videoEl: HTMLVideoElement,
  canvasEl: HTMLCanvasElement,
  maxWidth = 320,
  quality = 0.55
): Promise<ArrayBuffer | null> {
  if (videoEl.readyState < 2 || videoEl.videoWidth <= 0 || videoEl.videoHeight <= 0) {
    return null;
  }
  const scale = Math.min(1, maxWidth / videoEl.videoWidth);
  const width = Math.max(1, Math.round(videoEl.videoWidth * scale));
  const height = Math.max(1, Math.round(videoEl.videoHeight * scale));

  if (canvasEl.width !== width) canvasEl.width = width;
  if (canvasEl.height !== height) canvasEl.height = height;

  const ctx = canvasEl.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(videoEl, 0, 0, width, height);

  return new Promise((resolve) => {
    canvasEl.toBlob(
      async (blob) => {
        if (!blob) {
          resolve(null);
          return;
        }
        try {
          resolve(await blob.arrayBuffer());
        } catch {
          resolve(null);
        }
      },
      "image/jpeg",
      quality
    );
  });
}
