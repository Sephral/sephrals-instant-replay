/**
 * Self test: what the module relies on in Foundry, in the browser, its storage and its texts.
 */

import {MODULE_ID, TESTED_VERSIONS, esc, t} from "./config.mjs";
import {runtime} from "./debug.mjs";
import {canRecord, supportedMime} from "./recorder.mjs";
import {injectDuration, readDuration} from "./webm.mjs";
import {canUpload} from "./clips.mjs";

/**
 * Run all checks.
 * @returns {Promise<{problems: string[], checks: number}>}
 */
async function checkAll() {
  const problems = [];
  let checks = 0;
  const check = (ok, key, data) => {
    checks++;
    if ( !ok ) problems.push(game.i18n.has(key) ? t(key, data) : key);
  };
  check(typeof foundry.applications?.api?.DialogV2 === "function", "SIR.SELFTEST.Dialog");
  check(typeof MediaRecorder !== "undefined", "SIR.SELFTEST.MediaRecorder");
  check(!!HTMLCanvasElement.prototype.captureStream, "SIR.SELFTEST.CaptureStream");
  check(!!supportedMime(), "SIR.SELFTEST.Codec");
  check(canRecord() && !!(canvas?.app?.canvas ?? canvas?.app?.view), "SIR.SELFTEST.Canvas");
  check(typeof canvas?.app?.ticker?.add === "function", "SIR.SELFTEST.Ticker");
  check(canUpload(), "SIR.SELFTEST.Upload");
  check(!!game.socket, "SIR.SELFTEST.Socket");
  const recorder = runtime.recorder;
  if ( recorder && (recorder.state === "recording") ) check(recorder.stats.copies > 0, "SIR.SELFTEST.Frames");
  // The WebM fixer on a tiny file: header, segment with unknown size, info, a cluster
  const sample = new Uint8Array([0x1A, 0x45, 0xDF, 0xA3, 0x80, 0x18, 0x53, 0x80, 0x67, 0x01, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF,
    0x15, 0x49, 0xA9, 0x66, 0x84, 0x2A, 0xD7, 0xB1, 0x80, 0x1F, 0x43, 0xB6, 0x75, 0x80]);
  check(readDuration(injectDuration(sample, 1500)) === 1500, "SIR.SELFTEST.Duration");
  const keys = ["SIR.gear", "SIR.SELFTEST.Title", "SIR.Control.save", "SIR.Clip.manual"];
  const missing = keys.filter(key => !game.i18n.has(key));
  check(!missing.length, "SIR.SELFTEST.Texts", {keys: missing.join(", ")});
  return {problems, checks};
}

/**
 * Run the self test and report the result.
 * @param {object} [options]
 * @param {boolean} [options.report=true]
 * @returns {Promise<{problems: string[], checks: number}>}
 */
export async function runSelfTest({report = true} = {}) {
  const {problems, checks} = await checkAll();
  const summary = problems.length ? t("SIR.SELFTEST.Problems", {problems: problems.length, checks})
    : t("SIR.SELFTEST.Passed", {checks});
  if ( problems.length ) ui.notifications.warn(summary, {permanent: true});
  else ui.notifications.info(summary);
  if ( report ) {
    const versions = t("SIR.SELFTEST.Version", {current: game.version, tested: TESTED_VERSIONS.core});
    let content = `<h3>${esc(t("SIR.SELFTEST.Title"))}</h3><p>${esc(summary)}</p><p><small>${esc(versions)}</small></p>`;
    if ( problems.length ) content += `<ul>${problems.map(p => `<li>${esc(p)}</li>`).join("")}</ul>`;
    await ChatMessage.implementation.create({content, whisper: [game.user.id],
      speaker: {alias: game.modules.get(MODULE_ID).title}});
  }
  return {problems, checks};
}

/**
 * Tell the GM once when Foundry is newer than the version the module was verified against.
 */
export function noticeNewVersions() {
  if ( !game.user.isGM ) return;
  if ( !foundry.utils.isNewerVersion(game.version, TESTED_VERSIONS.core) ) return;
  const signature = `core ${game.version}`;
  if ( game.settings.get(MODULE_ID, "acknowledgedVersions") === signature ) return;
  game.settings.set(MODULE_ID, "acknowledgedVersions", signature);
  ui.notifications.info(t("SIR.SELFTEST.NewVersions", {versions: signature}), {permanent: true});
}
