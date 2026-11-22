/**
 * Automatic clips: when a roll of this user is a critical hit or a fumble, the clip is saved a moment later. Every
 * client reacts to its own rolls only, so each one saves its own view.
 */

import {MODULE_ID, setting} from "./config.mjs";
import {detectMoment} from "./moments.mjs";
import {trace} from "./debug.mjs";

/** Wait after the roll, so the result and what follows is in the clip. */
export const AFTER_ROLL_MS = 2000;

/** The least time between two automatic clips of one user. */
export const COOLDOWN_MS = 15_000;

let lastAuto = 0;

/**
 * A plain description of a chat message for the rules in moments.mjs.
 * @param {ChatMessage} message
 * @returns {import("./moments.mjs").MessageInfo}
 */
export function describeMessage(message) {
  return {
    systemId: game.system.id,
    flags: message.flags,
    dice: (message.rolls ?? []).map(roll => (roll.terms ?? []).filter(term => term.faces > 0)
      .map(term => ({faces: term.faces, results: (term.results ?? []).map(r => ({result: r.result, active: r.active, discarded: r.discarded}))})))
  };
}

/**
 * What the module would do for a message: "crit", "fumble" or null.
 * @param {ChatMessage} message
 * @returns {"crit"|"fumble"|null}
 */
export function momentOf(message) {
  if ( message.flags?.[MODULE_ID] ) return null;
  return detectMoment(describeMessage(message), {mode: setting("autoClip"), kinds: setting("autoKinds")});
}

/**
 * Hook "createChatMessage".
 * @param {ChatMessage} message
 * @param {object} options
 * @param {string} userId
 * @param {(kind: string, rollWhisper: string[]) => Promise<void>} save   Saves the clip on this device
 * @param {() => boolean} ready    Is the recorder recording
 */
export function onCreateChatMessage(message, options, userId, save, ready) {
  if ( (userId !== game.user.id) || (setting("autoClip") === "off") ) return;
  if ( !game.user.isGM && (setting("playerClips") === "off") ) return;
  if ( !message.rolls?.length || !ready() ) return;
  const kind = momentOf(message);
  if ( !kind ) return;
  const now = Date.now();
  if ( (now - lastAuto) < COOLDOWN_MS ) {
    trace.add("autoSkipped", {kind, reason: "cooldown"});
    return;
  }
  lastAuto = now;
  trace.add("auto", {kind, messageId: message.id});
  const rollWhisper = [...(message.whisper ?? [])];
  setTimeout(() => save(kind, rollWhisper).catch(err => console.warn(`${MODULE_ID} | Automatic clip failed`, err)), AFTER_ROLL_MS);
}

/**
 * Forget the cooldown (tests).
 */
export function resetCooldown() {
  lastAuto = 0;
}
