/**
 * Settings of the module. Like in every Sephral module, all options appear in Foundry's settings dialog under this
 * module, starting with the module language.
 */

import {MODULE_ID} from "./config.mjs";
import {FOLLOW_FOUNDRY, applyModuleLanguage} from "./language.mjs";
import {SECONDS_RANGE} from "./replay-logic.mjs";
import {runSelfTest} from "./selftest.mjs";

/**
 * The settings of the module, in the order they appear in the settings dialog.
 * "client" settings belong to the device, "world" settings are the GM's choice for the table.
 * @type {Record<string, object>}
 */
export const SETTINGS = {
  uiLanguage: {type: String, default: FOLLOW_FOUNDRY, scope: "client", onChange: "language", choices: {
    [FOLLOW_FOUNDRY]: "SIR.LANGUAGE.default", de: "SIR.LANGUAGE.de", en: "SIR.LANGUAGE.en"}},
  enabled: {type: Boolean, default: true, scope: "client", onChange: "recorder"},
  seconds: {type: Number, default: 6, scope: "client", onChange: "recorder", range: {...SECONDS_RANGE, step: 1}},
  quality: {type: String, default: "normal", scope: "client", onChange: "recorder", choices: {
    small: "SIR.SETTINGS.quality.small", normal: "SIR.SETTINGS.quality.normal", sharp: "SIR.SETTINGS.quality.sharp"}},
  minFps: {type: Number, default: 20, scope: "client", onChange: "recorder", range: {min: 0, max: 40, step: 5}},
  autoClip: {type: String, default: "off", scope: "world", choices: {
    off: "SIR.SETTINGS.autoClip.off", crits: "SIR.SETTINGS.autoClip.crits", fumbles: "SIR.SETTINGS.autoClip.fumbles",
    both: "SIR.SETTINGS.autoClip.both"}},
  autoKinds: {type: String, default: "attacks", scope: "world", choices: {
    attacks: "SIR.SETTINGS.autoKinds.attacks", all: "SIR.SETTINGS.autoKinds.all"}},
  playerClips: {type: String, default: "public", scope: "world", onChange: "recorder", choices: {
    public: "SIR.SETTINGS.playerClips.public", gm: "SIR.SETTINGS.playerClips.gm", off: "SIR.SETTINGS.playerClips.off"}},
  theme: {type: String, default: "signature", scope: "client", onChange: "redraw", choices: {
    signature: "SIR.SETTINGS.theme.signature", foundry: "SIR.SETTINGS.theme.foundry"}}
};

/**
 * Register all settings of the module and its menus.
 * @param {{language: Function, redraw: Function, recorder: Function}} handlers
 */
export function registerSettings(handlers) {
  for ( const [key, def] of Object.entries(SETTINGS) ) {
    game.settings.register(MODULE_ID, key, {
      name: `SIR.SETTINGS.${key}.name`,
      hint: `SIR.SETTINGS.${key}.hint`,
      scope: def.scope ?? "world",
      config: true,
      type: def.type,
      choices: def.choices,
      range: def.range,
      default: def.default,
      onChange: def.onChange ? value => handlers[def.onChange]?.(value) : undefined
    });
  }
  game.settings.register(MODULE_ID, "acknowledgedVersions", {scope: "client", config: false, type: String, default: ""});
  game.settings.registerMenu(MODULE_ID, "selfTest", {
    name: "SIR.SELFTEST.Title",
    label: "SIR.SELFTEST.Run",
    hint: "SIR.SELFTEST.Hint",
    icon: "fa-solid fa-stethoscope",
    type: SelfTestMenu,
    restricted: true
  });
}

/** The menu button which runs the self test. Foundry only accepts application classes as menus. */
class SelfTestMenu extends foundry.applications.api.ApplicationV2 {
  /** @override */
  async render() {
    if ( game.user.isGM ) await runSelfTest();
    return this;
  }
}

/**
 * Switch the module strings when the user picks another module language, then redraw.
 * @param {string} value
 * @param {Function} redraw
 */
export function changeLanguage(value, redraw) {
  applyModuleLanguage(value).then(() => {
    redraw();
    if ( game.settings.sheet?.rendered ) game.settings.sheet.render();
  });
}
