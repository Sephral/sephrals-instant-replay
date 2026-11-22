import assert from "node:assert/strict";
import test from "node:test";
import {sampleClips, sampleFrame, sampleStates} from "../scripts/sample-data.mjs";

test("sample clips cover every kind and a private clip", () => {
  const clips = sampleClips();
  assert.deepEqual([...new Set(clips.map(c => c.kind))].sort(), ["crit", "fumble", "manual"]);
  assert.ok(clips.some(c => c.private));
  assert.equal(new Set(clips.map(c => c.id)).size, clips.length);
});

test("sample states name a notice each", () => {
  const states = sampleStates();
  assert.equal(states.length, 4);
  assert.ok(states.every(s => /^SIR\.Notify\./.test(s.notice)));
});

test("sample frames move and flash at the end", () => {
  const first = sampleFrame(0);
  const last = sampleFrame(15);
  assert.ok(last.tokens[0].x > first.tokens[0].x);
  assert.equal(first.flash, 0);
  assert.ok(last.flash > 0);
});
