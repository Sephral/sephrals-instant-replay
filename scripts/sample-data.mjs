/**
 * Made-up data for the sample windows (api.samples): the clips of the chat cards and the recorder states. Pure, so the
 * unit tests can run it.
 */

/** Picture size of the made-up clip. */
export const SAMPLE_SIZE = {width: 320, height: 180};

/**
 * The clips the chat samples show.
 * @returns {{id: string, kind: string, seconds: number, private: boolean}[]}
 */
export function sampleClips() {
  return [
    {id: "manual", kind: "manual", seconds: 8, private: false},
    {id: "crit", kind: "crit", seconds: 6, private: false},
    {id: "fumble", kind: "fumble", seconds: 6, private: false},
    {id: "private", kind: "manual", seconds: 10, private: true}
  ];
}

/**
 * The states of the recorder as the controls show them.
 * @returns {{id: string, active: boolean, notice: string, data: object}[]}  notice: key of the text the click gives
 */
export function sampleStates() {
  return [
    {id: "recording", active: true, notice: "SIR.Notify.saved", data: {seconds: 8}},
    {id: "paused", active: false, notice: "SIR.Notify.paused", data: {}},
    {id: "slow", active: false, notice: "SIR.Notify.slow", data: {fps: 9}},
    {id: "off", active: false, notice: "SIR.Notify.notRecording", data: {}}
  ];
}

/**
 * One frame of the made-up clip: a token walking over a grid, for a canvas in memory.
 * @param {number} index   0 to count-1
 * @param {number} count
 * @returns {{tokens: {x: number, y: number, color: string}[], flash: number}}
 */
export function sampleFrame(index, count = 16) {
  const progress = count > 1 ? index / (count - 1) : 0;
  return {
    tokens: [
      {x: 0.2 + (0.5 * progress), y: 0.6 - (0.2 * progress), color: "#3f7cac"},
      {x: 0.75, y: 0.4, color: "#a8432d"}
    ],
    flash: progress > 0.7 ? (progress - 0.7) / 0.3 : 0
  };
}
