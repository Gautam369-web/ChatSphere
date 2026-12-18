import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCameraConstraints,
  classifySignalBars,
  classifyVideoQualityLabel,
  downsampleFloat32ToInt16,
  int16BytesToFloat32,
  normalizeBinaryPayload,
  TARGET_RELAY_SAMPLE_RATE,
  VIDEO_QUALITY_PRESETS,
} from "../src/lib/callRelay.ts";

test("CallRelay - normalizeBinaryPayload handles ArrayBuffer, TypedArray, and Buffer JSON", () => {
  const ab = new Uint8Array([10, 20, 30, 40]).buffer;
  const fromAb = normalizeBinaryPayload(ab);
  assert.ok(fromAb instanceof Uint8Array);
  assert.deepEqual(Array.from(fromAb), [10, 20, 30, 40]);

  const sliced = new Uint8Array([0, 1, 2, 3, 4]).subarray(1, 4);
  const fromView = normalizeBinaryPayload(sliced);
  assert.ok(fromView instanceof Uint8Array);
  assert.deepEqual(Array.from(fromView), [1, 2, 3]);

  const fromNodeBuf = normalizeBinaryPayload({ type: "Buffer", data: [255, 128, 1] });
  assert.ok(fromNodeBuf instanceof Uint8Array);
  assert.deepEqual(Array.from(fromNodeBuf), [255, 128, 1]);

  assert.equal(normalizeBinaryPayload(null), null);
});

test("CallRelay - downsampleFloat32ToInt16 and int16BytesToFloat32 preserve audio roundtrip", () => {
  // 48kHz -> 16kHz (3:1 ratio) with audible 0.5 amplitude wave
  const input = new Float32Array(480);
  for (let i = 0; i < input.length; i++) {
    input[i] = 0.5 * Math.sin(i * 0.1);
  }

  const { buffer, rms } = downsampleFloat32ToInt16(input, 48000, TARGET_RELAY_SAMPLE_RATE);
  assert.ok(rms > 0.2);
  assert.equal(buffer.byteLength, 160 * 2);

  const decoded = int16BytesToFloat32(new Uint8Array(buffer));
  assert.equal(decoded.length, 160);
  for (let i = 0; i < decoded.length; i++) {
    assert.ok(Math.abs(decoded[i]) <= 0.55);
  }
});

test("CallRelay - HD/SD camera constraints, resolution labels, and signal bars", () => {
  const hd = buildCameraConstraints("user", true);
  assert.deepEqual(hd.width, { ideal: VIDEO_QUALITY_PRESETS.hd.width, min: 640 });
  assert.deepEqual(hd.height, { ideal: VIDEO_QUALITY_PRESETS.hd.height, min: 480 });
  assert.deepEqual(hd.frameRate, { ideal: 30, max: 30 });
  assert.equal(hd.facingMode, "user");

  const sdBack = buildCameraConstraints("environment", false, true);
  assert.deepEqual(sdBack.width, { ideal: VIDEO_QUALITY_PRESETS.sd.width, min: 640 });
  assert.deepEqual(sdBack.facingMode, { exact: "environment" });

  // Portrait mobile 720x1280 classifies by short side as 720p, not 1080p
  assert.equal(classifyVideoQualityLabel(720, 1280), "720p");
  assert.equal(classifyVideoQualityLabel(1920, 1080), "1080p");
  assert.equal(classifyVideoQualityLabel(640, 480), "480p");
  assert.equal(classifyVideoQualityLabel(320, 240), "SD");
  assert.equal(classifyVideoQualityLabel(0, 0), null);

  assert.equal(classifySignalBars(80, 0.5), 3);
  assert.equal(classifySignalBars(240, 1), 2);
  assert.equal(classifySignalBars(420, 1), 1);
  assert.equal(classifySignalBars(90, 9.5), 1);
  assert.equal(classifySignalBars(null, null), 3);
});
