/**
 * Sample windows (api.samples, contract in samples.mjs): the clip cards of the chat, the question before a private clip
 * is shown, the larger view and the recorder states, with a short made-up clip (a few frames drawn on a canvas in
 * memory). Nothing here records the map, saves a file or posts a message.
 */

import {ClipViewer} from "./chat.mjs";
import {MODULE_ID, esc, t} from "./config.mjs";
import {messageContent} from "./clips.mjs";
import {supportedMime} from "./recorder.mjs";
import {SAMPLE_SIZE, sampleClips, sampleFrame, sampleStates} from "./sample-data.mjs";
import {markSample, openSampleChat, openSampleHtml, sampleBlocked, sampleId} from "./samples.mjs";
import {tipListHtml} from "./tips.mjs";
import {injectDuration} from "./webm.mjs";

/** @type {Promise<{url: string, poster: string}>|null} */
let clipPromise = null;

/** Draw one frame of the made-up clip. */
function drawFrame(ctx, index, count) {
  const {width, height} = SAMPLE_SIZE;
  const frame = sampleFrame(index, count);
  ctx.fillStyle = "#2d3b2f";
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = "rgba(255,255,255,0.15)";
  ctx.lineWidth = 1;
  for ( let x = 0; x <= width; x += 40 ) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for ( let y = 0; y <= height; y += 40 ) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  for ( const token of frame.tokens ) {
    ctx.fillStyle = token.color;
    ctx.beginPath();
    ctx.arc(token.x * width, token.y * height, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#f4ead2";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  if ( frame.flash > 0 ) {
    ctx.strokeStyle = `rgba(255,220,120,${1 - frame.flash})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0.75 * width, 0.4 * height, 18 + (30 * frame.flash), 0, Math.PI * 2);
    ctx.stroke();
  }
}

/**
 * The made-up clip: a poster picture and, where the browser can record, a short video from a canvas in memory.
 * Built once and kept; never uploaded.
 * @returns {Promise<{url: string, poster: string}>}
 */
function sampleClip() {
  clipPromise ??= (async () => {
    const canvas = document.createElement("canvas");
    canvas.width = SAMPLE_SIZE.width;
    canvas.height = SAMPLE_SIZE.height;
    const ctx = canvas.getContext("2d");
    drawFrame(ctx, 15, 16);
    const poster = canvas.toDataURL("image/jpeg", 0.8);
    let url = "";
    const mime = supportedMime();
    try {
      if ( mime && canvas.captureStream ) {
        const recorder = new MediaRecorder(canvas.captureStream(10), {mimeType: mime});
        const parts = [];
        recorder.ondataavailable = event => event.data?.size && parts.push(event.data);
        const done = new Promise(resolve => { recorder.onstop = resolve; });
        recorder.start();
        const count = 16;
        for ( let index = 0; index < count; index++ ) {
          drawFrame(ctx, index, count);
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        recorder.stop();
        await done;
        let blob = new Blob(parts, {type: mime});
        if ( /webm/.test(mime) ) {
          const bytes = injectDuration(new Uint8Array(await blob.arrayBuffer()), count * 100);
          blob = new Blob([bytes], {type: mime});
        }
        url = URL.createObjectURL(blob);
      }
    } catch(err) {
      console.warn(`${MODULE_ID} | The sample clip could not be recorded, the poster picture stays`, err);
    }
    return {url, poster};
  })();
  return clipPromise;
}

/** The message content of a clip card, with the made-up clip. */
async function clipContent(sample) {
  const media = await sampleClip();
  const html = messageContent({path: media.url || "sample.webm", seconds: sample.seconds, kind: sample.kind, ...SAMPLE_SIZE});
  return html.replace("<video ", `<video poster="${esc(media.poster)}" `);
}

/** A larger view of the made-up clip: the real window with a sample clip, the download blocked. */
async function openViewer() {
  const media = await sampleClip();
  const id = sampleId(MODULE_ID, "viewer");
  const open = foundry.applications.instances.get(id);
  if ( open ) await open.close({animate: false}).catch(() => {});
  class SampleViewer extends ClipViewer {
    async _onFirstRender(context, options) {
      await super._onFirstRender?.(context, options);
      this.element.addEventListener("click", event => {
        if ( !event.target.closest?.("a.sir-action") ) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        sampleBlocked();
      }, true);
    }
  }
  const viewer = markSample(new SampleViewer({id}));
  viewer.clipPath = media.url || media.poster;
  viewer.clipTitle = `${t("SIR.Clip.manual")} · ${t("SIR.Clip.length", {seconds: 8})}`;
  await viewer.render({force: true});
  return viewer;
}

/** The question before a private clip is shown to everyone, as the dialog words it. */
function questionHtml(textKey) {
  return () => `<div class="sir-app" data-sir-theme="signature" style="padding:6px">
    <p><strong>${esc(t("SIR.Share.title"))}</strong></p>
    <p>${esc(t(textKey))}</p>
    <div style="display:flex;gap:8px;justify-content:flex-end">
      <button type="button">${esc(t("SIR.Share.no"))}</button>
      <button type="button"><i class="fa-solid fa-share-nodes"></i> ${esc(t("SIR.Share.yes"))}</button>
    </div></div>`;
}

/** The recorder states: the two tools as they look and what a click on the clapperboard says. */
function statesHtml() {
  const button = (icon, label, on = false) => `<span title="${esc(label)}" aria-label="${esc(label)}" style="display:inline-flex;`
    + "align-items:center;justify-content:center;width:34px;height:34px;border-radius:6px;border:1px solid rgba(127,127,127,0.5);"
    + `background:${on ? "#9c3b22" : "rgba(0,0,0,0.55)"};color:#fffaf0"><i class="fa-solid ${icon}"></i></span>`;
  const rows = sampleStates().map(state => `<tr>
      <td style="padding:6px 8px;white-space:nowrap">${button("fa-clapperboard", t("SIR.Control.save"))} ${button("fa-circle-dot", t("SIR.Control.record"), state.active)}</td>
      <td style="padding:6px 8px"><strong>${esc(t(`SIR.Sample.State.${state.id}`))}</strong><br>${esc(t(state.notice, state.data))}</td>
    </tr>`).join("");
  return `<div class="sir-app" data-sir-theme="signature" style="padding:4px"><table style="width:100%;border-collapse:collapse"><tbody>${rows}</tbody></table></div>`;
}

/**
 * The sample windows of the module (api.samples).
 * @returns {{id: string, label: string, group: string, open: () => Promise<Application>}[]}
 */
export function sampleWindows() {
  const cards = t("SIR.Sample.groupCards");
  const windows = t("SIR.Sample.groupWindows");
  const me = game.user.id;
  const chat = sample => {
    const label = t(`SIR.Sample.clip.${sample.id}`);
    return {
      id: `clip-${sample.id}`,
      label,
      group: cards,
      open: () => openSampleChat({
        moduleId: MODULE_ID,
        id: `clip-${sample.id}`,
        title: label,
        content: () => clipContent(sample),
        whisper: sample.private ? [me] : [],
        flags: {[MODULE_ID]: {clip: {path: "sample.webm", seconds: sample.seconds, kind: sample.kind, userId: me, at: Date.now(),
          ...SAMPLE_SIZE}}},
        width: 380
      })
    };
  };
  const html = (id, label, title, body, width) => ({id, label, group: windows,
    open: () => openSampleHtml({moduleId: MODULE_ID, id, title, body, width})});
  return [
    ...sampleClips().map(chat),
    html("share-gm", t("SIR.Sample.shareGm"), t("SIR.Share.title"), questionHtml("SIR.Share.text"), 420),
    html("share-player", t("SIR.Sample.sharePlayer"), t("SIR.Share.title"), questionHtml("SIR.Share.textPlayer"), 420),
    {id: "viewer", label: t("SIR.Sample.viewer"), group: windows, open: openViewer},
    html("states", t("SIR.Sample.states"), t("SIR.Sample.states"), statesHtml, 460),
    html("tips", t("SIR.Sample.tips"), t("SIR.Sample.tips"), () => tipListHtml(MODULE_ID), 560)
  ];
}
