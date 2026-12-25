/**
 * The token controls: a button that saves the last seconds, and a switch that pauses the recorder.
 */

import {setting} from "./config.mjs";
import {canRecord} from "./recorder.mjs";

export const SAVE_TOOL = "sir-save";
const PAUSE_TOOL = "sir-pause";

/**
 * May this user record at all: the device switch is on, the browser can, and a player has not been shut out.
 * @returns {boolean}
 */
export function recordingAllowed() {
  if ( !setting("enabled") || !canRecord() ) return false;
  return game.user.isGM || (setting("playerClips") !== "off");
}

/**
 * Hook "getSceneControlButtons": add the tools to the token controls.
 * @param {Record<string, SceneControl>} controls
 * @param {{save: Function, toggle: Function, isRunning: () => boolean}} api
 */
export function onGetSceneControlButtons(controls, api) {
  const tokens = controls?.tokens;
  if ( !tokens?.tools || !recordingAllowed() ) return;
  const order = Object.keys(tokens.tools).length;
  tokens.tools[SAVE_TOOL] = {
    name: SAVE_TOOL,
    title: "SIR.Control.save",
    icon: "fa-solid fa-clapperboard",
    order,
    button: true,
    visible: true,
    onChange: () => api.save()
  };
  tokens.tools[PAUSE_TOOL] = {
    name: PAUSE_TOOL,
    title: "SIR.Control.record",
    icon: "fa-solid fa-circle-dot",
    order: order + 1,
    toggle: true,
    active: api.isRunning(),
    visible: true,
    onChange: (event, active) => api.toggle(active)
  };
}

/**
 * Let the recording switch in the token controls pulse ("Show me" of a tip).
 */
export function pulseControl() {
  const button = document.querySelector(`#scene-controls [data-tool="${PAUSE_TOOL}"]`);
  if ( !button ) return;
  button.classList.remove("sephral-tip-pulse");
  void button.offsetWidth;
  button.classList.add("sephral-tip-pulse");
  setTimeout(() => button.classList.remove("sephral-tip-pulse"), 2600);
}

/**
 * Draw the controls again after a setting or the recorder state changed.
 */
export function refreshControls() {
  // Only a reset asks the getSceneControlButtons hook for the tools again
  ui.controls?.render({reset: true})?.catch?.(() => {});
}
