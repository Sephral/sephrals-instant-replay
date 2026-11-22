import assert from "node:assert/strict";
import test from "node:test";
import {encodeSize, injectDuration, readDuration} from "../scripts/webm.mjs";

const EBML = [0x1A, 0x45, 0xDF, 0xA3, 0x80];
const UNKNOWN8 = [0x01, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF];
const CLUSTER = [0x1F, 0x43, 0xB6, 0x75, 0x82, 0xE7, 0x81];

/** A tiny WebM: header, segment, Info with a TimecodeScale of 1 ms, cluster. */
function sample({segment = UNKNOWN8, scale = [0x2A, 0xD7, 0xB1, 0x83, 0x0F, 0x42, 0x40], extra = []} = {}) {
  const info = [...scale, ...extra];
  const infoBlock = [0x15, 0x49, 0xA9, 0x66, 0x80 | info.length, ...info];
  const body = [...infoBlock, ...CLUSTER];
  const segmentSize = segment === UNKNOWN8 ? UNKNOWN8 : [...encodeSize(body.length)];
  return new Uint8Array([...EBML, 0x18, 0x53, 0x80, 0x67, ...segmentSize, ...body]);
}

test("encodeSize writes the shortest EBML size", () => {
  assert.deepEqual([...encodeSize(0)], [0x80]);
  assert.deepEqual([...encodeSize(10)], [0x8A]);
  assert.deepEqual([...encodeSize(126)], [0xFE]);
  assert.deepEqual([...encodeSize(127)], [0x40, 0x7F]);
  assert.deepEqual([...encodeSize(16382)], [0x7F, 0xFE]);
  assert.deepEqual([...encodeSize(16383)], [0x20, 0x3F, 0xFF]);
});

test("a recording with an unknown segment size gets its duration", () => {
  const out = injectDuration(sample(), 8400);
  assert.equal(out.length, sample().length + 11);
  assert.equal(readDuration(out), 8400);
  // Info grew by 11 bytes: 7 -> 18
  const at = out.indexOf(0x15);
  assert.equal(out[at + 4], 0x80 | 18);
  // The cluster is intact at the end
  assert.deepEqual([...out.slice(-CLUSTER.length)], CLUSTER);
});

test("a known segment size grows by the same amount", () => {
  const source = sample({segment: [0x80]});
  const out = injectDuration(source, 5000);
  assert.equal(readDuration(out), 5000);
  const sizeAt = 5 + 4;
  assert.equal(out[sizeAt], 0x80 | (source[sizeAt] & 0x7F) + 11);
});

test("a timecode scale other than a millisecond changes the stored value", () => {
  // 1 000 000 ns is a millisecond. 1 000 ns units make 8400 ms = 8 400 000 units
  const out = injectDuration(sample({scale: [0x2A, 0xD7, 0xB1, 0x82, 0x03, 0xE8]}), 8400);
  assert.equal(readDuration(out), 8_400_000);
});

test("a file that already has a duration or is not WebM comes back unchanged", () => {
  const withDuration = injectDuration(sample(), 1000);
  assert.equal(injectDuration(withDuration, 9999), withDuration);
  const junk = new Uint8Array([1, 2, 3, 4, 5, 6]);
  assert.equal(injectDuration(junk, 1000), junk);
  assert.equal(injectDuration(new Uint8Array(), 1000).length, 0);
  // A cluster before any Info block: nothing to patch
  const noInfo = new Uint8Array([...EBML, 0x18, 0x53, 0x80, 0x67, ...UNKNOWN8, ...CLUSTER]);
  assert.equal(injectDuration(noInfo, 1000), noInfo);
});
