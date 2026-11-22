/**
 * The recorder: a ring buffer of the last seconds of the battle map on this device.
 *
 * Right after Foundry drew a frame the canvas is copied, at a few frames per second and in a small size, into a hidden
 * canvas. Two MediaRecorders encode that canvas in turn (see replay-logic.mjs, planRotation), so a clip of at least the
 * chosen number of seconds is always ready. Only this client's canvas is recorded: a player's clip shows what that
 * player sees, never hidden tokens, walls or tiles.
 */

import {MODULE_ID} from "./config.mjs";
import {
  FpsGuard, aspectChanged, bitrateFor, clampSeconds, containRect, createSlots, fitSize, pickOldest, planRotation,
  qualityFor
} from "./replay-logic.mjs";
import {injectDuration} from "./webm.mjs";

/** Mime types in the order of preference (VP8 is the cheapest to encode). */
const MIME_TYPES = ["video/webm;codecs=vp8", "video/webm;codecs=vp9", "video/webm", "video/mp4"];

/** Milliseconds after a scene was drawn before the frame rate counts. */
const SETTLE_MS = 4000;

/**
 * The first mime type the browser can record, or null.
 * @returns {string|null}
 */
export function supportedMime() {
  if ( (typeof MediaRecorder === "undefined") || !MediaRecorder.isTypeSupported ) return null;
  return MIME_TYPES.find(type => MediaRecorder.isTypeSupported(type)) ?? null;
}

/**
 * Can this browser record the canvas at all?
 * @returns {boolean}
 */
export function canRecord() {
  return !!supportedMime() && (typeof HTMLCanvasElement !== "undefined") && !!HTMLCanvasElement.prototype.captureStream;
}

/**
 * The canvas element of the scene.
 * @returns {HTMLCanvasElement|null}
 */
function sourceCanvas() {
  const app = globalThis.canvas?.app;
  return app?.canvas ?? app?.view ?? null;
}

export class ReplayRecorder {
  /**
   * @param {object} options
   * @param {() => object} options.getOptions   Current settings: {seconds, quality, minFps}
   * @param {(state: string, detail?: object) => void} [options.onState]   Called when the state changes
   */
  constructor({getOptions, onState = () => {}}) {
    this.getOptions = getOptions;
    this.onState = onState;
    /** @type {"off"|"recording"|"paused"|"slow"} */
    this.state = "off";
    this.slots = [];
    this.mime = null;
    this.target = null;
    this.guard = new FpsGuard();
    this.stats = {copies: 0, totalMs: 0, maxMs: 0, fps: 0, restarts: 0};
    this._lastCopy = 0;
    this._frames = 0;
    this._secondStart = 0;
    this._settleUntil = 0;
    this._ticker = null;
    this._aspectTimer = null;
    this._seconds = 6;
  }

  /** Is the recorder copying frames right now? */
  get recording() {
    return this.state === "recording";
  }

  /** Seconds of recording the oldest recorder holds. */
  get bufferedSeconds() {
    const index = pickOldest(this.slots);
    return index < 0 ? 0 : (performance.now() - this.slots[index].startedAt) / 1000;
  }

  /* -------------------------------------------- */

  /**
   * Start recording (no effect when it already runs or the browser cannot record).
   * @param {boolean} [force=false]   Also start while the frame rate guard has paused
   * @returns {boolean}   Is it recording
   */
  start(force = false) {
    if ( this.recording ) return true;
    if ( !force && (this.state === "slow") ) return false;
    if ( !canRecord() ) return false;
    const options = this.getOptions();
    const source = sourceCanvas();
    if ( !source || !globalThis.canvas?.app?.ticker ) {
      this._setState("off");
      return false;
    }
    this.mime = supportedMime();
    this._seconds = clampSeconds(options.seconds);
    const quality = qualityFor(options.quality);
    this.fps = quality.fps;
    this.target = fitSize(source.width, source.height, quality.width);
    this._buffer = document.createElement("canvas");
    this._buffer.width = this.target.width;
    this._buffer.height = this.target.height;
    this._context = this._buffer.getContext("2d", {alpha: false});
    this._context.fillStyle = "#000";
    this.slots = createSlots(performance.now(), this._seconds);
    for ( const slot of this.slots ) Object.assign(slot, {recorder: null, stream: null, track: null, chunks: []});
    this.guard.minFps = Number(options.minFps) || 0;
    this._attachTicker();
    this._setState("recording");
    return true;
  }

  /**
   * Stop recording and drop the buffer.
   * @param {string} [state="off"]
   */
  stop(state = "off") {
    this._detachTicker();
    clearTimeout(this._aspectTimer);
    this._aspectTimer = null;
    clearTimeout(this._resumeTimer);
    this._resumeTimer = null;
    for ( const slot of this.slots ) this._stopSlot(slot);
    this.slots = [];
    this._buffer = null;
    this._context = null;
    this._setState(state);
  }

  /** Pause by the user's wish: the buffer is dropped, nothing is copied. */
  pause() {
    this.guard.reset();
    if ( this.state !== "off" ) this.stop("paused");
    else this._setState("paused");
  }

  /** Resume after a pause by the user's wish or by the guard. */
  resume() {
    this.guard.reset();
    if ( ["paused", "slow", "off"].includes(this.state) ) {
      this.state = "off";
      return this.start(true);
    }
    return this.recording;
  }

  /** Restart with the current settings (after a settings change, a different canvas size). */
  restart() {
    const wasPaused = this.state === "paused";
    if ( this.state !== "off" ) this.stop("off");
    if ( !wasPaused ) this.start();
    else this._setState("paused");
  }

  /* -------------------------------------------- */
  /*  Frames                                      */
  /* -------------------------------------------- */

  _attachTicker() {
    this._detachTicker();
    const ticker = canvas.app.ticker;
    // UTILITY runs after Foundry rendered the frame in the same task, so the canvas still holds the picture
    const priority = globalThis.PIXI?.UPDATE_PRIORITY?.UTILITY ?? -50;
    ticker.add(this._onTick, this, priority);
    this._ticker = ticker;
    this._frames = 0;
    this._secondStart = performance.now();
    this._settleUntil = this._secondStart + SETTLE_MS;
  }

  _detachTicker() {
    try {
      this._ticker?.remove(this._onTick, this);
    } catch(err) {
      console.warn(`${MODULE_ID} | Could not remove the ticker`, err);
    }
    this._ticker = null;
  }

  /** The ticker call: measure the frame rate, rotate the recorders, copy a frame. */
  _onTick() {
    const now = performance.now();
    this._frames++;
    if ( (now - this._secondStart) >= 1000 ) {
      this.stats.fps = (this._frames * 1000) / (now - this._secondStart);
      this._frames = 0;
      this._secondStart = now;
      if ( !document.hidden && (now > this._settleUntil) && canvas.ready ) {
        if ( this.guard.sample(now, this.stats.fps) === "pause" ) {
          this.stop("slow");
          this.onState("slow", {fps: this.stats.fps});
          this._watchForResume();
          return;
        }
      }
    }
    if ( !canvas.ready || document.hidden ) return;
    if ( (now - this._lastCopy) < ((1000 / this.fps) - 2) ) return;
    this._lastCopy = now;
    this._rotate(now);
    this._copy(now);
  }

  /** While the guard paused the recorder no ticker runs, so a timer asks when to try again. */
  _watchForResume() {
    const wait = Math.max(1000, (this.guard.pausedUntil ?? 0) - performance.now());
    clearTimeout(this._resumeTimer);
    this._resumeTimer = setTimeout(() => {
      if ( this.state !== "slow" ) return;
      this.guard.sample(performance.now() + 1, 99);
      this.state = "off";
      this.start(true);
      this.onState("resumed");
    }, wait + 50);
  }

  /** Start and restart the recorders on schedule. */
  _rotate(now) {
    const plan = planRotation(this.slots, now, this._seconds);
    plan.forEach((action, index) => {
      if ( !action ) return;
      const slot = this.slots[index];
      if ( action === "restart" ) {
        this._stopSlot(slot);
        this.stats.restarts++;
      }
      this._startSlot(slot, now);
    });
  }

  /** Copy the canvas into the small canvas and hand the frame to the recorders. */
  _copy(now) {
    const source = sourceCanvas();
    if ( !source || !this._context || !(source.width > 0) ) return;
    if ( this._aspectTimer === null || this._aspectTimer === undefined ) this._checkAspect(source);
    const began = performance.now();
    const {x, y, width, height} = containRect(source.width, source.height, this.target.width, this.target.height);
    this._context.fillRect(0, 0, this.target.width, this.target.height);
    try {
      this._context.drawImage(source, x, y, width, height);
    } catch(err) {
      console.warn(`${MODULE_ID} | Could not copy the canvas`, err);
      return;
    }
    for ( const slot of this.slots ) slot.track?.requestFrame?.();
    const spent = performance.now() - began;
    this.stats.copies++;
    this.stats.totalMs += spent;
    this.stats.maxMs = Math.max(this.stats.maxMs, spent);
  }

  /** A changed window shape restarts the recording at the new aspect, after the user stopped resizing. */
  _checkAspect(source) {
    if ( !aspectChanged(this.target, source.width, source.height) ) return;
    this._aspectTimer = setTimeout(() => {
      this._aspectTimer = null;
      const current = sourceCanvas();
      if ( this.recording && current && aspectChanged(this.target, current.width, current.height) ) this.restart();
    }, 1500);
  }

  /* -------------------------------------------- */
  /*  Recorders                                   */
  /* -------------------------------------------- */

  _startSlot(slot, now) {
    try {
      slot.chunks = [];
      slot.stream = this._buffer.captureStream(0);
      slot.track = slot.stream.getVideoTracks()[0];
      const bitrate = bitrateFor(this.target.width, this.target.height, this.fps);
      const recorder = new MediaRecorder(slot.stream, {mimeType: this.mime, videoBitsPerSecond: bitrate});
      recorder.ondataavailable = event => {
        if ( event.data?.size ) slot.chunks.push(event.data);
      };
      recorder.onerror = event => {
        console.warn(`${MODULE_ID} | The recorder failed`, event?.error ?? event);
        this.onState("error", {error: String(event?.error?.message ?? event?.error ?? "")});
      };
      recorder.start(500);
      slot.recorder = recorder;
      slot.startedAt = now;
    } catch(err) {
      console.warn(`${MODULE_ID} | Could not start a recorder`, err);
      slot.startedAt = null;
      slot.notBefore = now + 30_000;
      this.onState("error", {error: String(err?.message ?? err)});
    }
  }

  _stopSlot(slot) {
    try {
      if ( slot.recorder && (slot.recorder.state !== "inactive") ) {
        slot.recorder.ondataavailable = null;
        slot.recorder.stop();
      }
      slot.stream?.getTracks().forEach(track => track.stop());
    } catch(err) {
      console.warn(`${MODULE_ID} | Could not stop a recorder`, err);
    }
    Object.assign(slot, {recorder: null, stream: null, track: null, chunks: [], startedAt: null,
      notBefore: performance.now() + 100});
  }

  /* -------------------------------------------- */
  /*  Clips                                       */
  /* -------------------------------------------- */

  /**
   * Take the clip: everything the longest running recorder holds. The buffer keeps recording.
   * @returns {Promise<{blob: Blob, mime: string, durationMs: number, width: number, height: number}|null>}
   */
  async capture() {
    const index = pickOldest(this.slots);
    if ( (index < 0) || !this.recording ) return null;
    const slot = this.slots[index];
    if ( !slot.recorder || (slot.recorder.state !== "recording") ) return null;
    const startedAt = slot.startedAt;
    await new Promise(resolve => {
      const done = () => resolve();
      slot.recorder.addEventListener("dataavailable", done, {once: true});
      slot.recorder.requestData();
      setTimeout(done, 1500);
    });
    const durationMs = performance.now() - startedAt;
    if ( !slot.chunks.length ) return null;
    let blob = new Blob(slot.chunks, {type: this.mime.split(";")[0]});
    if ( /webm/.test(this.mime) ) {
      const bytes = injectDuration(new Uint8Array(await blob.arrayBuffer()), durationMs);
      blob = new Blob([bytes], {type: "video/webm"});
    }
    return {blob, mime: blob.type, durationMs, width: this.target.width, height: this.target.height};
  }

  /**
   * What the recorder is doing, for the debug file, the self test and the live tests.
   * @returns {object}
   */
  describe() {
    const copies = this.stats.copies;
    return {
      state: this.state,
      mime: this.mime,
      size: this.target ? `${this.target.width}x${this.target.height}` : null,
      fps: this.fps ?? null,
      seconds: this._seconds,
      bufferedSeconds: Math.round(this.bufferedSeconds * 10) / 10,
      copies,
      avgCopyMs: copies ? Math.round((this.stats.totalMs / copies) * 1000) / 1000 : null,
      maxCopyMs: Math.round(this.stats.maxMs * 1000) / 1000,
      canvasFps: Math.round(this.stats.fps * 10) / 10,
      restarts: this.stats.restarts
    };
  }

  _setState(state) {
    if ( this.state === state ) return;
    this.state = state;
    this.onState(state);
  }
}
