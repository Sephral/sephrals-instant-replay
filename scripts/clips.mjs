/**
 * Saving a clip: store the file in the world's data folder, post the chat message with the player. A player who may not
 * upload files sends the clip to the active GM, who stores it and posts the message in the player's name.
 */

import {MODULE_ID, esc, setting, t} from "./config.mjs";
import {
  ChunkAssembler, MAX_CLIP_BYTES, clipFileName, clipRecipients, splitChunks, wholeSeconds
} from "./replay-logic.mjs";
import {trace} from "./debug.mjs";

/** The socket channel of the module. */
export const SOCKET = `module.${MODULE_ID}`;

/** The moment names a message carries. */
export const KINDS = ["manual", "crit", "fumble"];

/** Clips being received from players, by id. */
const incoming = new Map();

/** Open transfers one player may have at the same time. */
const MAX_OPEN_TRANSFERS = 2;

/** Count of clips named in the same second, so file names never clash. */
let counter = 0;

/* -------------------------------------------- */
/*  Storage                                     */
/* -------------------------------------------- */

/**
 * Is this The Forge?
 * @returns {boolean}
 */
function isForge() {
  // The Forge may declare ForgeVTT as a top-level class, which is global but not a globalThis property.
  return (typeof ForgeVTT !== "undefined") && (ForgeVTT?.usingTheForge === true);
}

/**
 * Where uploads go: the user data folder, or the Assets Library on The Forge.
 * @returns {string}
 */
export function storageSource() {
  return isForge() ? "forgevtt" : "data";
}

/**
 * The folder of the clips.
 * @returns {string}
 */
export function storageRoot() {
  return isForge() ? `${MODULE_ID}/${game.world.id}/clips` : `worlds/${game.world.id}/${MODULE_ID}/clips`;
}

/**
 * The FilePicker class.
 * @returns {typeof FilePicker}
 */
function filePicker() {
  return foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
}

/**
 * Create a folder and the folders above it.
 * @param {string} target
 * @returns {Promise<void>}
 */
export async function ensureDirectory(target) {
  const FP = filePicker();
  if ( storageSource() === "forgevtt" ) {
    try {
      await FP.createDirectory("forgevtt", target, {notify: false});
    } catch {
      // exists
    }
    return;
  }
  let current = "";
  for ( const segment of target.split("/").filter(Boolean) ) {
    current = current ? `${current}/${segment}` : segment;
    try {
      await FP.createDirectory("data", current, {notify: false});
    } catch(err) {
      const message = String(err?.message ?? err ?? "");
      if ( !/EEXIST|already exists|ErrorCreateDirExists/i.test(message) ) throw err;
    }
  }
}

/**
 * Upload a clip into the clip folder.
 * @param {Blob} blob
 * @param {string} name
 * @returns {Promise<string>}   The path of the stored file
 */
export async function uploadClip(blob, name) {
  const folder = storageRoot();
  // Only the GM may create folders in the world. Players upload into the folder the GM made at the start, and when it
  // is missing the upload fails and the clip goes over the GM instead.
  if ( game.user.isGM ) await ensureDirectory(folder);
  const file = new File([blob], name, {type: blob.type || "video/webm"});
  const response = await filePicker().upload(storageSource(), folder, file, {}, {notify: false});
  if ( !response?.path ) throw new Error("upload failed");
  return response.path;
}

/**
 * May this user store files?
 * @param {User} [user]
 * @returns {boolean}
 */
export function canUpload(user = game.user) {
  return !!user?.can?.("FILES_UPLOAD");
}

/* -------------------------------------------- */
/*  Chat message                                */
/* -------------------------------------------- */

/**
 * The caption of a clip message.
 * @param {object} clip   {kind, seconds}
 * @returns {string}
 */
export function captionFor(clip) {
  const what = clip.kind === "crit" ? t("SIR.Clip.crit") : clip.kind === "fumble" ? t("SIR.Clip.fumble") : t("SIR.Clip.manual");
  return `${what} · ${t("SIR.Clip.length", {seconds: clip.seconds})}`;
}

/**
 * The message content of a clip: a video that works without the module, plus the data the chat buttons read.
 * @param {object} clip
 * @returns {string}
 */
export function messageContent(clip) {
  const src = esc(clip.path);
  // The size reserves the room of the video before it loaded, so the chat scrolls to the right place
  const size = (clip.width > 0) && (clip.height > 0) ? ` width="${Math.round(clip.width)}" height="${Math.round(clip.height)}"` : "";
  return `<div class="sir-clip" data-sir-path="${src}"><video class="sir-video" src="${src}"${size} controls muted loop playsinline preload="metadata"></video>`
    + `<div class="sir-caption">${esc(captionFor(clip))}</div></div>`;
}

/**
 * Post the chat message of a stored clip.
 * @param {object} options
 * @param {string} options.path
 * @param {number} options.seconds
 * @param {string} options.kind
 * @param {string[]} options.whisper      Recipients, empty for a public message
 * @param {User} [options.user]           The player the clip belongs to (the GM posts it in their name)
 * @param {number} [options.width]        Picture size of the clip
 * @param {number} [options.height]
 * @returns {Promise<ChatMessage>}
 */
export async function postClip({path, seconds, kind, whisper, user = game.user, width = 0, height = 0}) {
  const clip = {path, seconds, kind, width, height};
  const data = {
    content: messageContent(clip),
    whisper,
    flags: {[MODULE_ID]: {clip: {...clip, userId: user.id, at: Date.now()}}}
  };
  if ( user.id !== game.user.id ) data.author = user.id;
  else data.speaker = ChatMessage.implementation.getSpeaker({user});
  return ChatMessage.implementation.create(data);
}

/* -------------------------------------------- */
/*  Saving                                      */
/* -------------------------------------------- */

/**
 * Turn a Blob into base64 text.
 * @param {Blob} blob
 * @returns {Promise<string>}
 */
async function toBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for ( let i = 0; i < bytes.length; i += 0x8000 ) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/**
 * Turn base64 text into a Blob.
 * @param {string} text
 * @param {string} type
 * @returns {Blob}
 */
function fromBase64(text, type) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for ( let i = 0; i < binary.length; i++ ) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], {type});
}

/**
 * Save the clip this device recorded and post it.
 * @param {ReplayRecorder} recorder
 * @param {object} [options]
 * @param {string} [options.kind="manual"]
 * @param {string[]} [options.rollWhisper]   Recipients of the roll behind an automatic clip
 * @returns {Promise<{ok: boolean, reason?: string, path?: string, bytes?: number, seconds?: number, message?: ChatMessage}>}
 */
export async function saveClip(recorder, {kind = "manual", rollWhisper = []} = {}) {
  const clip = await recorder.capture();
  if ( !clip ) {
    ui.notifications.warn(t("SIR.Notify.empty"));
    return {ok: false, reason: "empty"};
  }
  if ( clip.blob.size > MAX_CLIP_BYTES ) {
    ui.notifications.warn(t("SIR.Notify.tooBig"));
    return {ok: false, reason: "tooBig"};
  }
  const seconds = wholeSeconds(clip.durationMs);
  const whisper = clipRecipients({isGM: game.user.isGM, userId: game.user.id,
    gmIds: game.users.filter(u => u.isGM && u.active).map(u => u.id), playerClips: setting("playerClips"), rollWhisper});
  const name = clipFileName({date: new Date(), userName: game.user.name, mime: clip.mime, counter: counter++ % 100,
    token: foundry.utils.randomID(8)});
  try {
    if ( canUpload() ) {
      const path = await uploadClip(clip.blob, name);
      const message = await postClip({path, seconds, kind, whisper, width: clip.width, height: clip.height});
      trace.add("clip", {kind, bytes: clip.blob.size, seconds, via: "upload", whisper: whisper.length});
      ui.notifications.info(t("SIR.Notify.saved", {seconds}));
      return {ok: true, path, bytes: clip.blob.size, seconds, message};
    }
    if ( !game.users.activeGM ) {
      offerDownload(clip.blob, name);
      ui.notifications.warn(t("SIR.Notify.noGM"));
      return {ok: false, reason: "noGM"};
    }
    await sendToGM(clip, name, {seconds, kind, whisper, width: clip.width, height: clip.height});
    trace.add("clip", {kind, bytes: clip.blob.size, seconds, via: "relay", whisper: whisper.length});
    ui.notifications.info(t("SIR.Notify.sent", {seconds}));
    return {ok: true, bytes: clip.blob.size, seconds};
  } catch(err) {
    console.error(`${MODULE_ID} | Could not save the clip`, err);
    trace.add("clipError", {error: String(err?.message ?? err)});
    // A player whose own upload failed still has the way over the GM
    if ( !game.user.isGM && game.users.activeGM ) {
      try {
        await sendToGM(clip, name, {seconds, kind, whisper, width: clip.width, height: clip.height});
        ui.notifications.info(t("SIR.Notify.sent", {seconds}));
        return {ok: true, bytes: clip.blob.size, seconds, via: "relay"};
      } catch(relayError) {
        console.error(`${MODULE_ID} | The relay failed too`, relayError);
      }
    }
    offerDownload(clip.blob, name);
    ui.notifications.error(t("SIR.Notify.failed"));
    return {ok: false, reason: "failed"};
  }
}

/**
 * Hand the clip to the browser as a download, the way out when it cannot be stored.
 * @param {Blob} blob
 * @param {string} name
 */
export function offerDownload(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/* -------------------------------------------- */
/*  Relay: a player's clip to the GM            */
/* -------------------------------------------- */

/**
 * Send a clip to the active GM in pieces.
 * @param {{blob: Blob, mime: string}} clip
 * @param {string} name
 * @param {object} meta   {seconds, kind, whisper}
 */
async function sendToGM(clip, name, meta) {
  const id = foundry.utils.randomID();
  const pieces = splitChunks(await toBase64(clip.blob));
  // Only the active GM needs the pieces, so nobody else receives them
  const options = {recipients: [game.users.activeGM.id]};
  game.socket.emit(SOCKET, {type: "clip-start", id, name, mime: clip.mime, bytes: clip.blob.size, count: pieces.length, ...meta}, options);
  for ( let index = 0; index < pieces.length; index++ ) {
    game.socket.emit(SOCKET, {type: "clip-chunk", id, index, data: pieces[index]}, options);
    // Small pauses keep the socket from choking on a big clip
    if ( index % 4 === 3 ) await new Promise(resolve => setTimeout(resolve, 30));
  }
  game.socket.emit(SOCKET, {type: "clip-end", id}, options);
}

/**
 * The GM makes the clip folder once, so players without the right to browse can upload into it.
 */
export async function prepareFolder() {
  if ( !game.user.isGM || !canUpload() ) return;
  try {
    await ensureDirectory(storageRoot());
  } catch(err) {
    console.warn(`${MODULE_ID} | Could not create the clip folder`, err);
  }
}

/**
 * Handle a socket message. Only the active GM acts on clip transfers.
 * @param {object} message
 * @param {string} senderId
 */
export async function onSocketMessage(message, senderId) {
  if ( !message || (game.user.id !== game.users.activeGM?.id) ) return;
  const sender = game.users.get(senderId);
  if ( !sender || sender.isGM ) return;
  if ( message.type === "clip-start" ) {
    if ( setting("playerClips") === "off" ) return;
    // A sender may have two transfers open at once
    const open = [...incoming.keys()].filter(key => key.startsWith(`${senderId}:`)).length;
    if ( open >= MAX_OPEN_TRANSFERS ) return;
    const assembler = new ChunkAssembler({count: message.count, bytes: message.bytes});
    incoming.set(`${senderId}:${message.id}`, {assembler, message, started: Date.now()});
    // Forget an unfinished transfer
    setTimeout(() => incoming.delete(`${senderId}:${message.id}`), 120_000);
  }
  else if ( message.type === "clip-chunk" ) incoming.get(`${senderId}:${message.id}`)?.assembler.add(message.index, message.data);
  else if ( message.type === "clip-end" ) await finishTransfer(`${senderId}:${message.id}`, sender);
}

/**
 * Store a received clip and post its message in the player's name.
 * @param {string} key
 * @param {User} sender
 */
async function finishTransfer(key, sender) {
  const entry = incoming.get(key);
  incoming.delete(key);
  const text = entry?.assembler.text();
  if ( !text ) {
    trace.add("relayIncomplete", {user: sender.name});
    return;
  }
  try {
    const {message} = entry;
    const blob = fromBase64(text, /mp4/.test(message.mime) ? "video/mp4" : "video/webm");
    if ( blob.size > MAX_CLIP_BYTES ) return;
    const kind = KINDS.includes(message.kind) ? message.kind : "manual";
    const seconds = Math.min(60, Math.max(1, Math.round(Number(message.seconds) || 1)));
    const name = clipFileName({date: new Date(), userName: sender.name, mime: blob.type, counter: counter++ % 100,
      token: foundry.utils.randomID(8)});
    const path = await uploadClip(blob, name);
    // The GM decides who sees it, never the sender
    const gmIds = game.users.filter(u => u.isGM).map(u => u.id);
    // A sender can only name a private roll that includes themselves
    const named = (Array.isArray(message.whisper) ? message.whisper : []).filter(id => game.users.has(id));
    const rollWhisper = named.includes(sender.id) ? named : [];
    const whisper = clipRecipients({isGM: false, userId: sender.id, gmIds, playerClips: setting("playerClips"), rollWhisper});
    const dim = n => (Number.isFinite(Number(n)) && (Number(n) > 0) && (Number(n) <= 4000) ? Number(n) : 0);
    await postClip({path, seconds, kind, whisper, user: sender, width: dim(message.width), height: dim(message.height)});
    trace.add("relayed", {user: sender.name, bytes: blob.size});
  } catch(err) {
    console.error(`${MODULE_ID} | Could not store a clip of ${sender.name}`, err);
    trace.add("relayError", {error: String(err?.message ?? err)});
  }
}
