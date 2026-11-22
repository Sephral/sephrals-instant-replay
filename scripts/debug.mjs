/**
 * Instant Replay part of the debug file of Sephral's modules. Fill describeState with what helps a bug report, without
 * personal texts.
 */

import {MODULE_ID, setting, t} from "./config.mjs";
import {DebugTrace, registerDebugMenu, registerDebugProvider} from "./debug-file.mjs";

/** The recorder of this device, set by the entry file. */
export const runtime = {recorder: null};

/** The recent decisions of the module. */
export const trace = new DebugTrace();

/**
 * What the module knows right now.
 * @returns {object}
 */
export function describeState() {
  const get = key => {
    try {
      return setting(key);
    } catch {
      return null;
    }
  };
  return {
    recorder: runtime.recorder?.describe() ?? null,
    settings: Object.fromEntries(["enabled", "seconds", "quality", "minFps", "autoClip", "autoKinds", "playerClips"].map(k => [k, get(k)])),
    browser: {mediaRecorder: typeof MediaRecorder !== "undefined", secureContext: globalThis.isSecureContext === true},
    canUpload: game.user?.can?.("FILES_UPLOAD") ?? null
  };
}

/**
 * The button in the settings and the module's part of the file. Call in "init".
 */
export function registerDebug() {
  registerDebugMenu(MODULE_ID, {name: "SIR.DEBUG.Title", label: "SIR.DEBUG.Save", hint: "SIR.DEBUG.Hint"});
  registerDebugProvider({
    moduleId: MODULE_ID,
    label: () => t("SIR.DEBUG.Entry"),
    notice: file => t("SIR.DEBUG.Saved", {file}),
    recent: () => ({details: describeState()}),
    trace
  });
}
