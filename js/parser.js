const BRANCH_MARKER_PATTERN = /^([\s│|]*)(?:├──|└──|\|--|\\--|`--)\s*(.*)$/;
const BULLET_PATTERN = /^(?:[-*+]|\d+\.)\s+/;
const WINDOWS_PATH_PATTERN = /^\s*["']?(?:[A-Za-z]:[\\/]|\\\\)/;

const FILE_ICONS_BY_EXTENSION = {
  js: "📜", jsx: "📜", ts: "📜", tsx: "📜", json: "🧾", md: "📝", txt: "📝",
  html: "🌐", css: "🎨", png: "🖼️", jpg: "🖼️", jpeg: "🖼️", gif: "🖼️", svg: "🖼️", ico: "🖼️"
};

export function getIndentUnit(indentSize) {
  if (indentSize === "tab") return "\t";
  return " ".repeat(Number(indentSize));
}

function getSpacesPerLevel(indentSize) {
  return indentSize === "tab" ? 4 : Number(indentSize);
}

function measureIndentLevel(leadingWhitespace, spacesPerLevel) {
  const tabCount = (leadingWhitespace.match(/\t/g) || []).length;
  const spaceCount = (leadingWhitespace.match(/ /g) || []).length;
  return tabCount + Math.floor(spaceCount / spacesPerLevel);
}

function parseLine(rawLine, options) {
  const branchMatch = rawLine.match(BRANCH_MARKER_PATTERN);
  let level;
  let name;

  if (branchMatch) {
    level = Math.floor(branchMatch[1].length / 4);
    name = branchMatch[2];
  } else {
    const leadingWhitespace = rawLine.match(/^[\t ]*/)[0];
    level = measureIndentLevel(leadingWhitespace, getSpacesPerLevel(options.indentSize));
    name = rawLine.slice(leadingWhitespace.length);
  }

  if (options.stripBullets) name = name.replace(BULLET_PATTERN, "");
  name = name.trim();
  if (!name) return null;

  const hasTypedSlash = name.length > 1 && name.endsWith("/");
  return { level, name: name.replace(/\/+$/, "") || name, hasTypedSlash, children: [] };
}

export function buildTree(text, options) {
  const topLevelNodes = [];
  const ancestorStack = [];

  text.split("\n").forEach(function (rawLine) {
    const node = parseLine(rawLine.replace(/\r$/, ""), options);
    if (!node) return;

    const level = Math.min(node.level, ancestorStack.length);
    ancestorStack.length = level;
    const siblings = level === 0 ? topLevelNodes : ancestorStack[level - 1].children;
    siblings.push(node);
    ancestorStack.push(node);
  });

  return topLevelNodes;
}

function isFolderNode(node) {
  return node.children.length > 0 || node.hasTypedSlash;
}

function createPlaceholderNode() {
  return { name: "…", hasTypedSlash: false, isPlaceholder: true, children: [] };
}

export function looksLikeWindowsPaths(text) {
  const filledLines = text.split("\n").filter(function (line) { return line.trim() !== ""; });
  return filledLines.length > 0 && filledLines.every(function (line) { return WINDOWS_PATH_PATTERN.test(line); });
}

export function buildTreeFromPaths(text) {
  const topLevelNodes = [];

  text.split("\n").forEach(function (rawLine) {
    const cleanedPath = rawLine.trim().replace(/^["']+|["']+$/g, "").replace(/\\/g, "/").replace(/^\.\//, "");
    const segments = cleanedPath.split("/").filter(Boolean);
    let siblings = topLevelNodes;

    segments.forEach(function (segment, position) {
      let node = siblings.find(function (candidate) { return candidate.name === segment; });
      if (!node) {
        node = { name: segment, hasTypedSlash: false, children: [] };
        siblings.push(node);
      }
      if (position === segments.length - 1 && cleanedPath.endsWith("/")) node.hasTypedSlash = true;
      siblings = node.children;
    });
  });

  return topLevelNodes;
}

export function sortNodes(nodes, sortMode) {
  if (sortMode === "none") return;
  nodes.sort(function (first, second) {
    if (sortMode === "foldersFirst" && isFolderNode(first) !== isFolderNode(second)) {
      return isFolderNode(first) ? -1 : 1;
    }
    return first.name.localeCompare(second.name, undefined, { numeric: true, sensitivity: "base" });
  });
  nodes.forEach(function (node) { sortNodes(node.children, sortMode); });
}

export function limitDepth(nodes, maxDepth, depth) {
  if (maxDepth === 0) return nodes;
  return nodes.map(function (node) {
    if (node.children.length === 0) return node;
    const children = depth >= maxDepth ? [createPlaceholderNode()] : limitDepth(node.children, maxDepth, depth + 1);
    return Object.assign({}, node, { children });
  });
}

function pickIcon(node, iconMode) {
  if (iconMode === "none" || node.isPlaceholder) return "";
  if (isFolderNode(node)) return "📁 ";
  if (iconMode === "emoji") return "📄 ";
  const extension = node.name.includes(".") ? node.name.split(".").pop().toLowerCase() : "";
  return (FILE_ICONS_BY_EXTENSION[extension] || "📄") + " ";
}

function formatLabel(node, nodePath, options) {
  if (node.isPlaceholder) return node.name;
  const baseLabel = options.fullPath ? nodePath : node.name;
  const showSlash = node.hasTypedSlash || (options.trailingSlash && node.children.length > 0);
  return pickIcon(node, options.iconMode) + baseLabel + (showSlash ? options.pathSeparator : "");
}

export function decorateTree(nodes, parentPath, options) {
  return nodes.map(function (node) {
    const nodePath = parentPath ? parentPath + options.pathSeparator + node.name : node.name;
    return { label: formatLabel(node, nodePath, options), children: decorateTree(node.children, nodePath, options) };
  });
}
