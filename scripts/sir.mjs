import {onCreateChatMessage} from "./auto-clip.mjs";
import {ClipViewer, onRenderChatMessage} from "./chat.mjs";
import {SOCKET, onSocketMessage, prepareFolder, saveClip} from "./clips.mjs";
import {MODULE_ID, TESTED_VERSIONS, openSettings, setting, t} from "./config.mjs";
import {SAVE_TOOL, onGetSceneControlButtons, pulseControl, recordingAllowed, refreshControls} from "./controls.mjs";
import {registerDebug, runtime, trace} from "./debug.mjs";
import {saveDebugFile} from "./debug-file.mjs";
import {registerHubModule} from "./hub.mjs";
import {registerTools} from "./menu.mjs";
import {registerTips, tipUsed} from "./tips.mjs";
import {replayTips} from "./replay-tips.mjs";
import {applyModuleLanguage} from "./language.mjs";
import {ReplayRecorder, canRecord} from "./recorder.mjs";
import {sampleWindows} from "./sample-windows.mjs";
import {noticeNewVersions, runSelfTest} from "./selftest.mjs";
import {changeLanguage, registerSettings} from "./settings.mjs";
import {countFeature, registerUsage} from "./usage.mjs";

/** @type {ReplayRecorder|null} */
let recorder = null;

/** Was the slow screen notice shown in this session? */
let slowNoticed = false;

/** Redraw what the module shows after a language or look change. */
function redraw() {
  refreshControls();
  for ( const app of foundry.applications.instances.values() ) {
    if ( app instanceof ClipViewer ) app.render();
  }
}

/** The settings the recorder reads. */
function recorderOptions() {
  return {seconds: setting("seconds"), quality: setting("quality"), minFps: setting("minFps")};
}

/** A device or world setting that the recorder depends on changed. */
function onRecorderSettings() {
  if ( !recorder ) return;
  if ( !recordingAllowed() ) recorder.stop("off");
  else if ( canvas?.ready ) recorder.restart();
  refreshControls();
}

/**
 * The recorder changed state.
 * @param {string} state
 * @param {object} [detail]
 */
function onRecorderState(state, detail = {}) {
  trace.add("state", {state, ...detail});
  if ( state === "slow" && !slowNoticed ) {
    slowNoticed = true;
    ui.notifications.warn(t("SIR.Notify.slow", {fps: Math.round(detail.fps ?? 0)}));
  }
  if ( state === "error" ) ui.notifications.warn(t("SIR.Notify.recorderError"));
  refreshControls();
}

/**
 * Save the last seconds from the control button or the API.
 * @param {string} [kind]
 * @param {string[]} [rollWhisper]
 */
async function save(kind = "manual", rollWhisper = []) {
  if ( !recorder?.recording ) {
    ui.notifications.warn(t(recorder?.state === "paused" ? "SIR.Notify.paused" : "SIR.Notify.notRecording"));
    return {ok: false, reason: "notRecording"};
  }
  return saveClip(recorder, {kind, rollWhisper});
}

/**
 * The switch in the controls.
 * @param {boolean} active
 */
function toggle(active) {
  if ( !recorder ) return;
  tipUsed(MODULE_ID, "recordSwitch");
  if ( active ) recorder.resume();
  else recorder.pause();
  refreshControls();
}

Hooks.once("init", () => {
  registerHubModule({moduleId: MODULE_ID, tested: TESTED_VERSIONS});
  registerTools(MODULE_ID, {tools: [{control: SAVE_TOOL, title: "SIR.Control.menu", category: "memories", order: 40}]});
  registerTips(MODULE_ID, replayTips({recordingAllowed, autoClipOn: () => setting("autoClip") !== "off", openSettings,
    pulseControl}));
  registerSettings({
    language: value => changeLanguage(value, redraw),
    redraw,
    recorder: onRecorderSettings
  });
  // Counted only on the active GM's client, like every Sephral module
  registerUsage(MODULE_ID, {
    features: ["clipManual", "clipAuto", "clipShared"],
    settings: ["autoClip", "autoKinds", "playerClips", "seconds", "quality"]
  });
  registerDebug();
  game.modules.get(MODULE_ID).api = {
    /** Save the last seconds of this device's canvas as a clip and post it (returns {ok, path, seconds}). */
    saveClip: options => save(options?.kind ?? "manual", options?.rollWhisper ?? []),
    /** Pause recording (the buffer is dropped). */
    pause: () => toggle(false),
    /** Resume recording. */
    resume: () => toggle(true),
    /** The recorder itself, for macros that want to look inside. */
    get recorder() {
      return recorder;
    },
    /** What the recorder is doing: state, buffer, frame rate and the cost of one copy. */
    status: () => recorder?.describe() ?? {state: "off"},
    /** Open a clip file in the viewer. */
    show: (path, options) => ClipViewer.show(path, options),
    /** Sample windows with made-up clips, nothing is saved (translators, testing). */
    samples: () => sampleWindows(),
    /** Check the module (GM). */
    runSelfTest,
    /** Save the debug file of Sephral's modules (GM). */
    saveDebugFile: messageId => saveDebugFile(messageId ?? null, {moduleId: MODULE_ID})
  };
});

/** Applying a fixed module language loads its file; the rest of "ready" waits for it. */
let languageReady = Promise.resolve();

Hooks.once("i18nInit", () => {
  languageReady = applyModuleLanguage(setting("uiLanguage"));
});

Hooks.on("getSceneControlButtons", controls => onGetSceneControlButtons(controls, {
  save: () => save(),
  toggle,
  isRunning: () => !!recorder && ["recording", "slow"].includes(recorder.state)
}));

Hooks.on("renderChatMessageHTML", (message, html) => onRenderChatMessage(message, html));

Hooks.on("createChatMessage", (message, options, userId) => {
  // The active GM counts the clips of everybody
  const clip = message.flags?.[MODULE_ID]?.clip;
  if ( clip && (game.user.id === game.users.activeGM?.id) && (Date.now() - (clip.at ?? 0) < 60_000) ) {
    countFeature(MODULE_ID, clip.kind === "manual" ? "clipManual" : "clipAuto");
  }
  if ( clip && (clip.kind !== "manual") && game.user.isGM ) tipUsed(MODULE_ID, "clipAuto");
  onCreateChatMessage(message, options, userId, (kind, whisper) => save(kind, whisper), () => !!recorder?.recording);
});

Hooks.on("updateChatMessage", (message, changes) => {
  // The active GM counts a private clip that was shown to everyone
  if ( message.flags?.[MODULE_ID]?.clip && Array.isArray(changes.whisper) && !changes.whisper.length
    && (game.user.id === game.users.activeGM?.id) ) countFeature(MODULE_ID, "clipShared");
});

Hooks.on("canvasReady", () => {
  if ( recorder && recordingAllowed() && (recorder.state === "off") ) recorder.start();
});

Hooks.once("ready", async () => {
  await languageReady;
  recorder = new ReplayRecorder({getOptions: recorderOptions, onState: onRecorderState});
  runtime.recorder = recorder;
  prepareFolder();
  game.socket.on(SOCKET, (message, senderId) => onSocketMessage(message, senderId));
  if ( canvas?.ready && recordingAllowed() ) recorder.start();
  else if ( !canRecord() ) trace.add("unsupported", {});
  refreshControls();
  noticeNewVersions();
});
