import { elements } from "./dom.js";
import { getIndentUnit } from "./parser.js";
import { generateTree } from "./formats.js";
import { getCheckedValue, readOptions, collectControlState, applyControlState } from "./options.js";
import { copyOutput, copyShareLink, enableDownloads, readSharedPayload } from "./export.js";

const EXAMPLE_TEXT = [
  "my-project",
  "  src",
  "    components",
  "      Button.jsx",
  "      Modal.jsx",
  "    utils",
  "      format.js",
  "    index.js",
  "  public",
  "    index.html",
  "    favicon.ico",
  "  package.json",
  "  README.md"
].join("\n");

const STORAGE_KEY = "treeline:v1";

function render() {
  elements.rootLabel.disabled = !elements.showRoot.checked;
  document.body.classList.toggle("dark", elements.darkMode.checked);
  const options = readOptions();
  const result = generateTree(elements.editor.value, options);
  const pathNote = result.usesPaths && options.inputMode !== "paths" ? " · paths detected" : "";
  elements.preview.textContent = result.output;
  elements.status.textContent = result.nodeCount + (result.nodeCount === 1 ? " node" : " nodes") + pathNote;
  updateOutputView(result.output, options.outputFormat);
  saveSession();
}

function replaceRange(start, end, replacement) {
  elements.editor.focus();
  elements.editor.setSelectionRange(start, end);
  const wasInserted = document.execCommand("insertText", false, replacement);
  if (wasInserted) return;
  elements.editor.setRangeText(replacement, start, end, "end");
  render();
}

function findLineStart(text, position) {
  return text.lastIndexOf("\n", position - 1) + 1;
}

function indentLine(line, indentUnit) {
  if (!line.trim()) return { text: line, delta: 0 };
  return { text: indentUnit + line, delta: indentUnit.length };
}

function outdentLine(line, indentUnit) {
  if (line.startsWith("\t")) return { text: line.slice(1), delta: -1 };
  const maximumRemoval = indentUnit === "\t" ? 4 : indentUnit.length;
  const leadingSpaces = line.match(/^ */)[0].length;
  const removal = Math.min(leadingSpaces, maximumRemoval);
  return { text: line.slice(removal), delta: -removal };
}

function transformSelectedLines(transformLine) {
  const { selectionStart, selectionEnd, value } = elements.editor;
  const blockStart = findLineStart(value, selectionStart);
  const endsOnLineBreak = selectionEnd > selectionStart && value[selectionEnd - 1] === "\n";
  const blockEnd = endsOnLineBreak ? selectionEnd - 1 : selectionEnd;
  const transformedLines = value.slice(blockStart, blockEnd).split("\n").map(transformLine);

  const replacement = transformedLines.map(function (line) { return line.text; }).join("\n");
  const totalDelta = transformedLines.reduce(function (sum, line) { return sum + line.delta; }, 0);
  const firstLineDelta = transformedLines[0].delta;

  replaceRange(blockStart, blockEnd, replacement);
  const newSelectionStart = Math.max(blockStart, selectionStart + firstLineDelta);
  elements.editor.setSelectionRange(newSelectionStart, Math.max(newSelectionStart, blockEnd + totalDelta));
}

function handleTabKey(event) {
  event.preventDefault();
  const indentUnit = getIndentUnit(getCheckedValue("indentSize"));
  const { selectionStart, selectionEnd } = elements.editor;
  const hasSelection = selectionStart !== selectionEnd;

  if (event.shiftKey) {
    transformSelectedLines(function (line) { return outdentLine(line, indentUnit); });
    return;
  }
  if (hasSelection) {
    transformSelectedLines(function (line) { return indentLine(line, indentUnit); });
    return;
  }
  replaceRange(selectionStart, selectionEnd, indentUnit);
}

function handleEnterKey(event) {
  const { selectionStart, selectionEnd, value } = elements.editor;
  const lineStart = findLineStart(value, selectionStart);
  const currentIndentation = value.slice(lineStart, selectionStart).match(/^[\t ]*/)[0];
  event.preventDefault();
  replaceRange(selectionStart, selectionEnd, "\n" + currentIndentation);
}

function moveSelectedLines(direction) {
  const { selectionStart, selectionEnd, value } = elements.editor;
  const blockStart = findLineStart(value, selectionStart);
  const endsOnLineBreak = selectionEnd > selectionStart && value[selectionEnd - 1] === "\n";
  const searchFrom = endsOnLineBreak ? selectionEnd - 1 : selectionEnd;
  const foundLineEnd = value.indexOf("\n", searchFrom);
  const blockEnd = foundLineEnd === -1 ? value.length : foundLineEnd;
  const block = value.slice(blockStart, blockEnd);

  if (direction < 0) {
    if (blockStart === 0) return;
    const previousStart = findLineStart(value, blockStart - 1);
    const previousLine = value.slice(previousStart, blockStart - 1);
    replaceRange(previousStart, blockEnd, block + "\n" + previousLine);
    const shift = -(previousLine.length + 1);
    elements.editor.setSelectionRange(selectionStart + shift, selectionEnd + shift);
    return;
  }

  if (blockEnd >= value.length) return;
  const foundNextEnd = value.indexOf("\n", blockEnd + 1);
  const nextEnd = foundNextEnd === -1 ? value.length : foundNextEnd;
  const nextLine = value.slice(blockEnd + 1, nextEnd);
  replaceRange(blockStart, nextEnd, nextLine + "\n" + block);
  const shift = nextLine.length + 1;
  elements.editor.setSelectionRange(selectionStart + shift, selectionEnd + shift);
}

function handleEditorKeydown(event) {
  const hasShortcutModifier = event.ctrlKey || event.metaKey;
  const hasModifier = hasShortcutModifier || event.altKey;
  const indentUnit = getIndentUnit(getCheckedValue("indentSize"));

  if (hasShortcutModifier && event.key === "]") {
    event.preventDefault();
    return transformSelectedLines(function (line) { return indentLine(line, indentUnit); });
  }
  if (hasShortcutModifier && event.key === "[") {
    event.preventDefault();
    return transformSelectedLines(function (line) { return outdentLine(line, indentUnit); });
  }
  if (event.altKey && !hasShortcutModifier && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
    event.preventDefault();
    return moveSelectedLines(event.key === "ArrowUp" ? -1 : 1);
  }
  if (event.key === "Tab" && !hasModifier) return handleTabKey(event);
  if (event.key === "Enter" && !hasModifier && !event.shiftKey && !event.isComposing) return handleEnterKey(event);
}

function setEditorText(text) {
  elements.editor.value = text;
  render();
  elements.editor.focus();
}

let isShowingMermaidCode = false;
let isMermaidReady = false;
let mermaidDarkApplied = null;
let diagramRenderCounter = 0;
let diagramTimerId = 0;

function prepareMermaid() {
  const isDark = document.body.classList.contains("dark");
  if (isMermaidReady && mermaidDarkApplied === isDark) return true;
  if (!window.mermaid) return false;
  window.mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: "base",
    flowchart: { htmlLabels: false },
    themeVariables: isDark ? {
      background: "#121212",
      primaryColor: "#27272a",
      primaryTextColor: "#fafafa",
      primaryBorderColor: "#3f3f46",
      lineColor: "#a1a1aa",
      fontFamily: "Inter, system-ui, sans-serif"
    } : {
      background: "#ffffff",
      primaryColor: "#f4f4f5",
      primaryTextColor: "#18181b",
      primaryBorderColor: "#d4d4d8",
      lineColor: "#71717a",
      fontFamily: "Inter, system-ui, sans-serif"
    }
  });
  isMermaidReady = true;
  mermaidDarkApplied = isDark;
  return true;
}

async function drawDiagram(source) {
  const renderId = ++diagramRenderCounter;
  if (!prepareMermaid()) {
    elements.diagram.textContent = "Loading diagram… (use Show code if it never appears)";
    return;
  }
  try {
    const rendered = await window.mermaid.render("treeDiagram" + renderId, source);
    if (renderId === diagramRenderCounter) elements.diagram.innerHTML = rendered.svg;
  } catch (error) {
    const leftover = document.getElementById("dtreeDiagram" + renderId);
    if (leftover) leftover.remove();
    if (renderId === diagramRenderCounter) elements.diagram.textContent = "Could not render this diagram. Use Show code.";
  }
}

function updateOutputView(output, outputFormat) {
  const isMermaid = outputFormat === "mermaid" && Boolean(output);
  const isDiagramVisible = isMermaid && !isShowingMermaidCode;
  elements.diagramToggle.hidden = !isMermaid;
  elements.diagramToggle.textContent = isShowingMermaidCode ? "Show diagram" : "Show code";
  elements.preview.hidden = isDiagramVisible;
  elements.diagram.hidden = !isDiagramVisible;
  window.clearTimeout(diagramTimerId);
  if (isDiagramVisible) diagramTimerId = window.setTimeout(function () { drawDiagram(output); }, 150);
}

function setMenuOpen(isOpen) {
  document.body.classList.toggle("menu-open", isOpen);
  elements.menuButton.setAttribute("aria-expanded", String(isOpen));
  if (isOpen) elements.closeMenuButton.focus();
  else elements.menuButton.focus();
}

function isViewMode() {
  return document.body.classList.contains("view-mode");
}

function saveSession() {
  if (isViewMode()) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ input: elements.editor.value, options: collectControlState() }));
  } catch (error) {
    return;
  }
}

function loadSession() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY));
    return saved && typeof saved.input === "string" ? saved : null;
  } catch (error) {
    return null;
  }
}

function enterViewMode() {
  document.body.classList.add("view-mode");
  elements.editCopyButton.hidden = false;
}

function leaveViewMode() {
  document.body.classList.remove("view-mode");
  elements.editCopyButton.hidden = true;
  try {
    window.history.replaceState(null, "", window.location.href.split("#")[0]);
  } catch (error) {
    elements.status.textContent += " · editing a copy";
  }
  saveSession();
}

elements.editor.addEventListener("keydown", handleEditorKeydown);
elements.editor.addEventListener("input", render);
document.querySelectorAll(".options input, .options select").forEach(function (control) {
  control.addEventListener("input", render);
  control.addEventListener("change", render);
});
elements.copyButton.addEventListener("click", copyOutput);
elements.menuButton.addEventListener("click", function () { setMenuOpen(true); });
elements.closeMenuButton.addEventListener("click", function () { setMenuOpen(false); });
elements.backdrop.addEventListener("click", function () { setMenuOpen(false); });
elements.diagramToggle.addEventListener("click", function () {
  isShowingMermaidCode = !isShowingMermaidCode;
  render();
});
document.addEventListener("keydown", function (event) {
  if (event.key === "Escape" && document.body.classList.contains("menu-open")) setMenuOpen(false);
  if (event.key === "Escape" && elements.exportMenu.open) {
    elements.exportMenu.open = false;
    elements.exportMenu.querySelector("summary").focus();
  }
});
document.addEventListener("click", function (event) {
  if (elements.exportMenu.open && !elements.exportMenu.contains(event.target)) elements.exportMenu.open = false;
});
window.addEventListener("load", render);
elements.shareButton.addEventListener("click", copyShareLink);
elements.editCopyButton.addEventListener("click", leaveViewMode);
elements.clearButton.addEventListener("click", function () { setEditorText(""); });
elements.exampleButton.addEventListener("click", function () { setEditorText(EXAMPLE_TEXT); });
elements.aboutButton.addEventListener("click", function () { elements.aboutDialog.showModal(); });
elements.closeAboutButton.addEventListener("click", function () { elements.aboutDialog.close(); });

const sharedPayload = readSharedPayload();
const savedSession = sharedPayload ? null : loadSession();
const startingPayload = sharedPayload || savedSession;
elements.editor.value = startingPayload ? startingPayload.input : EXAMPLE_TEXT;
if (startingPayload && startingPayload.options) applyControlState(startingPayload.options);
if (sharedPayload) enterViewMode();
render();
enableDownloads();
