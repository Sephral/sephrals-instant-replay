/**
 * The "Did you know?" tips of the module (see tips.mjs). The keys of the clip counters are the counted features, the
 * others are only tip keys.
 */

/**
 * @param {{recordingAllowed: () => boolean, autoClipOn: () => boolean, openSettings: () => void,
 *   pulseControl: () => void}} deps
 * @returns {object[]}
 */
export function replayTips({recordingAllowed, autoClipOn, openSettings, pulseControl}) {
  return [
    {key: "slowMotion", text: "SIR.Tips.slowMotion", highlight: ".sir-speeds"},
    {key: "download", text: "SIR.Tips.download", highlight: "a.sir-action[download]"},
    {key: "recordSwitch", text: "SIR.Tips.recordSwitch", available: recordingAllowed, show: pulseControl},
    {key: "clipAuto", text: "SIR.Tips.autoClip", player: false, used: autoClipOn, show: openSettings},
    {key: "clipShared", text: "SIR.Tips.share", player: false}
  ];
}
