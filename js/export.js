import { elements } from "./dom.js";
import { readOptions, collectControlState } from "./options.js";
import { escapeHtml, OUTPUT_EXTENSIONS } from "./formats.js";

const IMAGE_PADDING = 24;
const IMAGE_LINE_HEIGHT = 22;
const IMAGE_FONT = '14px "JetBrains Mono", "Fira Code", Consolas, monospace';

function showButtonFeedback(button, feedbackText) {
  if (!button.dataset.originalHtml) button.dataset.originalHtml = button.innerHTML;
  button.textContent = feedbackText;
  window.clearTimeout(Number(button.dataset.timerId));
  button.dataset.timerId = window.setTimeout(function () {
    button.innerHTML = button.dataset.originalHtml;
  }, 1500);
}

function copyWithFallback(text) {
  const scratchArea = document.createElement("textarea");
  scratchArea.value = text;
  scratchArea.style.cssText = "position:fixed;opacity:0;top:0;left:0;";
  document.body.appendChild(scratchArea);
  scratchArea.select();
  const wasCopied = document.execCommand("copy");
  scratchArea.remove();
  return wasCopied;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (error) {
    return copyWithFallback(text);
  }
}

export async function copyOutput() {
  const text = elements.preview.textContent;
  if (!text) return showButtonFeedback(elements.copyButton, "Nothing to copy");
  const wasCopied = await copyText(text);
  showButtonFeedback(elements.copyButton, wasCopied ? "Copied!" : "Copy failed");
}

export async function copyShareLink() {
  if (!elements.editor.value.trim()) return showButtonFeedback(elements.shareButton, "Nothing to share");
  const shareCode = encodeSharePayload({ input: elements.editor.value, options: collectControlState() });
  const wasCopied = await copyText(window.location.href.split("#")[0] + "#s=" + shareCode);
  showButtonFeedback(elements.shareButton, wasCopied ? "Link copied!" : "Copy failed");
}

function mimeTypeForFilename(filename) {
  if (filename.endsWith(".svg")) return "image/svg+xml";
  if (filename.endsWith(".png")) return "image/png";
  if (filename.endsWith(".json")) return "application/json";
  if (filename.endsWith(".html")) return "text/html";
  if (filename.endsWith(".md")) return "text/markdown";
  return "text/plain";
}

function saveThroughBrowser(filename, data) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mimeTypeForFilename(filename) });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(function () { URL.revokeObjectURL(objectUrl); }, 1000);
}

async function saveFile(downloads, button, filename, data) {
  if (!data) return showButtonFeedback(button, "Nothing to save");

  if (downloads) {
    try {
      await downloads.save({ filename, data });
      showButtonFeedback(button, "Saved!");
    } catch (error) {
      if (error && error.code === "declined") return;
      showButtonFeedback(button, "Save failed");
    }
    return;
  }

  try {
    saveThroughBrowser(filename, data);
    showButtonFeedback(button, "Saved!");
  } catch (error) {
    showButtonFeedback(button, "Save failed");
  }
}

function buildSvg(text) {
  const padding = 24;
  const lineHeight = 22;
  const characterWidth = 8.4;
  const lines = text.split("\n");
  const longestLine = Math.max.apply(null, lines.map(function (line) { return Array.from(line).length; }));
  const width = Math.ceil(longestLine * characterWidth + padding * 2);
  const height = lines.length * lineHeight + padding * 2;
  const textElements = lines.map(function (line, position) {
    const baseline = padding + (position + 1) * lineHeight - 6;
    return '<text x="' + padding + '" y="' + baseline + '" xml:space="preserve">' + escapeHtml(line) + "</text>";
  }).join("");
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '">' +
    '<rect width="100%" height="100%" fill="#121212"/>' +
    '<g font-family="JetBrains Mono, Fira Code, Consolas, monospace" font-size="14" fill="#fafafa">' + textElements + "</g></svg>";
}

function canvasToBlob(canvas) {
  return new Promise(function (resolve) { canvas.toBlob(resolve, "image/png"); });
}

function createImageCanvas(width, height) {
  const scale = Math.min(2, 16000 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const context = canvas.getContext("2d");
  context.scale(scale, scale);
  context.fillStyle = "#121212";
  context.fillRect(0, 0, width, height);
  return { canvas, context };
}

async function renderTextToPng(text) {
  if (document.fonts) await document.fonts.load(IMAGE_FONT).catch(function () {});
  const lines = text.split("\n");
  const measuringContext = document.createElement("canvas").getContext("2d");
  measuringContext.font = IMAGE_FONT;
  const longestWidth = Math.max.apply(null, lines.map(function (line) { return measuringContext.measureText(line).width; }));
  const width = Math.ceil(longestWidth + IMAGE_PADDING * 2);
  const height = lines.length * IMAGE_LINE_HEIGHT + IMAGE_PADDING * 2;
  const { canvas, context } = createImageCanvas(width, height);

  context.font = IMAGE_FONT;
  context.fillStyle = "#fafafa";
  lines.forEach(function (line, position) {
    context.fillText(line, IMAGE_PADDING, IMAGE_PADDING + (position + 1) * IMAGE_LINE_HEIGHT - 6);
  });
  return canvasToBlob(canvas);
}

function readDiagramSvg() {
  const svgElement = elements.diagram.querySelector("svg");
  if (!svgElement) return null;

  const viewBox = svgElement.viewBox.baseVal;
  const background = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  background.setAttribute("x", viewBox.x);
  background.setAttribute("y", viewBox.y);
  background.setAttribute("width", viewBox.width);
  background.setAttribute("height", viewBox.height);
  background.setAttribute("fill", "#121212");

  const clone = svgElement.cloneNode(true);
  clone.removeAttribute("style");
  clone.setAttribute("width", viewBox.width);
  clone.setAttribute("height", viewBox.height);
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.insertBefore(background, clone.firstChild);
  return { markup: new XMLSerializer().serializeToString(clone), width: viewBox.width, height: viewBox.height };
}

async function renderSvgMarkupToPng(diagramSvg) {
  const image = new Image();
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(diagramSvg.markup);
  await image.decode();
  const { canvas, context } = createImageCanvas(diagramSvg.width, diagramSvg.height);
  context.drawImage(image, 0, 0, diagramSvg.width, diagramSvg.height);
  return canvasToBlob(canvas);
}

async function buildImageData(imageFormat, text) {
  const diagramSvg = elements.diagram.hidden ? null : readDiagramSvg();
  if (imageFormat === "svg") return diagramSvg ? diagramSvg.markup : buildSvg(text);
  return diagramSvg ? renderSvgMarkupToPng(diagramSvg) : renderTextToPng(text);
}

async function exportImage(downloads) {
  const text = elements.preview.textContent;
  if (!text) return showButtonFeedback(elements.imageButton, "Nothing to export");

  const imageFormat = readOptions().imageFormat;
  let imageData;
  try {
    imageData = await buildImageData(imageFormat, text);
  } catch (error) {
    return showButtonFeedback(elements.imageButton, "Export failed");
  }
  saveFile(downloads, elements.imageButton, "tree." + imageFormat, imageData);
}

export async function enableDownloads() {
  let downloads = null;
  try {
    if (window.claude) downloads = await window.claude.use("downloads");
  } catch (error) {
    downloads = null;
  }
  elements.downloadButton.hidden = false;
  elements.imageButton.hidden = false;
  elements.downloadButton.addEventListener("click", function () {
    const filename = "tree." + OUTPUT_EXTENSIONS[readOptions().outputFormat];
    saveFile(downloads, elements.downloadButton, filename, elements.preview.textContent);
  });
  elements.imageButton.addEventListener("click", function () { exportImage(downloads); });
}

function encodeSharePayload(payload) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const binary = Array.from(bytes, function (byteValue) { return String.fromCharCode(byteValue); }).join("");
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function readSharedPayload() {
  const match = window.location.hash.match(/^#s=([\w-]+)$/);
  if (!match) return null;
  try {
    const base64 = match[1].replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
    const bytes = Uint8Array.from(binary, function (character) { return character.charCodeAt(0); });
    const payload = JSON.parse(new TextDecoder().decode(bytes));
    return typeof payload.input === "string" && payload.options ? payload : null;
  } catch (error) {
    return null;
  }
}
