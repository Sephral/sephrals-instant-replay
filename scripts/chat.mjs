/**
 * The clip in the chat: buttons for slow motion, a larger view, the download and (for the GM) sharing, and the window
 * with the large player.
 */

import {MODULE_ID, addSettingsGear, esc, setting, t} from "./config.mjs";
import {tipUsed, renderTip} from "./tips.mjs";
import {countFeature} from "./usage.mjs";

/** The playback speeds of the buttons. */
export const SPEEDS = [1, 0.5, 0.25];

/**
 * Some players cannot seek a recording without a duration: asking for a time far beyond the end makes the browser
 * compute the real length. Clips of this module carry their length, this only helps clips from elsewhere.
 * @param {HTMLVideoElement} video
 */
export function fixDuration(video) {
  const fix = () => {
    if ( video.duration !== Infinity ) return;
    const reset = () => {
      video.removeEventListener("timeupdate", reset);
      video.currentTime = 0;
    };
    video.addEventListener("timeupdate", reset);
    video.currentTime = 1e101;
  };
  if ( video.readyState >= 1 ) fix();
  else video.addEventListener("loadedmetadata", fix, {once: true});
}

/**
 * The file name for the download button, from the path of the clip.
 * @param {string} path
 * @returns {string}
 */
function downloadName(path) {
  return decodeURIComponent(String(path).split("/").pop() || "replay.webm");
}

/**
 * A speed button row for a video.
 * @param {HTMLVideoElement} video
 * @returns {HTMLElement}
 */
function speedRow(video) {
  const row = document.createElement("div");
  row.className = "sir-speeds";
  for ( const speed of SPEEDS ) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "sir-speed";
    button.dataset.speed = String(speed);
    button.textContent = speed === 1 ? t("SIR.Clip.normal") : `${speed}x`;
    button.dataset.tooltip = speed === 1 ? t("SIR.Clip.normalTip") : t("SIR.Clip.slowTip", {speed: `${speed}x`});
    button.addEventListener("click", event => {
      event.preventDefault();
      video.playbackRate = speed;
      if ( video.paused ) video.play().catch(() => {});
      for ( const other of row.querySelectorAll(".sir-speed") ) other.classList.toggle("active", other === button);
      if ( speed !== 1 ) tipUsed(MODULE_ID, "slowMotion");
    });
    if ( speed === 1 ) button.classList.add("active");
    row.append(button);
  }
  return row;
}

/**
 * Hook "renderChatMessageHTML": add the buttons to a clip message.
 * @param {ChatMessage} message
 * @param {HTMLElement} html
 */
export function onRenderChatMessage(message, html) {
  const clip = message.flags?.[MODULE_ID]?.clip;
  const root = html?.querySelector?.(".sir-clip");
  if ( !clip || !root || root.querySelector(".sir-tools") ) return;
  const video = root.querySelector("video");
  if ( video ) {
    fixDuration(video);
    video.muted = true;
  }
  const tools = document.createElement("div");
  tools.className = "sir-tools";
  if ( video ) tools.append(speedRow(video));
  const actions = document.createElement("div");
  actions.className = "sir-actions";
  const enlarge = actionButton("fa-expand", t("SIR.Clip.enlarge"), () => ClipViewer.show(clip.path, {title: root.querySelector(".sir-caption")?.textContent}));
  const download = document.createElement("a");
  download.className = "sir-action";
  download.href = clip.path;
  download.download = downloadName(clip.path);
  download.dataset.tooltip = t("SIR.Clip.download");
  download.setAttribute("aria-label", t("SIR.Clip.download"));
  download.addEventListener("click", () => tipUsed(MODULE_ID, "download"));
  download.innerHTML = '<i class="fa-solid fa-download"></i>';
  actions.append(enlarge, download);
  if ( game.user.isGM && message.whisper?.length ) {
    actions.append(actionButton("fa-share-nodes", t("SIR.Clip.share"), () => shareClip(message)));
  }
  tools.append(actions);
  root.append(tools);
}

/**
 * A small icon button.
 * @param {string} icon
 * @param {string} label
 * @param {Function} onClick
 * @returns {HTMLButtonElement}
 */
function actionButton(icon, label, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "sir-action";
  button.dataset.tooltip = label;
  button.setAttribute("aria-label", label);
  button.innerHTML = `<i class="fa-solid ${icon}"></i>`;
  button.addEventListener("click", event => {
    event.preventDefault();
    onClick();
  });
  return button;
}

/**
 * The GM shares a private clip with everyone, after a warning: it shows the GM's own screen.
 * @param {ChatMessage} message
 */
async function shareClip(message) {
  const yes = await foundry.applications.api.DialogV2.confirm({
    window: {title: t("SIR.Share.title")},
    content: `<p>${esc(t(isGmClip(message) ? "SIR.Share.text" : "SIR.Share.textPlayer"))}</p>`,
    yes: {label: t("SIR.Share.yes")},
    no: {label: t("SIR.Share.no")}
  });
  if ( !yes ) return;
  await message.update({whisper: []});
  tipUsed(MODULE_ID, "clipShared");
}

/**
 * Was the clip made by a GM?
 * @param {ChatMessage} message
 * @returns {boolean}
 */
function isGmClip(message) {
  return !!game.users.get(message.flags?.[MODULE_ID]?.clip?.userId)?.isGM;
}

/**
 * The window with a clip in a larger size.
 */
export class ClipViewer extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "sir-viewer",
    classes: ["sir-app", "sir-viewer"],
    position: {width: 720, height: "auto"},
    window: {title: "SIR.Viewer.title", resizable: true, icon: "fa-solid fa-film"}
  };

  /**
   * Open the viewer for a clip.
   * @param {string} path
   * @param {object} [options]
   * @param {string} [options.title]
   * @returns {Promise<ClipViewer>}
   */
  static async show(path, {title = ""} = {}) {
    const viewer = new this({id: `sir-viewer-${foundry.utils.randomID(4)}`});
    viewer.clipPath = path;
    viewer.clipTitle = title;
    await viewer.render({force: true});
    return viewer;
  }

  /** @override */
  async _prepareContext() {
    return {path: this.clipPath, title: this.clipTitle};
  }

  /** @override */
  async _renderHTML(context) {
    const wrap = document.createElement("div");
    wrap.className = "sir-viewer-body";
    wrap.innerHTML = `<video class="sir-video sir-video-large" src="${esc(context.path)}" controls autoplay loop muted playsinline></video>`
      + (context.title ? `<div class="sir-caption">${esc(context.title)}</div>` : "");
    const video = wrap.querySelector("video");
    fixDuration(video);
    const tools = document.createElement("div");
    tools.className = "sir-tools";
    tools.append(speedRow(video));
    const download = document.createElement("a");
    download.className = "sir-action";
    download.href = context.path;
    download.download = downloadName(context.path);
    download.dataset.tooltip = t("SIR.Clip.download");
    download.addEventListener("click", () => tipUsed(MODULE_ID, "download"));
    download.innerHTML = '<i class="fa-solid fa-download"></i>';
    const actions = document.createElement("div");
    actions.className = "sir-actions";
    actions.append(download);
    tools.append(actions);
    wrap.append(tools);
    return wrap;
  }

  /** @override */
  _replaceHTML(result, content) {
    content.replaceChildren(result);
  }

  /** @override */
  async _onRender(context, options) {
    await super._onRender?.(context, options);
    this.element.dataset.sirTheme = setting("theme");
    addSettingsGear(this.element);
    renderTip(this.element.querySelector(".window-content"), MODULE_ID, {app: this});
    if ( !options?.isFirstRender ) return;
    // The window is placed before the clip loaded: when the clip fills it, keep the whole window in the screen
    const fit = () => {
      this.setPosition({height: "auto"});
      const height = this.element.offsetHeight;
      this.setPosition({top: Math.max(8, Math.round((window.innerHeight - height) / 2))});
    };
    const video = this.element.querySelector("video");
    if ( !video ) return;
    if ( video.readyState >= 1 ) fit();
    else video.addEventListener("loadedmetadata", fit, {once: true});
  }
}
