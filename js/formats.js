import { buildTree, buildTreeFromPaths, looksLikeWindowsPaths, sortNodes, limitDepth, decorateTree, getIndentUnit } from "./parser.js";

const BRANCH_TOKENS = {
  unicode: { middle: "├── ", last: "└── ", vertical: "│   ", blank: "    " },
  ascii: { middle: "|-- ", last: "\\-- ", vertical: "|   ", blank: "    " },
  simple: { middle: "", last: "", vertical: "  ", blank: "  " }
};

export const OUTPUT_EXTENSIONS = { tree: "txt", markdown: "md", json: "json", html: "html", mermaid: "txt", indented: "txt" };

function renderNodes(nodes, linePrefix, tokens, outputLines) {
  nodes.forEach(function (node, position) {
    const isLast = position === nodes.length - 1;
    outputLines.push(linePrefix + (isLast ? tokens.last : tokens.middle) + node.label);
    renderNodes(node.children, linePrefix + (isLast ? tokens.blank : tokens.vertical), tokens, outputLines);
  });
}

function renderTreeText(labeledTree, options) {
  const tokens = BRANCH_TOKENS[options.branchStyle];
  const childIndent = options.branchStyle === "simple" ? tokens.blank : "";
  const outputLines = [];

  if (options.showRoot) {
    outputLines.push(options.rootLabel);
    renderNodes(labeledTree, childIndent, tokens, outputLines);
    return outputLines.join("\n");
  }

  labeledTree.forEach(function (node) {
    outputLines.push(node.label);
    renderNodes(node.children, childIndent, tokens, outputLines);
  });
  return outputLines.join("\n");
}

function renderIndentedText(nodes, depth, indentUnit, outputLines) {
  nodes.forEach(function (node) {
    outputLines.push(indentUnit.repeat(depth) + node.label);
    renderIndentedText(node.children, depth + 1, indentUnit, outputLines);
  });
}

function toJsonNode(node) {
  if (node.children.length === 0) return { name: node.label };
  return { name: node.label, children: node.children.map(toJsonNode) };
}

export function escapeHtml(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function renderHtmlList(nodes) {
  const items = nodes.map(function (node) {
    const nestedList = node.children.length > 0 ? "\n" + renderHtmlList(node.children) : "";
    return "<li>" + escapeHtml(node.label) + nestedList + "</li>";
  });
  return "<ul>\n" + items.join("\n") + "\n</ul>";
}

function addMermaidNodes(nodes, parentId, diagram) {
  nodes.forEach(function (node) {
    const nodeId = "n" + diagram.counter++;
    diagram.lines.push("  " + nodeId + '["' + node.label.replace(/"/g, "#quot;") + '"]');
    if (parentId) diagram.lines.push("  " + parentId + " --> " + nodeId);
    addMermaidNodes(node.children, nodeId, diagram);
  });
}

function renderMermaid(nodes) {
  const diagram = { counter: 0, lines: ["graph TD"] };
  addMermaidNodes(nodes, null, diagram);
  return diagram.lines.join("\n");
}

function formatOutput(labeledTree, options) {
  const displayNodes = options.showRoot ? [{ label: options.rootLabel, children: labeledTree }] : labeledTree;

  if (options.outputFormat === "markdown") return "```\n" + renderTreeText(labeledTree, options) + "\n```";
  if (options.outputFormat === "html") return renderHtmlList(displayNodes);
  if (options.outputFormat === "mermaid") return renderMermaid(displayNodes);
  if (options.outputFormat === "json") {
    const jsonNodes = displayNodes.map(toJsonNode);
    return JSON.stringify(options.showRoot ? jsonNodes[0] : jsonNodes, null, 2);
  }
  if (options.outputFormat === "indented") {
    const outputLines = [];
    renderIndentedText(displayNodes, 0, getIndentUnit(options.indentSize), outputLines);
    return outputLines.join("\n");
  }
  return renderTreeText(labeledTree, options);
}

function countNodes(nodes) {
  return nodes.reduce(function (total, node) {
    return total + 1 + countNodes(node.children);
  }, 0);
}

export function generateTree(text, options) {
  const usesPaths = options.inputMode === "paths" || looksLikeWindowsPaths(text);
  const pathSeparator = usesPaths && text.includes("\\") ? "\\" : "/";
  const resolvedOptions = Object.assign({}, options, { pathSeparator });
  const rawTree = usesPaths ? buildTreeFromPaths(text) : buildTree(text, resolvedOptions);
  if (rawTree.length === 0) return { output: "", nodeCount: 0, usesPaths };

  sortNodes(rawTree, resolvedOptions.sortMode);
  const visibleTree = limitDepth(rawTree, resolvedOptions.maxDepth, 1);
  const labeledTree = decorateTree(visibleTree, "", resolvedOptions);
  return { output: formatOutput(labeledTree, resolvedOptions), nodeCount: countNodes(rawTree), usesPaths };
}
