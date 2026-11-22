import assert from "node:assert/strict";
import test from "node:test";
import {
  CHUNK_SIZE, ChunkAssembler, FpsGuard, aspectChanged, bitrateFor, clampSeconds, clipFileName, clipRecipients,
  containRect, createSlots, extensionFor, fitSize, pickOldest, planRotation, qualityFor, slug, splitChunks, wholeSeconds
} from "../scripts/replay-logic.mjs";

test("fitSize keeps the aspect with even sides and clamps extremes", () => {
  assert.deepEqual(fitSize(1920, 1080, 640), {width: 640, height: 360});
  assert.deepEqual(fitSize(1500, 950, 640), {width: 640, height: 406});
  // ultra wide and tall windows are held between 0.3 and 2
  assert.equal(fitSize(5000, 500, 640).height, 192);
  assert.equal(fitSize(500, 5000, 640).height, 1280);
  assert.deepEqual(fitSize(0, 0, 641), {width: 642, height: 360});
  for ( const [w, h] of [[1366, 768], [1111, 777], [3440, 1440]] ) {
    const size = fitSize(w, h, 640);
    assert.equal(size.width % 2, 0);
    assert.equal(size.height % 2, 0);
  }
});

test("containRect letterboxes into the clip picture", () => {
  assert.deepEqual(containRect(1920, 1080, 640, 360), {x: 0, y: 0, width: 640, height: 360});
  const wide = containRect(2000, 500, 640, 360);
  assert.equal(wide.width, 640);
  assert.equal(wide.height, 160);
  assert.equal(wide.y, 100);
  const tall = containRect(500, 1000, 640, 360);
  assert.equal(tall.height, 360);
  assert.equal(tall.x, 230);
  assert.deepEqual(containRect(0, 0, 640, 360), {x: 0, y: 0, width: 640, height: 360});
});

test("aspectChanged only reports a real change of shape", () => {
  const clip = fitSize(1920, 1080, 640);
  assert.equal(aspectChanged(clip, 1900, 1080), false);
  assert.equal(aspectChanged(clip, 1920, 960), false);
  assert.equal(aspectChanged(clip, 1000, 1000), true);
  assert.equal(aspectChanged(clip, 0, 0), false);
});

test("qualities, seconds and bitrate stay in range", () => {
  assert.equal(qualityFor("sharp").width, 960);
  assert.equal(qualityFor("nonsense").width, 640);
  assert.equal(clampSeconds(1), 3);
  assert.equal(clampSeconds(99), 20);
  assert.equal(clampSeconds("8"), 8);
  assert.equal(clampSeconds("x"), 6);
  assert.ok(bitrateFor(640, 360, 10) >= 250_000);
  assert.ok(bitrateFor(1920, 1080, 60) <= 2_500_000);
});

test("two recorders rotate so one always holds the buffer", () => {
  const seconds = 6;
  const slots = createSlots(0, seconds);
  // At the start only the first one starts
  assert.deepEqual(planRotation(slots, 0, seconds), ["start", null]);
  slots[0].startedAt = 0;
  assert.deepEqual(planRotation(slots, 3000, seconds), [null, null]);
  // Half way through the first one's life the second starts
  assert.deepEqual(planRotation(slots, 6000, seconds), [null, "start"]);
  slots[1].startedAt = 6000;
  // The first one is restarted when it is twice the buffer old
  assert.deepEqual(planRotation(slots, 12000, seconds), ["restart", null]);
  slots[0].startedAt = 12000;
  assert.equal(pickOldest(slots), 1);
  // Simulate two minutes: at every moment after the first 6 s the oldest recorder holds at least 6 s
  const sim = createSlots(0, seconds);
  for ( let now = 0; now <= 120_000; now += 100 ) {
    planRotation(sim, now, seconds).forEach((action, i) => {
      if ( action ) sim[i].startedAt = now;
    });
    if ( now >= 6000 ) {
      const oldest = pickOldest(sim);
      assert.ok(now - sim[oldest].startedAt >= 6000 - 100, `at ${now}`);
      assert.ok(now - sim[oldest].startedAt <= 12000, `at ${now}`);
    }
  }
});

test("pickOldest is -1 when nothing runs", () => {
  assert.equal(pickOldest(createSlots(0, 6)), -1);
});

test("FpsGuard pauses after sustained slowness, retries, and backs off", () => {
  const guard = new FpsGuard({minFps: 20, slowSeconds: 5, firstPauseMs: 60_000, maxPauseMs: 240_000});
  let now = 0;
  const feed = fps => {
    now += 1000;
    return guard.sample(now, fps);
  };
  for ( let i = 0; i < 4; i++ ) assert.equal(feed(10), null);
  assert.equal(feed(10), "pause");
  assert.equal(guard.paused, true);
  // While paused samples are ignored, then it asks to resume after a minute
  for ( let i = 0; i < 59; i++ ) assert.equal(feed(60), null);
  assert.equal(feed(60), "resume");
  assert.equal(guard.paused, false);
  // Slow again right after the try: the pause doubles
  for ( let i = 0; i < 4; i++ ) feed(10);
  assert.equal(feed(10), "pause");
  assert.equal(guard.pauseMs, 120_000);
  // A short dip does not pause
  const calm = new FpsGuard({minFps: 20});
  assert.equal(calm.sample(1000, 5), null);
  assert.equal(calm.sample(2000, 60), null);
  assert.equal(calm.sample(7000, 60), null);
  // 0 never pauses
  const never = new FpsGuard({minFps: 0});
  for ( let t = 1000; t < 60_000; t += 1000 ) assert.equal(never.sample(t, 1), null);
});

test("clipRecipients: GM private, players public or to the GM, private rolls stay private", () => {
  const gmIds = ["gm1", "gm2"];
  assert.deepEqual(clipRecipients({isGM: true, userId: "gm1", gmIds}), ["gm1"]);
  assert.deepEqual(clipRecipients({isGM: false, userId: "p1", gmIds, playerClips: "public"}), []);
  assert.deepEqual(clipRecipients({isGM: false, userId: "p1", gmIds, playerClips: "gm"}), ["p1", "gm1", "gm2"]);
  assert.deepEqual(clipRecipients({isGM: false, userId: "p1", gmIds, playerClips: "public", rollWhisper: ["gm1"]}), ["p1", "gm1"]);
  assert.deepEqual(clipRecipients({isGM: false, userId: "p1", gmIds, rollWhisper: ["p1", "gm1"]}), ["p1", "gm1"]);
});

test("file names are plain and unique per counter", () => {
  const date = new Date(2026, 10, 21, 9, 5, 7);
  assert.equal(clipFileName({date, userName: "Gamemaster", mime: "video/webm"}), "replay-20261121-090507-gamemaster.webm");
  assert.equal(clipFileName({date, userName: "Zoë Äpfel / x", mime: "video/mp4", counter: 3}), "replay-20261121-090507-zoe-apfel-x-3.mp4");
  assert.equal(clipFileName({date, userName: "Gamemaster", mime: "video/webm", token: "aB3-xY9z!"}), "replay-20261121-090507-gamemaster-aB3xY9z.webm");
  assert.equal(slug(""), "player");
  assert.equal(slug("../../etc"), "etc");
  assert.equal(extensionFor("video/webm;codecs=vp8"), "webm");
});

test("chunks split and assemble in any order", () => {
  const text = "A".repeat(CHUNK_SIZE * 2 + 17);
  const pieces = splitChunks(text);
  assert.equal(pieces.length, 3);
  const assembler = new ChunkAssembler({count: 3, bytes: 1000});
  assert.equal(assembler.text(), null);
  assert.equal(assembler.add(2, pieces[2]), true);
  assert.equal(assembler.add(0, pieces[0]), true);
  assert.equal(assembler.complete, false);
  assert.equal(assembler.add(1, pieces[1]), true);
  assert.equal(assembler.text(), text);
});

test("the assembler refuses oversized, bad and foreign pieces", () => {
  assert.equal(new ChunkAssembler({count: 3, bytes: 999_999_999}).refused, true);
  assert.equal(new ChunkAssembler({count: 0, bytes: 10}).refused, true);
  assert.equal(new ChunkAssembler({count: 5000, bytes: 10}).refused, true);
  const assembler = new ChunkAssembler({count: 2, bytes: 100});
  assert.equal(assembler.add(5, "x"), false);
  assert.equal(assembler.add(-1, "x"), false);
  assert.equal(assembler.add(0, 42), false);
  assert.equal(assembler.add(0, "x".repeat(CHUNK_SIZE + 100)), false);
});

test("wholeSeconds rounds and never returns zero", () => {
  assert.equal(wholeSeconds(100), 1);
  assert.equal(wholeSeconds(8400), 8);
  assert.equal(wholeSeconds(8600), 9);
});
