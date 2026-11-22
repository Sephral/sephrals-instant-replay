/**
 * The pure rules of Instant Replay: how the two overlapping recorders rotate, the picture size, when the recorder pauses
 * for a slow screen, who sees a clip, file names and the chunks a player's clip travels in. Nothing here touches Foundry
 * or the browser, so the unit tests can run it.
 */

/** Picture width in pixels and frames per second for each quality setting. */
export const QUALITIES = {
  small: {width: 480, fps: 8},
  normal: {width: 640, fps: 10},
  sharp: {width: 960, fps: 15}
};

/** The shortest and the longest buffer a user can choose, in seconds. */
export const SECONDS_RANGE = {min: 3, max: 20};

/** The largest clip that is saved or sent, in bytes. */
export const MAX_CLIP_BYTES = 12 * 1024 * 1024;

/** Size of one piece of a clip sent to the GM, in characters of base64. */
export const CHUNK_SIZE = 40_000;

/* -------------------------------------------- */
/*  Picture                                     */
/* -------------------------------------------- */

/**
 * The quality entry for a setting value.
 * @param {string} value
 * @returns {{width: number, fps: number}}
 */
export function qualityFor(value) {
  return QUALITIES[value] ?? QUALITIES.normal;
}

/**
 * Keep the seconds setting inside its range.
 * @param {*} value
 * @returns {number}
 */
export function clampSeconds(value) {
  const n = Math.round(Number(value));
  if ( !Number.isFinite(n) ) return 6;
  return Math.min(SECONDS_RANGE.max, Math.max(SECONDS_RANGE.min, n));
}

/**
 * The size of the clip picture: the given width and the height of the canvas aspect, both even (video encoders need
 * that). The aspect is held between 0.3 and 2.
 * @param {number} sourceWidth
 * @param {number} sourceHeight
 * @param {number} width         The wanted width
 * @returns {{width: number, height: number}}
 */
export function fitSize(sourceWidth, sourceHeight, width) {
  const even = n => Math.max(2, 2 * Math.round(n / 2));
  const aspect = (sourceWidth > 0) && (sourceHeight > 0) ? sourceHeight / sourceWidth : 9 / 16;
  const clamped = Math.min(2, Math.max(0.3, aspect));
  return {width: even(width), height: even(width * clamped)};
}

/**
 * Where the canvas picture goes inside the clip picture: as large as possible with its aspect kept (black bars).
 * @param {number} sourceWidth
 * @param {number} sourceHeight
 * @param {number} width         Clip picture width
 * @param {number} height        Clip picture height
 * @returns {{x: number, y: number, width: number, height: number}}
 */
export function containRect(sourceWidth, sourceHeight, width, height) {
  if ( !(sourceWidth > 0) || !(sourceHeight > 0) ) return {x: 0, y: 0, width, height};
  const scale = Math.min(width / sourceWidth, height / sourceHeight);
  const w = sourceWidth * scale;
  const h = sourceHeight * scale;
  return {x: (width - w) / 2, y: (height - h) / 2, width: w, height: h};
}

/**
 * Did the canvas aspect change so much that the clip picture no longer fits it?
 * @param {{width: number, height: number}} clip   The clip picture size
 * @param {number} sourceWidth
 * @param {number} sourceHeight
 * @param {number} [tolerance]
 * @returns {boolean}
 */
export function aspectChanged(clip, sourceWidth, sourceHeight, tolerance = 0.12) {
  if ( !(sourceWidth > 0) || !(sourceHeight > 0) ) return false;
  const wanted = fitSize(sourceWidth, sourceHeight, clip.width);
  return Math.abs(wanted.height - clip.height) / clip.height > tolerance;
}

/**
 * A sensible video bitrate for a picture size and frame rate.
 * @param {number} width
 * @param {number} height
 * @param {number} fps
 * @returns {number}   Bits per second
 */
export function bitrateFor(width, height, fps) {
  const bits = width * height * fps * 0.18;
  return Math.round(Math.min(2_500_000, Math.max(250_000, bits)));
}

/* -------------------------------------------- */
/*  Rotation of the two recorders               */
/* -------------------------------------------- */

/**
 * Two recorders run in turn so that at any time one of them holds at least `seconds` of the past: each lives twice that
 * long, the second starts half way through the first one's life. A saved clip is therefore between `seconds` and twice
 * `seconds` long (shorter right after the start).
 *
 * @typedef {object} Slot
 * @property {number|null} startedAt   Time the recorder started, null while it does not run
 * @property {number} notBefore        Earliest time it may start
 */

/**
 * Create the two slots for a start at `now`.
 * @param {number} now          ms
 * @param {number} seconds
 * @returns {Slot[]}
 */
export function createSlots(now, seconds) {
  return [{startedAt: null, notBefore: now}, {startedAt: null, notBefore: now + seconds * 1000}];
}

/**
 * What each slot has to do at `now`: "start" (not running and allowed to), "restart" (older than twice the buffer) or
 * null.
 * @param {Slot[]} slots
 * @param {number} now
 * @param {number} seconds
 * @returns {(string|null)[]}
 */
export function planRotation(slots, now, seconds) {
  return slots.map(slot => {
    if ( slot.startedAt === null ) return now >= slot.notBefore ? "start" : null;
    return (now - slot.startedAt) >= (2 * seconds * 1000) ? "restart" : null;
  });
}

/**
 * The index of the slot to save: the one that has run the longest. -1 when none runs.
 * @param {Slot[]} slots
 * @returns {number}
 */
export function pickOldest(slots) {
  let best = -1;
  slots.forEach((slot, index) => {
    if ( slot.startedAt === null ) return;
    if ( (best < 0) || (slot.startedAt < slots[best].startedAt) ) best = index;
  });
  return best;
}

/* -------------------------------------------- */
/*  Slow screens                                */
/* -------------------------------------------- */

/**
 * Decides when the recorder steps aside because the screen is too slow. Feed it one frame rate sample per second.
 * After a pause it asks to try again, and every new pause within two minutes of a try doubles the wait.
 */
export class FpsGuard {
  /**
   * @param {object} [options]
   * @param {number} [options.minFps=20]         Below this the screen counts as slow, 0 never pauses
   * @param {number} [options.slowSeconds=5]     Slow for this long in a row to pause
   * @param {number} [options.firstPauseMs=60000]
   * @param {number} [options.maxPauseMs=600000]
   */
  constructor({minFps = 20, slowSeconds = 5, firstPauseMs = 60_000, maxPauseMs = 600_000} = {}) {
    this.minFps = minFps;
    this.slowSamples = slowSeconds;
    this.firstPauseMs = firstPauseMs;
    this.maxPauseMs = maxPauseMs;
    this.slowCount = 0;
    this.pausedUntil = null;
    this.pauseMs = firstPauseMs;
    this.lastResume = null;
  }

  /** Is the recorder paused by this guard? */
  get paused() {
    return this.pausedUntil !== null;
  }

  /**
   * @param {number} now   ms
   * @param {number} fps   Frames per second of the last second
   * @returns {"pause"|"resume"|null}
   */
  sample(now, fps) {
    if ( this.paused ) {
      if ( now < this.pausedUntil ) return null;
      this.pausedUntil = null;
      this.slowCount = 0;
      this.lastResume = now;
      return "resume";
    }
    if ( !(this.minFps > 0) || (fps >= this.minFps) ) {
      this.slowCount = 0;
      return null;
    }
    this.slowCount++;
    if ( this.slowCount < this.slowSamples ) return null;
    if ( (this.lastResume !== null) && ((now - this.lastResume) < 120_000) ) this.pauseMs = Math.min(this.maxPauseMs, this.pauseMs * 2);
    else this.pauseMs = this.firstPauseMs;
    this.pausedUntil = now + this.pauseMs;
    this.slowCount = 0;
    return "pause";
  }

  /** Forget a pause, for example when the user resumes by hand. */
  reset() {
    this.slowCount = 0;
    this.pausedUntil = null;
    this.lastResume = null;
    this.pauseMs = this.firstPauseMs;
  }
}

/* -------------------------------------------- */
/*  Who sees a clip                             */
/* -------------------------------------------- */

/**
 * The users a clip message is whispered to; an empty list is a public message.
 * - A GM's clip shows the GM's own screen, so it stays private until the GM shares it.
 * - A player's clip is public or goes to the GMs, as the world setting says. A roll that was private stays as private as
 *   it was.
 * @param {object} options
 * @param {boolean} options.isGM
 * @param {string} options.userId
 * @param {string[]} options.gmIds
 * @param {string} [options.playerClips]   "public" or "gm"
 * @param {string[]} [options.rollWhisper] Recipients of the roll that caused an automatic clip
 * @returns {string[]}
 */
export function clipRecipients({isGM, userId, gmIds, playerClips = "public", rollWhisper = []}) {
  if ( isGM ) return [userId];
  if ( rollWhisper.length ) return [...new Set([userId, ...rollWhisper])];
  if ( playerClips === "gm" ) return [...new Set([userId, ...gmIds])];
  return [];
}

/* -------------------------------------------- */
/*  Names and chunks                            */
/* -------------------------------------------- */

/**
 * A plain file name part.
 * @param {string} text
 * @returns {string}
 */
export function slug(text) {
  const plain = String(text ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return plain.slice(0, 24) || "player";
}

/**
 * The file extension for a recorder mime type.
 * @param {string} mime
 * @returns {string}
 */
export function extensionFor(mime) {
  return /mp4/i.test(String(mime)) ? "mp4" : "webm";
}

/**
 * The name of a clip file: date, time, who and a counter that keeps names from clashing in the same second.
 * @param {object} options
 * @param {Date} options.date
 * @param {string} options.userName
 * @param {string} options.mime
 * @param {number} [options.counter]
 * @param {string} [options.token]   A random part that makes the name impossible to guess
 * @returns {string}
 */
export function clipFileName({date, userName, mime, counter = 0, token = ""}) {
  const p = (n, len = 2) => String(n).padStart(len, "0");
  const stamp = `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
  const extra = counter ? `-${counter}` : "";
  const secret = String(token).replace(/[^a-zA-Z0-9]/g, "").slice(0, 16);
  return `replay-${stamp}-${slug(userName)}${extra}${secret ? `-${secret}` : ""}.${extensionFor(mime)}`;
}

/**
 * Cut a base64 text into pieces.
 * @param {string} text
 * @param {number} [size]
 * @returns {string[]}
 */
export function splitChunks(text, size = CHUNK_SIZE) {
  const pieces = [];
  for ( let i = 0; i < text.length; i += size ) pieces.push(text.slice(i, i + size));
  return pieces;
}

/** Collects the pieces of one clip a player sends. Refuses a clip above the size limit. */
export class ChunkAssembler {
  /**
   * @param {object} options
   * @param {number} options.count      Number of pieces announced
   * @param {number} options.bytes      Size announced
   * @param {number} [options.limit]    Largest accepted size
   */
  constructor({count, bytes, limit = MAX_CLIP_BYTES}) {
    this.count = count;
    this.bytes = bytes;
    this.limit = limit;
    this.pieces = new Map();
    this.refused = !(Number.isInteger(count) && (count > 0) && (count <= 1000) && (bytes > 0) && (bytes <= limit));
  }

  /**
   * @param {number} index
   * @param {string} data
   * @returns {boolean}   Was the piece accepted
   */
  add(index, data) {
    if ( this.refused || !Number.isInteger(index) || (index < 0) || (index >= this.count) || (typeof data !== "string") ) return false;
    if ( data.length > (CHUNK_SIZE + 16) ) return false;
    this.pieces.set(index, data);
    return true;
  }

  /** Are all pieces here? */
  get complete() {
    return !this.refused && (this.pieces.size === this.count);
  }

  /** The base64 text of the clip, or null when pieces are missing. */
  text() {
    if ( !this.complete ) return null;
    return Array.from({length: this.count}, (_, i) => this.pieces.get(i)).join("");
  }
}

/**
 * A short readable duration, "8 s".
 * @param {number} ms
 * @returns {number}   Whole seconds, at least 1
 */
export function wholeSeconds(ms) {
  return Math.max(1, Math.round(ms / 1000));
}
