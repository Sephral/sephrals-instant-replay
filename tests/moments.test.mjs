import assert from "node:assert/strict";
import test from "node:test";
import {detectMoment, isAttack, keptResult} from "../scripts/moments.mjs";

const d20 = (...results) => ({faces: 20, results: results.map((result, i) => ({result, active: i === 0 ? true : true}))});
const adv = (kept, dropped) => ({faces: 20, results: [{result: kept, active: true}, {result: dropped, active: false, discarded: true}]});
const dnd = (type, roll) => ({systemId: "dnd5e", flags: {dnd5e: {roll: {type}}}, dice: [[roll]]});

test("keptResult skips discarded dice", () => {
  assert.equal(keptResult(adv(3, 20)), 3);
  assert.equal(keptResult({results: []}), null);
});

test("dnd5e natural 20 and 1 on attacks", () => {
  assert.equal(detectMoment(dnd("attack", d20(20))), "crit");
  assert.equal(detectMoment(dnd("attack", d20(1))), "fumble");
  assert.equal(detectMoment(dnd("attack", d20(13))), null);
});

test("advantage uses the kept die", () => {
  assert.equal(detectMoment(dnd("attack", adv(20, 4))), "crit");
  assert.equal(detectMoment(dnd("attack", adv(5, 20))), null);
  assert.equal(detectMoment(dnd("attack", adv(1, 12))), "fumble");
});

test("attacks only skips saves and skills, all counts them", () => {
  assert.equal(detectMoment(dnd("save", d20(20))), null);
  assert.equal(detectMoment(dnd("skill", d20(1))), null);
  assert.equal(detectMoment(dnd("save", d20(20)), {kinds: "all"}), "crit");
});

test("the mode picks crits, fumbles or both and off finds nothing", () => {
  const crit = dnd("attack", d20(20));
  const fumble = dnd("attack", d20(1));
  assert.equal(detectMoment(crit, {mode: "crits"}), "crit");
  assert.equal(detectMoment(fumble, {mode: "crits"}), null);
  assert.equal(detectMoment(crit, {mode: "fumbles"}), null);
  assert.equal(detectMoment(fumble, {mode: "fumbles"}), "fumble");
  assert.equal(detectMoment(crit, {mode: "off"}), null);
});

test("damage and other rolls without a d20 are ignored", () => {
  assert.equal(detectMoment({systemId: "dnd5e", flags: {dnd5e: {roll: {type: "damage"}}}, dice: [[{faces: 8, results: [{result: 8}]}]]}), null);
  assert.equal(detectMoment({systemId: "dnd5e", flags: {}, dice: []}), null);
  // a d20 that is not the first die of the roll (a formula that only contains one) does not count
  assert.equal(detectMoment({systemId: "x", flags: {}, dice: [[{faces: 6, results: [{result: 6}]}, d20(20)]]}), null);
});

test("generic systems use the d20 rule for every roll", () => {
  assert.equal(isAttack({systemId: "swade", flags: {}}), null);
  assert.equal(detectMoment({systemId: "daggerheart", flags: {}, dice: [[d20(20)]]}), "crit");
  assert.equal(detectMoment({systemId: "daggerheart", flags: {}, dice: [[d20(1)]]}), "fumble");
});

test("pf2e reads the degree of success", () => {
  const pf2e = (type, outcome) => ({systemId: "pf2e", flags: {pf2e: {context: {type, outcome}}}, dice: [[d20(10)]]});
  assert.equal(detectMoment(pf2e("attack-roll", "criticalSuccess")), "crit");
  assert.equal(detectMoment(pf2e("attack-roll", "criticalFailure")), "fumble");
  assert.equal(detectMoment(pf2e("attack-roll", "success")), null);
  assert.equal(detectMoment(pf2e("saving-throw", "criticalSuccess")), null);
  assert.equal(detectMoment(pf2e("saving-throw", "criticalSuccess"), {kinds: "all"}), "crit");
  assert.equal(detectMoment(pf2e("spell-attack-roll", "criticalFailure"), {mode: "crits"}), null);
});
