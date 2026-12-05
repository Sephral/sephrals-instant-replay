import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {replayTips} from "../scripts/replay-tips.mjs";

const read = async file => JSON.parse(await readFile(new URL(`../lang/${file}.json`, import.meta.url), "utf8"));
const source = await readFile(new URL("../scripts/sir.mjs", import.meta.url), "utf8");
const tips = replayTips({recordingAllowed: () => true, autoClipOn: () => false, openSettings() {}, pulseControl() {}});
const lookup = (lang, key) => key.split(".").reduce((node, part) => node?.[part], lang);

test("every tip has an English and a German text of at most 140 characters", async () => {
  assert.ok(tips.length >= 3);
  for ( const lang of [await read("en"), await read("de")] ) {
    for ( const tip of tips ) {
      const text = lookup(lang, tip.text);
      assert.equal(typeof text, "string", tip.text);
      assert.ok(text.length <= 140, `${tip.text} has ${text.length} characters`);
      assert.ok(!/;| - | – | — /.test(text), tip.text);
    }
    assert.equal(typeof lookup(lang, "SIR.Sample.tips"), "string");
  }
});

test("tip keys are unique and counted keys match the usage registration", () => {
  const features = source.match(/features: \[([^\]]*)\]/)[1];
  assert.equal(new Set(tips.map(tip => tip.key)).size, tips.length);
  for ( const key of ["clipAuto", "clipShared"] ) assert.ok(features.includes(`"${key}"`), key);
  for ( const tip of tips ) assert.ok(source.includes(`"${tip.key}"`) || !["clipAuto", "clipShared"].includes(tip.key));
});

test("GM-only tips stay away from players", () => {
  for ( const key of ["clipAuto", "clipShared"] ) assert.equal(tips.find(tip => tip.key === key).player, false);
  assert.equal(tips.find(tip => tip.key === "clipAuto").used(), false);
});
