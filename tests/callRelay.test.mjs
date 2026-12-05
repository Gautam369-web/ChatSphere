import test from "node:test";
import assert from "node:assert/strict";
import {
  downsampleFloat32ToInt16,
  int16BytesToFloat32,
  normalizeBinaryPayload,
  TARGET_RELAY_SAMPLE_RATE,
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
