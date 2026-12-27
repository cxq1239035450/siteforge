/**
 * SiteForge Track B Studio Bridge (sf-studio-v2)
 * Zero-dependency browser script injected in-memory ONLY on authenticated
 * `/forge-preview/[tenantId]/[runId]/...?studio=1` HTML responses.
 */
(function () {
  "use strict";

  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (window.__SF_FORGE_STUDIO_BRIDGE_LOADED__) return;
  window.__SF_FORGE_STUDIO_BRIDGE_LOADED__ = true;

  var CHANNEL = "sf-studio-v2";
  var TARGET_SELECTOR = "[data-sf-section], [data-sf-source]";
  var INTERACTIVE_CONTROL_SELECTOR = "[data-sf-interactive-control='true']";
  var OVERLAY_HOST_ID = "__sf-forge-studio-overlay__";
  var PAUSE_STYLE_ATTR = "data-sf-studio-runtime";
  var PREVIEW_PREFIX_RE = /^\/forge-preview\/[a-z0-9-]+\/(?:live|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?=\/|$)/i;
  var LOCALE_RE = /^[a-z]{2}(?:-[A-Z]{2})?$/;
  // 相对源码路径不含冒号。行号和可选列号必须分别读取。
  var SOURCE_RE = /^([^:]+):(\d+)(?::(\d+))?$/;

  var state = {
    mode: "inspect",
    animationsPaused: false,
    hoveredEl: null,
    selectedEl: null,
    drillStack: [],
    rafId: 0,
    lastRoute: "",
    elementIdMap: new WeakMap(),
    idToElementMap: new Map(),
  };

  function postToParent(payload) {
    if (!window.parent || window.parent === window) return;
    try {
      window.parent.postMessage(payload, window.location.origin);
    } catch (_err) {
      // Ignore cross-origin postMessage errors if parent origin differs.
    }
  }

  function getPageRoute() {
    var stripped = window.location.pathname.replace(PREVIEW_PREFIX_RE, "");
    if (!stripped) return "/";
    return stripped.charAt(0) === "/" ? stripped : "/" + stripped;
  }

  function getPageLocale(route) {
    var seg = route.split("/").filter(Boolean)[0] || "";
    if (LOCALE_RE.test(seg)) return seg;
    var docLang = (document.documentElement.getAttribute("lang") || "").trim();
    if (LOCALE_RE.test(docLang)) return docLang;
    return "en";
  }

  function clampStr(value, maxLen) {
    var str = String(value || "").trim();
    return str.length > maxLen ? str.slice(0, maxLen) : str;
  }

  function parseSourceAttr(raw, componentAttr) {
    if (!raw) return null;
    var match = SOURCE_RE.exec(String(raw).trim());
    if (!match) return null;
    var filePath = clampStr(match[1].replace(/\\/g, "/"), 200);
    var startLine = parseInt(match[2], 10);
    var col = match[3] ? parseInt(match[3], 10) : 1;
    if (!filePath || !Number.isFinite(startLine) || startLine < 1) return null;
    var loc = {
      file_path: filePath,
      start_line: startLine,
    };
    var comp = clampStr(componentAttr || "", 80);
    if (comp) loc.component_name = comp;
    return { loc: loc, col: Number.isFinite(col) ? col : 1 };
  }

  function resolveSourceLoc(el) {
    var direct = parseSourceAttr(
      el.getAttribute("data-sf-source"),
      el.getAttribute("data-sf-component")
    );
    if (direct) return direct;

    var child = el.querySelector("[data-sf-source]");
    if (child) {
      var childParsed = parseSourceAttr(
        child.getAttribute("data-sf-source"),
        child.getAttribute("data-sf-component")
      );
      if (childParsed) return childParsed;
    }

    var ancestor = el.parentElement ? el.parentElement.closest("[data-sf-source]") : null;
    if (ancestor) {
      return parseSourceAttr(
        ancestor.getAttribute("data-sf-source"),
        ancestor.getAttribute("data-sf-component")
      );
    }
    return null;
  }

  function inferKind(el, sectionId) {
    var tag = el.tagName ? el.tagName.toUpperCase() : "";
    var lowerSection = (sectionId || "").toLowerCase();
    if (
      tag === "HEADER" ||
      tag === "FOOTER" ||
      lowerSection.indexOf("header") !== -1 ||
      lowerSection.indexOf("footer") !== -1 ||
      lowerSection.indexOf("utility") !== -1 ||
      lowerSection.indexOf("breadcrumb") !== -1 ||
      lowerSection.indexOf("nav") !== -1
    ) {
      return "chrome";
    }
    if (sectionId) return "block";
    var parentTarget = getParentTargetElement(el);
    return parentTarget ? "subitem" : "block";
  }

  function getParentTargetElement(el) {
    if (!el || !el.parentElement) return null;
    return el.parentElement.closest(TARGET_SELECTOR);
  }

  function computeTargetId(el) {
    var cached = state.elementIdMap.get(el);
    if (cached) return cached;

    var sectionId = (el.getAttribute("data-sf-section") || "").trim();
    var directSource = parseSourceAttr(
      el.getAttribute("data-sf-source"),
      el.getAttribute("data-sf-component")
    );
    var baseId;
    if (sectionId) {
      baseId = "forge:" + sectionId;
    } else if (directSource) {
      baseId =
        "forge:" +
        directSource.loc.file_path +
        ":" +
        directSource.loc.start_line +
        ":" +
        directSource.col;
    } else {
      baseId = "forge:" + (el.tagName || "el").toLowerCase();
    }

    var candidate = clampStr(baseId, 160);
    if (state.idToElementMap.has(candidate) && state.idToElementMap.get(candidate) !== el) {
      var suffix = directSource ? ":" + directSource.loc.start_line : "";
      var idx = 2;
      candidate = clampStr(baseId + suffix, 154);
      while (state.idToElementMap.has(candidate) && state.idToElementMap.get(candidate) !== el) {
        candidate = clampStr(baseId + "-" + idx, 160);
        idx += 1;
      }
    }
    state.elementIdMap.set(el, candidate);
    state.idToElementMap.set(candidate, el);
    return candidate;
  }

  function buildDescriptor(el) {
    var route = getPageRoute();
    var locale = getPageLocale(route);
    var sectionId = (el.getAttribute("data-sf-section") || "").trim();
    var componentName = (el.getAttribute("data-sf-component") || "").trim();
    var tagLower = (el.tagName || "div").toLowerCase();
    var sourceInfo = resolveSourceLoc(el);
    var targetId = computeTargetId(el);
    var kind = inferKind(el, sectionId);
    var parentEl = getParentTargetElement(el);

    var canonicalKey;
    if (sectionId) {
      canonicalKey = clampStr(sectionId, 160);
    } else if (sourceInfo) {
      canonicalKey = clampStr(
        (sourceInfo.loc.component_name || tagLower) +
          ":" +
          tagLower +
          ":" +
          sourceInfo.loc.start_line,
        160
      );
    } else {
      canonicalKey = targetId;
    }

    var targetType = clampStr(
      sectionId || componentName || (sourceInfo && sourceInfo.loc.component_name) || tagLower,
      60
    );

    var label;
    if (sectionId && componentName) {
      label = sectionId + " · " + componentName;
    } else if (sectionId) {
      label = sectionId;
    } else if (componentName) {
      label = componentName + " <" + tagLower + ">";
    } else if (sourceInfo && sourceInfo.loc.component_name) {
      label = sourceInfo.loc.component_name + " <" + tagLower + ">";
    } else {
      label = "<" + tagLower + ">";
    }

    var descriptor = {
      kind: kind,
      target_id: targetId,
      canonical_key: canonicalKey,
      target_type: targetType,
      label: clampStr(label, 120),
      page_route: clampStr(route, 200),
      locale: locale,
    };

    if (parentEl) {
      descriptor.parent_target_id = computeTargetId(parentEl);
    }
    if (sourceInfo && sourceInfo.loc) {
      descriptor.source_loc = sourceInfo.loc;
    }
    return descriptor;
  }

  function collectAncestorElements(el) {
    var list = [];
    var cur = el;
    while (cur && cur.nodeType === 1 && list.length < 12) {
      if (cur.matches && cur.matches(TARGET_SELECTOR)) {
        list.push(cur);
      }
      cur = cur.parentElement;
    }
    return list;
  }

  function getRectObject(el) {
    var r = el.getBoundingClientRect();
    return {
      top: Math.round(r.top * 100) / 100,
      left: Math.round(r.left * 100) / 100,
      width: Math.max(0, Math.round(r.width * 100) / 100),
      height: Math.max(0, Math.round(r.height * 100) / 100),
    };
  }

  function formatShortSource(loc) {
    if (!loc) return "";
    var parts = loc.file_path.split("/");
    var file = parts[parts.length - 1] || loc.file_path;
    return file + ":" + loc.start_line;
  }

  function isTextInputActive() {
    var active = document.activeElement;
    if (!active) return false;
    var tag = (active.tagName || "").toUpperCase();
    return (
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      active.isContentEditable === true
    );
  }

  // --- Shadow DOM Unclipped Fixed Overlay ---
  var overlayHost = document.createElement("div");
  overlayHost.id = OVERLAY_HOST_ID;
  overlayHost.setAttribute("data-sf-studio-overlay", "true");
  overlayHost.style.cssText =
    "position:fixed;inset:0;width:0;height:0;overflow:visible;z-index:2147483640;pointer-events:none;";

  var shadow = overlayHost.attachShadow({ mode: "open" });

  var shadowStyle = document.createElement("style");
  shadowStyle.textContent = [
    ":host { all: initial; }",
    ".sf-root { position: fixed; inset: 0; pointer-events: none; z-index: 2147483640; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }",
    ".sf-box { position: fixed; box-sizing: border-box; pointer-events: none; transition: none; display: none; }",
    ".sf-hover { border: 1.5px dashed #3b82f6; background: rgba(59, 130, 246, 0.06); border-radius: 3px; }",
    ".sf-selected { border: 2px solid #2563eb; background: rgba(37, 99, 235, 0.05); box-shadow: 0 0 0 1px rgba(255,255,255,0.8); border-radius: 3px; }",
    ".sf-badge { position: absolute; top: -24px; left: -1px; display: inline-flex; align-items: center; gap: 6px; padding: 2px 8px; border-radius: 4px; font-size: 11px; line-height: 18px; font-weight: 600; white-space: nowrap; color: #ffffff; background: #1e40af; box-shadow: 0 2px 8px rgba(15,23,42,0.22); max-width: 360px; overflow: hidden; text-overflow: ellipsis; }",
    ".sf-badge.sf-flip { top: 4px; left: 4px; }",
    ".sf-badge-src { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 500; opacity: 0.85; font-size: 10px; }",
    ".sf-toolbar { position: absolute; top: -34px; left: -2px; display: inline-flex; align-items: center; gap: 4px; padding: 3px 6px; border-radius: 6px; background: #0f172a; color: #f8fafc; font-size: 11px; line-height: 18px; pointer-events: auto; box-shadow: 0 6px 18px rgba(15,23,42,0.32); max-width: min(92vw, 720px); flex-wrap: nowrap; overflow-x: auto; }",
    ".sf-toolbar.sf-flip { top: 6px; left: 6px; }",
    ".sf-crumb { appearance: none; border: 0; background: transparent; color: #cbd5e1; font-size: 11px; padding: 2px 5px; border-radius: 4px; cursor: pointer; white-space: nowrap; }",
    ".sf-crumb:hover { background: rgba(148,163,184,0.2); color: #ffffff; }",
    ".sf-crumb.sf-current { background: #2563eb; color: #ffffff; font-weight: 600; }",
    ".sf-sep { color: #64748b; user-select: none; }",
    ".sf-divider { width: 1px; height: 14px; background: #334155; margin: 0 2px; flex-shrink: 0; }",
    ".sf-src-pill { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; color: #93c5fd; padding: 1px 5px; background: rgba(37,99,235,0.2); border-radius: 4px; white-space: nowrap; }",
    ".sf-btn { appearance: none; border: 1px solid #334155; background: #1e293b; color: #f8fafc; font-size: 11px; font-weight: 500; padding: 2px 7px; border-radius: 4px; cursor: pointer; white-space: nowrap; }",
    ".sf-btn:hover { background: #334155; }",
    ".sf-btn:disabled { opacity: 0.4; cursor: not-allowed; }",
    ".sf-btn-primary { background: #2563eb; border-color: #2563eb; color: #ffffff; }",
    ".sf-btn-primary:hover { background: #1d4ed8; }",
    ".sf-hud { position: fixed; right: 12px; bottom: 12px; display: inline-flex; align-items: center; gap: 6px; padding: 5px 8px; border-radius: 999px; background: rgba(15, 23, 42, 0.9); color: #f8fafc; font-size: 11px; pointer-events: auto; box-shadow: 0 6px 20px rgba(15,23,42,0.28); backdrop-filter: blur(8px); }",
    ".sf-hud-btn { appearance: none; border: 1px solid rgba(148,163,184,0.35); background: transparent; color: #e2e8f0; font-size: 11px; padding: 3px 9px; border-radius: 999px; cursor: pointer; font-weight: 500; }",
    ".sf-hud-btn[aria-pressed='true'] { background: #2563eb; border-color: #2563eb; color: #ffffff; }",
  ].join("\n");

  var rootEl = document.createElement("div");
  rootEl.className = "sf-root";

  var hoverBox = document.createElement("div");
  hoverBox.className = "sf-box sf-hover";
  var hoverBadge = document.createElement("div");
  hoverBadge.className = "sf-badge";
  var hoverLabelSpan = document.createElement("span");
  var hoverSrcSpan = document.createElement("span");
  hoverSrcSpan.className = "sf-badge-src";
  hoverBadge.appendChild(hoverLabelSpan);
  hoverBadge.appendChild(hoverSrcSpan);
  hoverBox.appendChild(hoverBadge);

  var selectedBox = document.createElement("div");
  selectedBox.className = "sf-box sf-selected";
  var toolbarEl = document.createElement("div");
  toolbarEl.className = "sf-toolbar";
  selectedBox.appendChild(toolbarEl);

  var hudEl = document.createElement("div");
  hudEl.className = "sf-hud";
  var modeToggleBtn = document.createElement("button");
  modeToggleBtn.type = "button";
  modeToggleBtn.className = "sf-hud-btn";
  var pauseToggleBtn = document.createElement("button");
  pauseToggleBtn.type = "button";
  pauseToggleBtn.className = "sf-hud-btn";
  hudEl.appendChild(modeToggleBtn);
  hudEl.appendChild(pauseToggleBtn);

  rootEl.appendChild(hoverBox);
  rootEl.appendChild(selectedBox);
  rootEl.appendChild(hudEl);
  shadow.appendChild(shadowStyle);
  shadow.appendChild(rootEl);

  function mountOverlay() {
    if (!document.body) return;
    if (!overlayHost.parentNode) {
      document.body.appendChild(overlayHost);
    }
  }

  function updateHudButtons() {
    var isInspect = state.mode === "inspect";
    modeToggleBtn.textContent = isInspect ? "Select 模式" : "Interact 模式";
    modeToggleBtn.setAttribute("aria-pressed", isInspect ? "true" : "false");
    pauseToggleBtn.textContent = state.animationsPaused ? "动画已暂停" : "暂停动画";
    pauseToggleBtn.setAttribute("aria-pressed", state.animationsPaused ? "true" : "false");
  }

  function positionBox(box, el, chromeEl, flipThreshold) {
    if (!el || !el.isConnected || state.mode !== "inspect") {
      box.style.display = "none";
      return null;
    }
    var r = el.getBoundingClientRect();
    if (r.width <= 0 && r.height <= 0) {
      box.style.display = "none";
      return null;
    }
    box.style.display = "block";
    box.style.top = r.top + "px";
    box.style.left = r.left + "px";
    box.style.width = r.width + "px";
    box.style.height = r.height + "px";
    if (chromeEl) {
      if (r.top < flipThreshold) {
        chromeEl.classList.add("sf-flip");
      } else {
        chromeEl.classList.remove("sf-flip");
      }
    }
    return r;
  }

  function rebuildSelectedToolbar(el) {
    while (toolbarEl.firstChild) toolbarEl.removeChild(toolbarEl.firstChild);
    if (!el || !el.isConnected) return;

    var chain = collectAncestorElements(el).slice().reverse();
    for (var i = 0; i < chain.length; i++) {
      (function (node, isLast) {
        if (i > 0) {
          var sep = document.createElement("span");
          sep.className = "sf-sep";
          sep.textContent = "›";
          toolbarEl.appendChild(sep);
        }
        var desc = buildDescriptor(node);
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = isLast ? "sf-crumb sf-current" : "sf-crumb";
        btn.textContent = clampStr(desc.target_type, 28);
        btn.title = desc.label;
        btn.addEventListener("click", function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          selectElement(node, false);
        });
        toolbarEl.appendChild(btn);
      })(chain[i], i === chain.length - 1);
    }

    var currentDesc = buildDescriptor(el);
    if (currentDesc.source_loc) {
      var div1 = document.createElement("span");
      div1.className = "sf-divider";
      toolbarEl.appendChild(div1);

      var srcPill = document.createElement("span");
      srcPill.className = "sf-src-pill";
      srcPill.textContent = formatShortSource(currentDesc.source_loc);
      srcPill.title = currentDesc.source_loc.file_path + ":" + currentDesc.source_loc.start_line;
      toolbarEl.appendChild(srcPill);
    }

    var div2 = document.createElement("span");
    div2.className = "sf-divider";
    toolbarEl.appendChild(div2);

    var parentEl = getParentTargetElement(el);
    var parentBtn = document.createElement("button");
    parentBtn.type = "button";
    parentBtn.className = "sf-btn";
    parentBtn.textContent = "↑ 父级";
    parentBtn.disabled = !parentEl;
    parentBtn.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      stepUpSelection();
    });
    toolbarEl.appendChild(parentBtn);

    var aiBtn = document.createElement("button");
    aiBtn.type = "button";
    aiBtn.className = "sf-btn sf-btn-primary";
    aiBtn.textContent = "AI 局部改码";
    aiBtn.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      postToParent({
        channel: CHANNEL,
        type: "sf-studio:quick-action",
        action: "ai-edit",
        target: buildDescriptor(el),
      });
    });
    toolbarEl.appendChild(aiBtn);
  }

  function renderOverlayNow() {
    state.rafId = 0;
    if (state.mode !== "inspect") {
      hoverBox.style.display = "none";
      selectedBox.style.display = "none";
      return;
    }

    if (state.hoveredEl && state.hoveredEl !== state.selectedEl) {
      var hoverDesc = buildDescriptor(state.hoveredEl);
      hoverLabelSpan.textContent = hoverDesc.label;
      hoverSrcSpan.textContent = formatShortSource(hoverDesc.source_loc);
      positionBox(hoverBox, state.hoveredEl, hoverBadge, 30);
    } else {
      hoverBox.style.display = "none";
    }

    if (state.selectedEl && state.selectedEl.isConnected) {
      positionBox(selectedBox, state.selectedEl, toolbarEl, 42);
    } else {
      selectedBox.style.display = "none";
    }
  }

  function scheduleOverlayUpdate() {
    if (state.rafId) return;
    state.rafId = window.requestAnimationFrame(renderOverlayNow);
  }

  function setMode(nextMode) {
    if (nextMode !== "inspect" && nextMode !== "interact") return;
    state.mode = nextMode;
    document.documentElement.setAttribute("data-sf-studio-mode", nextMode);
    if (nextMode === "interact") {
      state.hoveredEl = null;
    }
    updateHudButtons();
    scheduleOverlayUpdate();
  }

  function setAnimationsPaused(paused) {
    state.animationsPaused = Boolean(paused);
    var styleEl = document.querySelector("style[" + PAUSE_STYLE_ATTR + "='true']");
    if (state.animationsPaused) {
      document.documentElement.setAttribute("data-sf-animations-paused", "true");
      if (!styleEl) {
        styleEl = document.createElement("style");
        styleEl.setAttribute(PAUSE_STYLE_ATTR, "true");
        styleEl.textContent =
          "html[data-sf-animations-paused='true'] *, html[data-sf-animations-paused='true'] *::before, html[data-sf-animations-paused='true'] *::after { animation-play-state: paused !important; transition-duration: 0.001ms !important; scroll-behavior: auto !important; }";
        (document.head || document.documentElement).appendChild(styleEl);
      }
    } else {
      document.documentElement.removeAttribute("data-sf-animations-paused");
      if (styleEl && styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);
    }
    try {
      window.dispatchEvent(
        new CustomEvent("sf-studio:animations-paused", {
          detail: { paused: state.animationsPaused },
        })
      );
    } catch (_err) {
      // Ignore event dispatch errors.
    }
    updateHudButtons();
    scheduleOverlayUpdate();
  }

  function selectElement(el, resetDrillStack) {
    if (resetDrillStack !== false) {
      state.drillStack = [];
    }
    state.selectedEl = el && el.isConnected ? el : null;
    if (state.selectedEl) {
      rebuildSelectedToolbar(state.selectedEl);
      observeElementResize(state.selectedEl);
      var targetDesc = buildDescriptor(state.selectedEl);
      var ancestors = collectAncestorElements(state.selectedEl)
        .slice()
        .reverse()
        .map(buildDescriptor);
      postToParent({
        channel: CHANNEL,
        type: "sf-studio:select",
        target: targetDesc,
        ancestors: ancestors,
        rect: getRectObject(state.selectedEl),
        activeSlideId: null,
      });
    } else {
      postToParent({
        channel: CHANNEL,
        type: "sf-studio:select",
        target: null,
        ancestors: [],
        activeSlideId: null,
      });
    }
    scheduleOverlayUpdate();
  }

  function stepUpSelection() {
    if (!state.selectedEl) return;
    var parentEl = getParentTargetElement(state.selectedEl);
    if (!parentEl) return;
    state.drillStack.push(state.selectedEl);
    selectElement(parentEl, false);
  }

  function stepDownSelection() {
    if (!state.selectedEl) return;
    while (state.drillStack.length > 0) {
      var prev = state.drillStack.pop();
      if (prev && prev.isConnected && state.selectedEl.contains(prev) && prev !== state.selectedEl) {
        selectElement(prev, false);
        return;
      }
    }
    var firstChild = state.selectedEl.querySelector(TARGET_SELECTOR);
    if (firstChild) {
      selectElement(firstChild, false);
    }
  }

  function findClickTarget(rawTarget, altKey) {
    if (!rawTarget || rawTarget.nodeType !== 1) return null;
    if (rawTarget.id === OVERLAY_HOST_ID || rawTarget.closest("#" + OVERLAY_HOST_ID)) return null;
    if (rawTarget.closest(INTERACTIVE_CONTROL_SELECTOR)) return null;

    var nearestSource = rawTarget.closest(TARGET_SELECTOR);
    if (!nearestSource) return null;
    if (altKey) return nearestSource;

    var nearestSection = rawTarget.closest("[data-sf-section]");
    if (nearestSection) {
      if (nearestSource !== nearestSection) {
        state.drillStack = [nearestSource];
      }
      return nearestSection;
    }
    return nearestSource;
  }

  function findElementByTargetId(targetId) {
    if (!targetId) return null;
    var cached = state.idToElementMap.get(targetId);
    if (cached && cached.isConnected) return cached;
    var nodes = document.querySelectorAll(TARGET_SELECTOR);
    for (var i = 0; i < nodes.length; i++) {
      var id = computeTargetId(nodes[i]);
      if (id === targetId) return nodes[i];
    }
    return null;
  }

  function collectVisibleTargets() {
    var nodes = document.querySelectorAll(TARGET_SELECTOR);
    var items = [];
    for (var i = 0; i < nodes.length && items.length < 200; i++) {
      var el = nodes[i];
      if (!el.hasAttribute("data-sf-section") && items.length >= 60) continue;
      var desc = buildDescriptor(el);
      var item = {
        targetId: desc.target_id,
        canonicalKey: desc.canonical_key,
        kind: desc.kind,
        targetType: desc.target_type,
        label: desc.label,
      };
      if (desc.parent_target_id) item.parentTargetId = desc.parent_target_id;
      items.push(item);
    }
    return items;
  }

  function buildDomSnippet(el) {
    var clone = el.cloneNode(true);
    var scripts = clone.querySelectorAll("script, style, noscript");
    for (var i = 0; i < scripts.length; i++) {
      if (scripts[i].parentNode) scripts[i].parentNode.removeChild(scripts[i]);
    }
    return String(clone.outerHTML || "").replace(/\s+/g, " ").trim().slice(0, 3800);
  }

  function emitReady() {
    var route = getPageRoute();
    var locale = getPageLocale(route);
    var targets = collectVisibleTargets();
    state.lastRoute = route;
    postToParent({
      channel: CHANNEL,
      type: "sf-studio:ready",
      capabilities: [
        "forge-source",
        "shadow-overlay",
        "pause-animations",
        "keyboard-step",
        "capture",
      ],
      targetsCount: targets.length,
      route: route,
      locale: locale,
      activeSlideId: null,
      visibleTargets: targets,
    });
  }

  function maybeEmitRouteChanged() {
    var route = getPageRoute();
    if (route === state.lastRoute) return;
    state.lastRoute = route;
    postToParent({
      channel: CHANNEL,
      type: "sf-studio:route-changed",
      route: route,
      locale: getPageLocale(route),
    });
  }

  // --- Observers ---
  var resizeObserver =
    typeof ResizeObserver === "function"
      ? new ResizeObserver(function () {
          scheduleOverlayUpdate();
        })
      : null;

  var observedResizeSet = new WeakSet();
  function observeElementResize(el) {
    if (!resizeObserver || !el || observedResizeSet.has(el)) return;
    observedResizeSet.add(el);
    try {
      resizeObserver.observe(el);
    } catch (_err) {
      // Ignore observer errors on detached nodes.
    }
  }

  if (resizeObserver) {
    resizeObserver.observe(document.documentElement);
  }

  var mutationObserver =
    typeof MutationObserver === "function"
      ? new MutationObserver(function () {
          scheduleOverlayUpdate();
        })
      : null;

  var intersectionObserver =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver(function () {
          scheduleOverlayUpdate();
        })
      : null;

  // --- Event Listeners ---
  modeToggleBtn.addEventListener("click", function (ev) {
    ev.preventDefault();
    ev.stopPropagation();
    setMode(state.mode === "inspect" ? "interact" : "inspect");
  });

  pauseToggleBtn.addEventListener("click", function (ev) {
    ev.preventDefault();
    ev.stopPropagation();
    setAnimationsPaused(!state.animationsPaused);
  });

  document.addEventListener(
    "mousemove",
    function (ev) {
      if (state.mode !== "inspect") return;
      var raw = ev.target;
      if (!raw || raw.nodeType !== 1) return;
      if (raw.id === OVERLAY_HOST_ID || (raw.closest && raw.closest("#" + OVERLAY_HOST_ID))) {
        return;
      }
      var target = ev.altKey
        ? raw.closest(TARGET_SELECTOR)
        : raw.closest("[data-sf-section]") || raw.closest(TARGET_SELECTOR);
      if (target !== state.hoveredEl) {
        state.hoveredEl = target;
        if (target) observeElementResize(target);
        scheduleOverlayUpdate();
      }
    },
    { passive: true }
  );

  document.addEventListener(
    "mouseleave",
    function () {
      if (state.hoveredEl) {
        state.hoveredEl = null;
        scheduleOverlayUpdate();
      }
    },
    { passive: true }
  );

  document.addEventListener(
    "click",
    function (ev) {
      if (state.mode !== "inspect") return;
      var raw = ev.target;
      if (!raw || raw.nodeType !== 1) return;
      if (raw.id === OVERLAY_HOST_ID || (raw.closest && raw.closest("#" + OVERLAY_HOST_ID))) {
        return;
      }
      if (raw.closest && raw.closest(INTERACTIVE_CONTROL_SELECTOR)) {
        return;
      }
      var chosen = findClickTarget(raw, ev.altKey);
      if (!chosen) return;
      ev.preventDefault();
      ev.stopPropagation();
      selectElement(chosen, false);
    },
    true
  );

  document.addEventListener("keydown", function (ev) {
    if (state.mode !== "inspect" || isTextInputActive()) return;
    if (ev.key === "Escape") {
      if (state.selectedEl) {
        ev.preventDefault();
        selectElement(null, true);
      }
      return;
    }
    if (ev.key === "ArrowUp" && state.selectedEl) {
      ev.preventDefault();
      stepUpSelection();
      return;
    }
    if (ev.key === "ArrowDown" && state.selectedEl) {
      ev.preventDefault();
      stepDownSelection();
    }
  });

  window.addEventListener("scroll", scheduleOverlayUpdate, { passive: true, capture: true });
  window.addEventListener("resize", scheduleOverlayUpdate, { passive: true });
  window.addEventListener("popstate", maybeEmitRouteChanged);
  window.addEventListener("hashchange", maybeEmitRouteChanged);

  window.addEventListener("message", function (ev) {
    if (ev.origin !== window.location.origin || ev.source !== window.parent) return;
    var data = ev.data;
    if (!data || typeof data !== "object" || data.channel !== CHANNEL || typeof data.type !== "string") {
      return;
    }

    if (data.type === "sf-studio:set-mode") {
      setMode(data.mode);
      return;
    }

    if (data.type === "sf-studio:set-animations-paused") {
      setAnimationsPaused(Boolean(data.paused));
      return;
    }

    if (data.type === "sf-studio:highlight") {
      var el = findElementByTargetId(data.targetId);
      if (el) {
        if (data.scroll !== false) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
        state.selectedEl = el;
        rebuildSelectedToolbar(el);
        observeElementResize(el);
        scheduleOverlayUpdate();
      } else if (data.targetId === null) {
        state.selectedEl = null;
        scheduleOverlayUpdate();
      }
      return;
    }

    if (data.type === "sf-studio:request-capture") {
      var targetEl = findElementByTargetId(data.targetId) || state.selectedEl;
      if (!targetEl) return;
      var cs = window.getComputedStyle(targetEl);
      var payload = {
        channel: CHANNEL,
        type: "sf-studio:capture-result",
        targetId: String(data.targetId || computeTargetId(targetEl)),
        rect: getRectObject(targetEl),
        computedTokens: {
          color: clampStr(cs.color, 120),
          backgroundColor: clampStr(cs.backgroundColor, 120),
          fontFamily: clampStr(cs.fontFamily, 180),
          fontSize: clampStr(cs.fontSize, 40),
          padding: clampStr(cs.padding, 80),
          display: clampStr(cs.display, 40),
        },
        domSnippet: buildDomSnippet(targetEl),
      };
      if (typeof data.requestId === "string" && data.requestId) {
        payload.requestId = data.requestId;
      }
      postToParent(payload);
      return;
    }

    if (data.type === "sf-studio:refresh") {
      if (typeof data.previewUrl === "string" && data.previewUrl.indexOf("/forge-preview/") === 0) {
        window.location.assign(data.previewUrl);
      } else {
        window.location.reload();
      }
    }
  });

  function boot() {
    mountOverlay();
    updateHudButtons();
    setMode("inspect");
    if (mutationObserver && document.body) {
      mutationObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class", "style", "hidden"],
      });
    }
    if (intersectionObserver) {
      var initialTargets = document.querySelectorAll("[data-sf-section]");
      for (var i = 0; i < initialTargets.length; i++) {
        intersectionObserver.observe(initialTargets[i]);
      }
    }
    emitReady();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
