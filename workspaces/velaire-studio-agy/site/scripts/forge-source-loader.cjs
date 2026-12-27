const { basename, relative } = require("node:path");

const TAGGABLE_HTML_TAGS = new Set([
  "header",
  "footer",
  "main",
  "nav",
  "section",
  "article",
  "aside",
  "div",
  "figure",
  "figcaption",
  "form",
  "fieldset",
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "blockquote",
  "a",
  "button",
  "img",
  "picture",
  "span",
  "label",
  "details",
  "summary",
]);

function escapeAttr(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function toFallbackComponentName(relPath) {
  const base = basename(relPath).replace(/\.[^.]+$/, "");
  const parts = base.split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (parts.length === 0) return "Component";
  return parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join("");
}

function findEnclosingComponentName(ts, node, fallback) {
  let cur = node.parent;
  while (cur) {
    if (ts.isFunctionDeclaration(cur) && cur.name && /^[A-Z]/.test(cur.name.text)) {
      return cur.name.text;
    }
    if (
      ts.isVariableDeclaration(cur) &&
      ts.isIdentifier(cur.name) &&
      /^[A-Z]/.test(cur.name.text)
    ) {
      return cur.name.text;
    }
    if (ts.isClassDeclaration(cur) && cur.name && /^[A-Z]/.test(cur.name.text)) {
      return cur.name.text;
    }
    cur = cur.parent;
  }
  return fallback;
}

module.exports = function forgeSourceLoader(source) {
  if (typeof source !== "string" || !source) return source;
  const resourcePath = this.resourcePath || "";
  if (!resourcePath || resourcePath.includes("node_modules")) return source;

  const options = typeof this.getOptions === "function" ? this.getOptions() : {};
  const rootDir = (options && options.rootDir) || process.cwd();
  const relPath = relative(rootDir, resourcePath).replace(/\\/g, "/");
  if (!relPath.startsWith("src/") || relPath.startsWith("src/app/api/")) {
    return source;
  }

  let ts;
  try {
    ts = require("typescript");
  } catch {
    try {
      ts = require(require.resolve("typescript", { paths: [rootDir, process.cwd()] }));
    } catch {
      return source;
    }
  }

  const scriptKind = resourcePath.endsWith(".jsx") ? ts.ScriptKind.JSX : ts.ScriptKind.TSX;
  const sourceFile = ts.createSourceFile(resourcePath, source, ts.ScriptTarget.Latest, true, scriptKind);
  const fallbackComponent = toFallbackComponentName(relPath);
  const insertions = [];

  function visit(node) {
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      ts.isIdentifier(node.tagName) &&
      TAGGABLE_HTML_TAGS.has(node.tagName.text)
    ) {
      const props = node.attributes && Array.isArray(node.attributes.properties)
        ? node.attributes.properties
        : [];
      let hasSource = false;
      let hasComponent = false;
      for (const prop of props) {
        if (ts.isJsxAttribute(prop) && ts.isIdentifier(prop.name)) {
          if (prop.name.text === "data-sf-source") hasSource = true;
          if (prop.name.text === "data-sf-component") hasComponent = true;
        }
      }
      if (!hasSource) {
        const pos = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
        const loc = relPath + ":" + (pos.line + 1) + ":" + (pos.character + 1);
        const componentName = findEnclosingComponentName(ts, node, fallbackComponent);
        let snippet = ' data-sf-source="' + escapeAttr(loc) + '"';
        if (!hasComponent && componentName) {
          snippet += ' data-sf-component="' + escapeAttr(componentName) + '"';
        }
        insertions.push({ offset: node.tagName.getEnd(), text: snippet });
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  if (insertions.length === 0) return source;

  insertions.sort((a, b) => b.offset - a.offset);
  let output = source;
  for (const ins of insertions) {
    output = output.slice(0, ins.offset) + ins.text + output.slice(ins.offset);
  }
  return output;
};
