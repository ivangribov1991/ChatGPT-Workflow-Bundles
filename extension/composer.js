(() => {
  "use strict";
  const native = globalThis.bundlesNativeMenu;
  const filters = globalThis.bundlesSetFilter;
  if (globalThis.bundlesComposer) {
    globalThis.bundlesComposer.schedule();
    return;
  }
  if (!native || !filters || document.querySelector("[data-ai-extension-bundles]")) return;

  const host = document.createElement("div");
  host.setAttribute("data-ai-extension-bundles", "");
  const ui = host.attachShadow({ mode: "open" });
  ui.innerHTML = `
    <style>
      :host { display:inline-flex; vertical-align:middle; flex:none; font:14px/1.4 system-ui,sans-serif;
        --aeb-bg:#fff; --aeb-fg:#191919; --aeb-muted:#5c5c5c; --aeb-border:#dedede; --aeb-hover:#f2f2f2; }
      :host([data-dark]) { --aeb-bg:#252525; --aeb-fg:#f3f3f3; --aeb-muted:#bdbdbd;
        --aeb-border:#4a4a4a; --aeb-hover:#373737; }
      button { color:var(--aeb-fg); font:inherit; cursor:pointer; }
      button:focus-visible { outline:2px solid #3f86dc; outline-offset:-2px; }
      .trigger { display:inline-flex; align-items:center; gap:5px; padding:0 9px; height:32px;
        border:1px solid transparent; border-radius:16px; background:transparent; }
      :host([data-fallback]) .trigger { border-color:var(--aeb-border); background:var(--aeb-bg); }
      :host([data-dot]) { align-self:center; }
      :host([data-dot]) .trigger { height:36px; border-radius:18px; }
      :host([data-compact]) .trigger { padding:0 6px; }
      :host([data-compact]) .trigger-label { display:none; }
      .trigger:hover, .option:hover { background:var(--aeb-hover); }
      .trigger:disabled { opacity:.6; cursor:default; }
      .menu, .notice { box-sizing:border-box; position:fixed; margin:0; inset:auto; color:var(--aeb-fg);
        border:1px solid var(--aeb-border); background:var(--aeb-bg); border-radius:14px;
        box-shadow:0 8px 28px #0002; }
      .menu { width:min(340px,calc(100vw - 20px)); max-height:var(--menu-room,480px); overflow:hidden; padding:8px; gap:8px; }
      .menu:popover-open { display:flex; flex-direction:column; }
      .bundle-header, .set-filter { display:grid; align-items:center; gap:7px; min-width:0; }
      .bundle-header { flex:none; padding:2px 4px 0; }
      .menu[data-wide] .bundle-header { grid-template-columns:auto minmax(0,1fr); gap:12px; }
      .menu[data-wide] .set-filter { grid-template-columns:minmax(132px, 1fr) minmax(0,1.4fr); }
      .title { margin:0; font-size:13px; font-weight:600; }
      .set-filter input { box-sizing:border-box; min-width:0; width:100%; padding:5px 8px; border-radius:8px;
        border:1px solid var(--aeb-border); background:var(--aeb-bg); color:var(--aeb-fg); font:inherit; font-size:13px; }
      .tag-filters { display:flex; gap:5px; overflow-x:auto; padding:2px 1px; scrollbar-width:thin; }
      .tag-filters:empty { display:none; }
      .tag-filters button { flex:none; border:1px solid var(--aeb-border); border-radius:999px; background:var(--aeb-bg);
        padding:3px 8px; font-size:12px; }
      .tag-filters button:hover, .tag-filters button[aria-pressed="true"] { background:var(--aeb-hover); }
      .tag-filters button[aria-pressed="true"] { border-color:#3f86dc; }
      .bundle-list { --row:72px; --gap:6px; display:grid; grid-template-columns:minmax(0,1fr); grid-auto-rows:var(--row);
        gap:var(--gap); min-height:0; max-height:calc(5 * var(--row) + 4 * var(--gap)); overflow:auto;
        align-content:start; overscroll-behavior:contain; scrollbar-width:thin; }
      .menu[data-wide] .bundle-list { grid-template-columns:repeat(2,minmax(0,1fr)); }
      .option:only-child, .empty-results { grid-column:1/-1; }
      .option { display:block; min-width:0; text-align:left; padding:6px 9px; width:100%; border:1px solid var(--aeb-border);
        border-radius:9px; background:transparent; }
      .option strong, .option small { display:block; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
      .option small { color:var(--aeb-muted); margin-top:2px; }
      .empty-results { align-self:center; margin:0; padding:6px 9px; color:var(--aeb-muted); }
      .option:disabled { opacity:.55; cursor:default; }
      .notice { inset:16px 16px auto auto; width:min(340px,calc(100vw - 32px)); padding:11px 12px; }
      .notice button { margin:7px 6px 0 0; border:1px solid var(--aeb-border); background:var(--aeb-bg);
        padding:3px 8px; border-radius:8px; }
      [hidden] { display:none !important; }
    </style>
    <button class="trigger" type="button" aria-label="Bundles" title="Bundles" aria-haspopup="dialog" aria-expanded="false" aria-controls="bundle-menu">
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
        <rect width="24" height="24" rx="5" fill="#17645a"/>
        <g fill="none" stroke="#fffefa" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
          <path d="M14.8 18.5A7.3 7.3 0 1 1 19.1 11c0 2.1-1.1 3.7-2.6 3.7-1.1 0-1.6-.8-1.4-1.9l.7-3.5"/>
          <ellipse cx="12" cy="11.8" rx="2.8" ry="3.2" transform="rotate(22 12 11.8)"/>
        </g>
        <path d="m18.5 17.2-2.2 2.2a1.55 1.55 0 0 1-2.2-2.2l3.3-3.3a2.25 2.25 0 0 1 3.2 3.2l-3 3"
          fill="none" stroke="#17645a" stroke-width="3.6" stroke-linecap="round"/>
        <path d="m18.5 17.2-2.2 2.2a1.55 1.55 0 0 1-2.2-2.2l3.3-3.3a2.25 2.25 0 0 1 3.2 3.2l-3 3"
          fill="none" stroke="#80c9b8" stroke-width="1.65" stroke-linecap="round"/>
      </svg><span class="trigger-label">Bundles</span>
    </button>
    <section id="bundle-menu" class="menu" popover="manual" role="dialog" aria-label="Saved bundles"></section>
    <div class="notice" popover="manual">
      <span role="status" aria-live="polite"></span>
      <button type="button" data-cancel hidden>Cancel</button>
      <button type="button" data-bind hidden>Choose input</button>
      <button type="button" data-close>Close</button>
    </div>`;
  const trigger = ui.querySelector(".trigger");
  const menu = ui.querySelector(".menu");
  const notice = ui.querySelector(".notice");
  const status = ui.querySelector('[role="status"]');
  const cancel = ui.querySelector("[data-cancel]");
  const bind = ui.querySelector("[data-bind]");
  let bound = null;
  let attached = null;
  let mountedEditor = null;
  let mountedFrame = null;
  let mountedParent = null;
  let operation = null;
  let binding = null;
  let scheduled = false;
  let contextKey = "";
  let menuRevision = 0;
  let contextGeneration = 0;
  let observed = [];
  let launcherWidth = 100;
  let fullscreenControl = null;
  let chatAnchor = null;

  const request = (message) => chrome.runtime.sendMessage({ channel: "plugin-sets.composer", surface: surface(), ...message });
  const plusSelector = '#composer-plus-btn,[data-testid="composer-plus-btn"],button[aria-label="Add files and more"],button[aria-label="\u0414\u043e\u0431\u0430\u0432\u0438\u0442\u044c \u0444\u0430\u0439\u043b\u044b \u0438 \u0434\u0440\u0443\u0433\u043e\u0435"],button[aria-label="Add files"],button[aria-label="\u0414\u043e\u0431\u0430\u0432\u0438\u0442\u044c \u0444\u0430\u0439\u043b\u044b"]';
  const frameSelector = 'form,[data-type="unified-composer"],[data-testid="composer"]';
  const viewerSelector = 'dialog,[role="dialog"],[aria-modal="true"]';
  const browserControls = 'button,[role="button"]';
  const browserTabPanels = '[role="tabpanel"]';
  const browserPresentation = '[role="presentation"]';
  const browserComposerRegions = 'section,[role="region"]';
  const headingSelector = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
  const browserLabel = /^(?:cloud browser|\u043e\u0431\u043b\u0430\u0447\u043d\u044b\u0439 \u0431\u0440\u0430\u0443\u0437\u0435\u0440)$/i;
  const fullscreenLabel = /^(?:(?:enter )?full[ -]?screen(?: mode)?|(?:\u0432\u043e\u0439\u0442\u0438 \u0432 )?\u043f\u043e\u043b\u043d\u043e\u044d\u043a\u0440\u0430\u043d\u043d\u044b\u0439 \u0440\u0435\u0436\u0438\u043c)$/i;
  const exitFullscreenLabel = /^(?:exit full[ -]?screen(?: mode)?|return to (?:the )?previous view|\u0432\u044b\u0439\u0442\u0438 \u0438\u0437 \u043f\u043e\u043b\u043d\u043e\u044d\u043a\u0440\u0430\u043d\u043d\u043e\u0433\u043e \u0440\u0435\u0436\u0438\u043c\u0430|\u0432\u0435\u0440\u043d\u0443\u0442\u044c\u0441\u044f \u043a \u043f\u0440\u0435\u0436\u043d\u0435\u043c\u0443 \u0432\u0438\u0434\u0443)$/i;

  function inImagePreview() {
    return [...document.querySelectorAll("button")].some((button) =>
      /^(\u043e\u0442\u043a\u0440\u044b\u0442\u044c \u043d\u0430 \u0431\u043e\u043a\u043e\u0432\u043e\u0439 \u043f\u0430\u043d\u0435\u043b\u0438|open in side panel|open in sidebar)$/i.test(
        (button.getAttribute("aria-label") || button.textContent || "").trim()) && native.isVisible(button));
  }

  function modeControls() {
    return [...document.querySelectorAll('[role="tab"],button[aria-pressed],button[data-state],button[aria-selected]')]
      .filter((node) => /^(\u0427\u0430\u0442|\u0420\u0430\u0431\u043e\u0442\u0430|Chat|Work)$/i.test(node.textContent?.trim() ?? ""));
  }

  function activeMode() {
    return modeControls().find((node) => node.matches('[aria-selected="true"],[data-state="active"],[aria-pressed="true"]'))
      ?.textContent?.trim() ?? "";
  }

  function key() {
    return location.href + "|" + activeMode();
  }

  function surface() {
    if (taskDialog()) return "task";
    if (filePage()) return "file";
    if (hasControlLabel(fullscreenControl, exitFullscreenLabel)) return "cloud_browser";
    if (/^\/(?:local|codex)(?:\/|$)/.test(location.pathname)) return "codex";
    if (/^(\u0440\u0430\u0431\u043e\u0442\u0430|work)$/i.test(activeMode()) || /^\/work(?:\/|$)/.test(location.pathname)) return "work";
    return "chat";
  }

  async function diagnostic(code, context, metrics) {
    try {
      await request({ type: "recordDiagnostic", code, surface: context, metrics });
    } catch {
      // Keep uncertain user actions stopped even if the extension was reloaded.
    }
  }

  function dotComposer(editor) {
    // Dot has a single-row composer in a presentation wrapper instead of a form.
    return /^\/dots(?:\/|$)/.test(location.pathname)
      ? editor?.closest(`[role="presentation"]:has(${plusSelector})`) : null;
  }

  function nearbyPlus(editor) {
    if (!editor) return null;
    const visible = [...document.querySelectorAll(plusSelector)].filter(native.isVisible);
    for (const scope of new Set([dotComposer(editor), editor.closest(frameSelector), editor.closest("form")])) {
      if (!scope) continue;
      const scoped = visible.filter((node) => scope.contains(node));
      if (scoped.length === 1) return scoped[0];
    }
    // The editor's rect can scroll independently of the attachment toolbar.
    const frame = editor.getBoundingClientRect();
    const candidates = visible.filter((node) => {
      const box = node.getBoundingClientRect();
      return box.left >= frame.left - 75 && box.left < frame.left + 155 &&
        box.top >= frame.top - 8 && box.bottom < frame.bottom + 160;
    });
    return candidates.length === 1 ? candidates[0] : null;
  }

  function taskDialog() {
    return [...document.querySelectorAll(viewerSelector)].filter(native.isVisible).reverse().find((dialog) => {
      const label = dialog.getAttribute("aria-labelledby");
      const title = (label && document.getElementById(label)) || dialog.querySelector('h1,h2,h3,[role="heading"]');
      return /^(\u0437\u0430\u043f\u043b\u0430\u043d\u0438\u0440\u043e\u0432\u0430\u0442\u044c \u0437\u0430\u0434\u0430\u0447\u0443|schedule (?:a |new )?task)$/i.test(
        (title?.textContent || dialog.getAttribute("aria-label") || "").trim());
    });
  }

  function inputHints(editor) {
    return [editor.getAttribute("placeholder"), editor.getAttribute("aria-label"), editor.getAttribute("data-placeholder"),
      editor.querySelector("[data-placeholder]")?.getAttribute("data-placeholder")].filter(Boolean);
  }

  function inputHint(editor) {
    return inputHints(editor)[0] ?? "";
  }

  function filePage() {
    return /^\/(?:library(?:\/|$)|space\/(?:file(?:\/|$)|page[_/]|local-page-))/.test(location.pathname);
  }

  function editorNow(dialog = taskDialog()) {
    if (dialog) {
      const fields = [...dialog.querySelectorAll(native.bindSelector)].filter(native.usableEditor);
      const instructions = fields.filter((node) => /\u0438\u043d\u0441\u0442\u0440\u0443\u043a\u0446\u0438|instructions/i.test(inputHint(node)));
      if (instructions.length === 1) return instructions[0];
      return fields.length === 1 ? fields[0] : null;
    }
    if (bound?.key === key() && native.usableEditor(bound.editor)) return bound.editor;
    bound = null;
    const all = [...document.querySelectorAll(native.bindSelector)].filter((editor) => native.usableEditor(editor) &&
      !editor.closest('header,nav,aside,[aria-hidden="true"]'));
    if (filePage()) {
      // The page itself may be an editable document. Only target its chat composer.
      const fileChat = all.filter((node) => /\u0441\u043f\u0440\u043e\u0441\u0438\u0442\u0435 \u043e\u0431 \u044d\u0442\u043e\u043c \u0444\u0430\u0439\u043b\u0435|\u0440\u0430\u0431\u043e\u0442\u0430\u0439\u0442\u0435 \u0441 \u044d\u0442\u043e\u0439 \u0441\u0442\u0440\u0430\u043d\u0438\u0446\u0435\u0439|ask about this file|work with this page|^\u0440\u0430\u0431\u043e\u0442\u0430\u0439\u0442\u0435 \u0441 chatgpt[.…! ]*$|^work with chatgpt[.…! ]*$/i.test(inputHint(node)));
      if (fileChat.length === 1) return fileChat[0];
      const composers = all.filter((node) => node.id === "prompt-textarea" || node.closest(frameSelector) && nearbyPlus(node));
      return composers.length === 1 ? composers[0] : null;
    }
    const named = all.filter((editor) => editor.id === "prompt-textarea");
    if (named.length === 1) return named[0];
    const eligible = all.filter((editor) => !editor.closest(viewerSelector) ||
      editor.closest(frameSelector)?.querySelector('#composer-submit-button,[data-testid="send-button"]') && nearbyPlus(editor));
    const hinted = eligible.filter((editor) => {
      const placeholder = inputHint(editor);
      return /^(\u0440\u0430\u0431\u043e\u0442\u0430\u0439\u0442\u0435 \u0441 chatgpt|\u0441\u043f\u0440\u043e\u0441\u0438\u0442\u0435 \u0447\u0442\u043e \u0443\u0433\u043e\u0434\u043d\u043e|\u043f\u043e\u0440\u0443\u0447\u0438\u0442\u0435 \u0447\u0442\u043e \u0443\u0433\u043e\u0434\u043d\u043e|delegate anything|assign anything|message chatgpt|ask anything|work with chatgpt)[.…! ]*$/i.test(placeholder ?? "");
    });
    if (hinted.length === 1) return hinted[0];
    const withPlus = eligible.filter((editor) => nearbyPlus(editor));
    if (withPlus.length === 1) return withPlus[0];
    const withSend = eligible.filter((editor) => editor.closest("form")?.querySelector(
      '#composer-submit-button,[data-testid="send-button"],[data-testid="stop-button"]'));
    return withSend.length === 1 ? withSend[0] : null;
  }

  function hide(element) {
    if (element.matches(":popover-open")) element.hidePopover();
  }

  function showNotice(text, { busy = false, canBind = false } = {}) {
    status.textContent = text;
    cancel.hidden = !busy;
    bind.hidden = !canBind;
    ui.querySelector("[data-close]").hidden = busy;
    if (host.isConnected && !notice.matches(":popover-open")) notice.showPopover();
  }

  function closeMenu(restore = false) {
    menuRevision++;
    hide(menu);
    trigger.setAttribute("aria-expanded", "false");
    if (restore) trigger.focus();
  }

  function positionMenu() {
    if (!menu.matches(":popover-open")) return;
    const button = trigger.getBoundingClientRect();
    const frame = mountedFrame?.getBoundingClientRect();
    const left = Math.max(10, frame ? frame.left + 8 : Math.min(button.left, innerWidth - 350));
    const right = Math.min(innerWidth - 10, frame ? frame.right - 8 : left + 340);
    const width = Math.max(0, right - left);
    const edge = (host.hasAttribute("data-task") ? button.top : Math.min(button.top, frame?.top ?? button.top)) - 8;
    if (edge < 118 || width < 155) {
      closeMenu(true);
      showNotice("There is not enough space for the bundle list. Free some space near the input and try again.");
      return;
    }
    menu.style.setProperty("--menu-room", `${Math.max(0, edge - 8)}px`);
    menu.toggleAttribute("data-wide", innerWidth >= 768 && width >= 560);
    menu.style.width = `${width}px`;
    menu.style.left = `${left}px`;
    menu.style.bottom = `${innerHeight - edge}px`;
  }

  // Walk only the composer ancestry. Compact panels can wrap a title, drag
  // handle or environment selector outside the form. Never move the panel itself.
  function panelFor(frame) {
    if (!frame) return null;
    const base = frame.getBoundingClientRect();
    let panel = frame;
    for (let node = frame.parentElement; node && node !== document.body; node = node.parentElement) {
      const box = node.getBoundingClientRect();
      if (box.height > base.height + 180 || box.width > base.width + 180) break;
      if (box.left <= base.left + 2 && box.right >= base.right - 2 &&
          box.top <= base.top && box.bottom >= base.bottom - 2) panel = node;
    }
    return panel;
  }

  function hasControlLabel(control, labelPattern) {
    return control && [control.getAttribute("aria-label"), control.getAttribute("title"), control.textContent]
      .some((label) => labelPattern.test(label?.trim() ?? ""));
  }

  function labelReferences(node) {
    const label = node.getAttribute("aria-labelledby");
    return label?.trim().split(/\s+/).map((id) => document.getElementById(id)).filter(Boolean) ?? [];
  }

  function hasRegionLabel(node, labelPattern) {
    return [node.getAttribute("aria-label"), labelReferences(node).map((part) => part.textContent).join(" ")]
      .some((text) => labelPattern.test(text?.trim() ?? ""));
  }

  function isFullscreenControl(control) {
    return hasControlLabel(control, fullscreenLabel) || hasControlLabel(control, exitFullscreenLabel);
  }

  function browserConversationRoute() {
    return /^\/(?:c|g|project|work|local|codex)(?:\/|$)/.test(location.pathname);
  }

  function browserFullscreenControl() {
    // The overlay stays open while ChatGPT changes or temporarily removes the editor.
    if (!browserConversationRoute()) return null;
    const browser = [...document.querySelectorAll(browserTabPanels)].find((node) =>
      hasRegionLabel(node, browserLabel) && native.isVisible(node));
    if (!browser) return null;
    const scope = browser.closest(browserPresentation);
    if (!scope) return null;
    const heading = [...scope.querySelectorAll(headingSelector)].find((node) =>
      hasControlLabel(node, browserLabel) && native.isVisible(node));
    if (!heading) return null;
    const controls = [...scope.querySelectorAll(browserControls)].filter((node) => {
      // The viewer's internal browser can also expose fullscreen controls.
      return (!browser.contains(node) || node.closest("header")?.contains(heading)) &&
        isFullscreenControl(node) && native.isVisible(node);
    });
    return controls.find((node) => hasControlLabel(node, exitFullscreenLabel)) ?? controls[0] ?? null;
  }

  function browserComposerPanel(composerElement, anchor, frame) {
    const input = frame.getBoundingClientRect();
    for (let node = composerElement.closest(browserComposerRegions); node;
      node = node.parentElement?.closest(browserComposerRegions)) {
      if (!native.isVisible(node) || anchor && !node.contains(anchor)) continue;
      const box = node.getBoundingClientRect();
      // The region must wrap a compact composer, not the entire browser viewport.
      if (box.width > input.width + 180 || box.height > input.height + 180 ||
          box.left > input.left + 2 || box.right < input.right - 2 ||
          box.top > input.top || box.bottom < input.bottom - 2) continue;
      const labels = labelReferences(node);
      if (!node.getAttribute("aria-label")?.trim() && !labels.some((label) => label.textContent?.trim())) continue;
      const headings = [...labels.filter((label) => label.matches(headingSelector)), ...node.querySelectorAll(headingSelector)];
      if (headings.some((heading) => native.isVisible(heading) &&
        heading.getBoundingClientRect().bottom <= input.top + 28)) return node;
    }
    return null;
  }

  function addedFullscreenControl({ target, addedNodes }) {
    if (target instanceof Element && isFullscreenControl(target.closest(browserControls))) return true;
    const isBrowserTab = (node) => hasRegionLabel(node, browserLabel);
    return [...addedNodes].some((node) => node instanceof Element &&
      (node.matches(browserTabPanels) && isBrowserTab(node) ||
      [...node.querySelectorAll(browserTabPanels)].some(isBrowserTab) ||
      node.matches(browserControls) && isFullscreenControl(node) ||
      [...node.querySelectorAll(browserControls)].some(isFullscreenControl)));
  }

  function headerFor(panel) {
    const header = panel?.previousElementSibling;
    if (!header) return null;
    const box = header.getBoundingClientRect();
    const frame = panel.getBoundingClientRect();
    if (box.height > 0 && box.height <= 80 && Math.abs(box.left - frame.left) <= 24 &&
        Math.abs(box.right - frame.right) <= 24 && Math.abs(box.bottom - frame.top) <= 12) return header;
    return null;
  }

  // Files, pages and decks share viewer URLs. Identify the visible editing
  // controls so an ordinary file keeps its existing placement.
  const viewerControls = 'button,[role="button"],[role="combobox"]';
  function viewerChrome(frame) {
    if (!filePage() || !frame) return {};
    const box = frame.getBoundingClientRect();
    let slides = false;
    for (const control of document.querySelectorAll(viewerControls)) {
      const labels = [control.textContent, control.getAttribute("aria-label"), control.getAttribute("title")];
      if (labels.some((label) => /^(present|slideshow|\u043f\u043e\u043a\u0430\u0437 \u0441\u043b\u0430\u0439\u0434\u043e\u0432|\u043f\u043e\u043a\u0430\u0437\u0430\u0442\u044c \u043f\u0440\u0435\u0437\u0435\u043d\u0442\u0430\u0446\u0438\u044e|\u043f\u0440\u0435\u0437\u0435\u043d\u0442\u043e\u0432\u0430\u0442\u044c)$/i.test(label?.trim())) &&
          native.isVisible(control)) slides = true;
      if (!labels.some((label) => /^(remove background|\u0443\u0434\u0430\u043b\u0438\u0442\u044c \u0444\u043e\u043d|erase|\u0441\u0442\u0435\u0440\u0435\u0442\u044c)$/i.test(label?.trim())) ||
          !native.isVisible(control)) continue;
      let bar = null;
      for (let node = control.parentElement; node && node !== document.body; node = node.parentElement) {
        const r = node.getBoundingClientRect();
        if (r.height > 100 || bar && r.width > bar.getBoundingClientRect().width + 120) break;
        if (r.width >= 160 && r.height > 0 && r.left < box.right && r.right > box.left &&
            r.bottom >= box.top - 36 && r.top <= box.top + 75) bar = node;
      }
      if (bar) return { toolbar: bar };
    }
    return { slides };
  }

  function sidePosition(rect, button, y) {
    const gap = 8;
    const x = rect.left - button.width - gap;
    if (x >= fallbackLeft()) return { x, y };
    if (rect.right + gap + button.width <= innerWidth - gap) return { x: rect.right + gap, y };
    return null;
  }

  function fallbackLeft() {
    const area = document.querySelector('main,[role="main"]')?.getBoundingClientRect();
    const rails = [...document.querySelectorAll('nav,aside,[role="navigation"]')].filter(native.isVisible)
      .map((node) => node.getBoundingClientRect())
      .filter((box) => box.left <= 20 && box.width < innerWidth / 2 && box.height > innerHeight / 2);
    return Math.min(innerWidth - 110, Math.max(0, area?.left || 0, ...rails.map((box) => box.right)) + 12);
  }

  function place() {
    scheduled = false;
    const mode = activeMode();
    const nextKey = location.href + "|" + mode;
    const dialog = taskDialog();
    const editor = editorNow(dialog);
    if (contextKey !== nextKey || mountedEditor !== editor) suspend();
    contextKey = nextKey;
    mountedEditor = editor;
    const preview = !dialog && !filePage() && inImagePreview();
    const dotFrame = dotComposer(editor);
    fullscreenControl = dialog || preview ? null : browserFullscreenControl();
    const cloudBrowser = hasControlLabel(fullscreenControl, exitFullscreenLabel);
    let anchor = dialog ? null : nearbyPlus(editor);
    if ((preview || cloudBrowser) && !editor) {
      const visiblePlus = [...document.querySelectorAll(plusSelector)].filter(native.isVisible);
      if (visiblePlus.length === 1) anchor = visiblePlus[0];
    }
    // Browser Codex conversations can use /local/ without the Work mode tabs.
    const inlineRoute = /^\/(?:work|codex|local)(?:\/|$)/.test(location.pathname);
    const editorFrame = editor?.closest(frameSelector);
    const anchorFrame = anchor?.closest(frameSelector);
    const sharedFrame = anchor && [dotFrame, editorFrame, anchorFrame, editor?.closest("form")]
      .find((frame) => frame?.contains(editor) && frame.contains(anchor));
    mountedFrame = sharedFrame || editorFrame || anchorFrame || editor;
    const dot = Boolean(dotFrame && sharedFrame === dotFrame);
    const above = Boolean(editor) && !/^(\u0440\u0430\u0431\u043e\u0442\u0430|work)$/i.test(mode) && !inlineRoute && !dot;
    const outerPlacement = cloudBrowser || filePage() || editor && /\u043f\u043e\u0440\u0443\u0447\u0438\u0442\u0435 \u0447\u0442\u043e \u0443\u0433\u043e\u0434\u043d\u043e|delegate anything|assign anything/i.test(inputHint(editor));
    const browserPanel = cloudBrowser && mountedFrame ? browserComposerPanel(editor ?? anchor, anchor, mountedFrame) : null;
    if (outerPlacement) mountedFrame = browserPanel ?? panelFor(mountedFrame);
    const header = outerPlacement && !browserPanel ? headerFor(mountedFrame) : null;
    const headerBox = header?.getBoundingClientRect();
    const viewer = dialog ? {} : viewerChrome(mountedFrame);
    const buttonBox = trigger.getBoundingClientRect();
    // Retain the full label's width while the inline icon is visible.
    if (!host.hasAttribute("data-compact") && buttonBox.width) launcherWidth = buttonBox.width;
    const size = { width: launcherWidth, height: buttonBox.height || 32 };
    const toolbar = viewer.toolbar?.getBoundingClientRect();
    const panel = mountedFrame?.getBoundingClientRect();
    let beside = null;
    if (cloudBrowser && panel) {
      beside = sidePosition({
        left: Math.min(panel.left, headerBox?.left ?? panel.left),
        right: Math.max(panel.right, headerBox?.right ?? panel.right),
      }, size, Math.min(panel.top, headerBox?.top ?? panel.top) + 6);
    } else if (toolbar) beside = sidePosition(toolbar, size, toolbar.top + (toolbar.height - size.height) / 2);
    else if (viewer.slides && panel) beside = sidePosition(panel, size, panel.top + 8);
    const taskCancel = dialog && [...dialog.querySelectorAll("button")].find((node) =>
      /^(\u043e\u0442\u043c\u0435\u043d\u0430|cancel)$/i.test(node.textContent.trim()) && native.isVisible(node));
    let inlineAnchor = dialog || above || preview || outerPlacement ? null : anchor;
    if ((viewer.slides || cloudBrowser) && !beside) inlineAnchor = anchor;
    const parent = inlineAnchor?.parentElement ?? dialog ?? (preview ? (editor ?? anchor)?.closest(viewerSelector) : null) ?? document.body;
    const floatingChat = above && !dialog && !preview && !outerPlacement;
    chatAnchor = floatingChat ? anchor ?? mountedFrame : null;
    watchComposer(editor, taskCancel || anchor, viewer.toolbar, header, fullscreenControl);
    host.toggleAttribute("data-task", Boolean(dialog));
    if (dialog && !editor || !editor && (preview ? !anchor : !inlineRoute && !/^\/(?:$|c\/|g\/|project\/)/.test(location.pathname))) {
      closeMenu();
      host.remove();
      attached = null;
      return;
    }
    if (!host.isConnected || attached !== inlineAnchor || mountedParent !== parent) {
      closeMenu();
      if (inlineAnchor) inlineAnchor.after(host);
      else parent.append(host);
      attached = inlineAnchor;
      mountedParent = parent;
    }
    host.toggleAttribute("data-dark", document.documentElement.matches('.dark,[data-theme="dark"]') ||
      (!document.documentElement.matches('.light,[data-theme="light"]') && matchMedia("(prefers-color-scheme: dark)").matches));
    host.toggleAttribute("data-fallback", !inlineAnchor);
    host.toggleAttribute("data-dot", Boolean(dot && inlineAnchor));
    host.toggleAttribute("data-compact", Boolean(inlineAnchor && (cloudBrowser || dot && panel?.width < 480)));
    if (taskCancel) {
      // Use the native action row's height even when its buttons live in a narrow group.
      // Absolute positioning leaves the modal layout and its controls untouched.
      host.style.position = "absolute";
      const origin = host.offsetParent;
      const bounds = origin?.getBoundingClientRect();
      const action = taskCancel.getBoundingClientRect();
      const box = dialog.getBoundingClientRect();
      const size = trigger.getBoundingClientRect();
      const x = box.left + 16;
      const y = x + size.width + 8 <= action.left
        ? action.top + (action.height - size.height) / 2 : action.top - size.height - 4;
      Object.assign(host.style, { left: (x - (bounds?.left || 0) + (origin?.scrollLeft || 0) - (origin?.clientLeft || 0)) + "px",
        top: (y - (bounds?.top || 0) + (origin?.scrollTop || 0) - (origin?.clientTop || 0)) + "px",
        right: "auto", bottom: "auto", zIndex: "1" });
    } else if (inlineAnchor) {
      host.removeAttribute("style");
    } else if (chatAnchor) {
      Object.assign(host.style, { position: "fixed", zIndex: "1000", right: "auto", bottom: "auto" });
      alignChat();
      return;
    } else {
      const frame = (mountedFrame ?? anchor)?.getBoundingClientRect();
      const plus = anchor?.getBoundingClientRect();
      const button = trigger.getBoundingClientRect();
      const side = preview && frame && frame.left >= button.width + 18;
      const left = side ? frame.left - button.width - 8 : plus?.left ?? frame?.left;
      let panelTop = frame?.top;
      // Floating forms can have their header in a neighboring element.
      if (headerBox) panelTop = Math.min(panelTop, headerBox.top);
      if (toolbar) panelTop = Math.min(panelTop, toolbar.top);
      const top = side ? (plus?.bottom ?? frame.bottom) - button.height : panelTop - (button.height || 32) - 8;
      Object.assign(host.style, { position: "fixed", zIndex: "1000", right: "auto", bottom: frame ? "auto" : "18px" });
      if (frame) setPosition(beside?.x ?? left, beside?.y ?? top, size.height);
      else Object.assign(host.style, { left: fallbackLeft() + "px", top: "auto" });
    }
    positionMenu();
  }

  function setPosition(left, top, height) {
    host.style.left = Math.max(10, Math.min(left, innerWidth - launcherWidth - 8)) + "px";
    host.style.top = Math.max(8, Math.min(top, innerHeight - height - 8)) + "px";
  }

  // A centered, max-width form can move without resizing. During a sidebar
  // transition only read the known controls, not the entire conversation.
  function alignChat() {
    if (!chatAnchor?.isConnected || !mountedFrame?.isConnected || !host.isConnected) return;
    const frame = mountedFrame.getBoundingClientRect();
    const left = chatAnchor === mountedFrame ? frame.left : chatAnchor.getBoundingClientRect().left;
    const height = trigger.getBoundingClientRect().height || 32;
    setPosition(left, frame.top - height - 8, height);
    positionMenu();
  }

  // Transforms move the column without changing even its ancestors' sizes.
  // Follow only finite motion on the input or its ancestors, including reversals.
  let motionFrame = 0;
  const motions = new Set();
  function followMotion() {
    motionFrame = 0;
    if (!chatAnchor || document.hidden) {
      motions.clear();
      return;
    }
    alignChat();
    for (const animation of motions) {
      if (animation.playState !== "running" || !animation.effect?.target?.contains(chatAnchor)) motions.delete(animation);
    }
    if (motions.size) motionFrame = requestAnimationFrame(followMotion);
  }
  function trackMotion(event) {
    if (!chatAnchor || !(event.target instanceof Element) || !event.target.contains(chatAnchor)) return;
    for (const animation of event.target.getAnimations()) {
      if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) motions.add(animation);
    }
    if (motions.size && !motionFrame) motionFrame = requestAnimationFrame(followMotion);
  }
  document.addEventListener("transitionrun", trackMotion, true);
  document.addEventListener("animationstart", trackMotion, true);

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(place);
  }

  function suspend() {
    motions.clear();
    if (motionFrame) cancelAnimationFrame(motionFrame);
    motionFrame = 0;
    contextGeneration++;
    operation?.abort();
    binding?.abort();
    closeMenu();
    hide(notice);
  }

  const attributes = new MutationObserver(schedule);
  const geometry = new ResizeObserver(schedule);
  const column = new ResizeObserver(alignChat);
  const layout = new MutationObserver(alignChat);
  function watchComposer(editor, anchor, toolbar, header, fullscreen) {
    const ancestors = [];
    if (chatAnchor) {
      for (let node = mountedFrame.parentElement; node; node = node.parentElement) ancestors.push(node);
    }
    const controls = [...new Set([editor, editor?.parentElement, editor?.closest("form"), editor?.querySelector("[data-placeholder]"),
      mountedFrame, anchor, toolbar,
      header, fullscreen, ...modeControls()].filter(Boolean))];
    const nodes = [...controls, ...ancestors];
    if (nodes.length === observed.length && nodes.every((node, index) => node === observed[index])) return;
    observed = nodes;
    attributes.disconnect();
    geometry.disconnect();
    column.disconnect();
    layout.disconnect();
    for (const node of ancestors) {
      column.observe(node);
      layout.observe(node, { attributes: true, attributeFilter: ["class", "style", "data-state"] });
    }
    for (const node of controls) attributes.observe(node, { attributes: true,
      attributeFilter: ["aria-selected", "aria-pressed", "aria-hidden", "aria-label", "title", "data-state",
        "hidden", "style", "class", "contenteditable", "placeholder", "data-placeholder"] });
    if (fullscreen) attributes.observe(fullscreen, { childList: true, characterData: true, subtree: true,
      attributeFilter: ["aria-label", "title", "hidden", "class", "style"] });
    for (const node of [editor, editor?.parentElement, editor?.closest("form"), mountedFrame, anchor, toolbar, header, host].filter(Boolean)) geometry.observe(node);
  }

  function row(text, detail, tags, action, disabled = false) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "option";
    button.disabled = disabled;
    const title = document.createElement("strong");
    const subtitle = document.createElement("small");
    const category = document.createElement("small");
    title.textContent = text;
    subtitle.textContent = detail;
    category.textContent = tags;
    button.title = [text, detail, tags].join("\n");
    button.append(title, subtitle, category);
    if (action) button.addEventListener("click", action);
    return button;
  }

  async function openMenu() {
    const revision = ++menuRevision;
    if (operation) return;
    hide(notice);
    const header = document.createElement("div");
    header.className = "bundle-header";
    const caption = document.createElement("h2");
    caption.className = "title";
    caption.textContent = "Saved bundles";
    const list = document.createElement("div");
    list.className = "bundle-list";
    header.append(caption);
    menu.replaceChildren(header, list);
    menu.showPopover();
    trigger.setAttribute("aria-expanded", "true");
    positionMenu();
    if (!menu.matches(":popover-open")) return;
    let profile;
    try {
      const response = await request({ type: "get" });
      if (!response?.profile) throw new Error("Settings are unavailable.");
      profile = response.profile;
    } catch {
      if (revision !== menuRevision) return;
      void diagnostic("PROFILE_UNAVAILABLE", surface());
      closeMenu();
      showNotice("Could not open bundles. Open the extension from its Chrome icon and try again.");
      return;
    }
    if (revision !== menuRevision || !menu.matches(":popover-open")) return;
    const entries = new Map([[profile.plugins, "@"], [profile.skills ?? [], "@"], [profile.links ?? [], "↗ "],
      [profile.prompts ?? [], "¶ "]]
      .flatMap(([items, prefix]) => items.map((item) => [item.id, prefix + item.name])));
    const filter = filters.createSetFilter(profile.sets, entries, () => draw());
    function draw() {
      list.replaceChildren();
      list.scrollTop = 0;
      for (const set of profile.sets.filter(filter.matches)) {
        const names = set.members.map((id) => entries.get(id)).filter(Boolean);
        list.append(row(set.name, names.join(" · ") || "Empty bundle", filters.tagCaption(set),
          (event) => { if (event.isTrusted) void applySet(set.id, profile.revision); }, !names.length));
      }
      if (!list.firstElementChild) {
        const empty = document.createElement("p");
        empty.className = "empty-results";
        empty.setAttribute("role", "status");
        empty.textContent = profile.sets.length ? "No results found." : "Create your first bundle in the extension settings.";
        list.append(empty);
      }
    }
    if (profile.sets.length) header.append(filter.controls);
    draw();
    positionMenu();
    if (profile.sets.length && menu.matches(":popover-open")) filter.search.focus({ preventScroll: true });
  }

  async function applySet(id, revision) {
    if (operation) return;
    closeMenu();
    const dialog = taskDialog();
    const editor = editorNow(dialog);
    if (!editor) {
      void diagnostic("EDITOR_NOT_FOUND", surface());
      showNotice("Could not uniquely identify the message input.", { canBind: true });
      return;
    }
    const start = key();
    const context = surface();
    const startedAt = Date.now();
    const generation = contextGeneration;
    const controller = new AbortController();
    // The native adapter owns interruption detection during each insertion.
    // Also stop if the user edits the bound composer while fetching the set
    // or saving learned metadata between insertions.
    let inserting = false;
    const stopOnGapEdit = (event) => {
      if (!inserting && event.isTrusted &&
          (event.target === editor || editor.contains?.(event.target))) controller.abort();
    };
    window.addEventListener("beforeinput", stopOnGapEdit, { capture: true, signal: controller.signal });
    operation = controller;
    trigger.disabled = true;
    const current = () => !controller.signal.aborted && generation === contextGeneration &&
      !document.hidden && start === key() && editorNow() === editor;
    let added = 0;
    let present = 0;
    const skipped = [];
    let failure;
    let diagnosticCode;
    let learnError;
    try {
      const response = await request({ type: "getSet", id, revision });
      const items = response?.items;
      if (!items?.length) {
        failure = response?.error || "The bundle is unavailable. Reopen the list.";
        diagnosticCode = "SET_UNAVAILABLE";
      }
      for (const [index, item] of (items ?? []).entries()) {
        if (!current()) {
          failure = "Insertion stopped.";
          diagnosticCode = "INSERT_INTERRUPTED";
          break;
        }
        showNotice(`Adding ${index + 1} of ${items.length}: ${item.name}`, { busy: true });
        if (dialog && item.kind !== "links" && item.kind !== "prompts") {
          skipped.push(item.name);
          continue;
        }
        let result;
        inserting = true;
        try {
          result = await native.insert(editor, item, {
            current, signal: controller.signal,
            notify: (message) => showNotice(message, { busy: true }),
          });
        } finally {
          inserting = false;
        }
        if (result.kind === "added") {
          added++;
          if (result.learned) {
            const saved = await request({ type: "learn", list: item.kind, id: item.id, query: item.query, uri: item.uri,
              learned: result.learned }).catch(() => null);
            if (!saved?.saved) learnError = `You will need to confirm “${item.name}” again.`;
          }
        } else if (result.kind === "present") present++;
        else if (result.kind === "skipped") skipped.push(item.name);
        else {
          failure = result.message;
          diagnosticCode = result.kind === "stopped" ? "INSERT_INTERRUPTED" : "INSERT_UNCONFIRMED";
          break;
        }
      }
    } catch {
      failure = "Could not complete insertion. Check your draft.";
      diagnosticCode = "INSERT_UNCONFIRMED";
    } finally {
      controller.abort();
      operation = null;
      trigger.disabled = false;
      diagnosticCode ??= skipped.length ? (added || present ? "INSERT_PARTIAL" : "INSERT_SKIPPED") : undefined;
      if (diagnosticCode) void diagnostic(diagnosticCode, context, {
        elapsedMs: Math.max(0, Date.now() - startedAt), added, present, skipped: skipped.length,
      });
      if (generation === contextGeneration && start === key() && !document.hidden && editorNow() === editor) {
        const counts = `Added: ${added}. Already in draft: ${present}.`;
        const omissions = skipped.length ? `Skipped (${skipped.length}): ${skipped.join(", ")}.` : "";
        showNotice([counts, omissions, failure, learnError].filter(Boolean).join(" "));
      }
    }
  }

  trigger.addEventListener("click", (event) => {
    if (!event.isTrusted || operation) return;
    if (menu.matches(":popover-open")) closeMenu();
    else void openMenu();
  });
  cancel.addEventListener("click", () => operation?.abort());
  ui.querySelector("[data-close]").addEventListener("click", () => hide(notice));
  bind.addEventListener("click", () => {
    if (operation) return;
    binding?.abort();
    const start = key();
    const controller = new AbortController();
    binding = controller;
    showNotice("Click the input where you type your message, then select the bundle again.");
    const timeout = setTimeout(() => controller.abort(), 20_000);
    controller.signal.addEventListener("abort", () => clearTimeout(timeout), { once: true });
    window.addEventListener("click", (event) => {
      if (!event.isTrusted) return;
      controller.abort();
      if (start !== key()) return;
      const editor = event.composedPath().find((node) => node instanceof Element && node.matches(native.bindSelector) &&
        native.usableEditor(node) && !node.closest('header,nav,aside,[role="dialog"]'));
      if (!editor) { showNotice("Input not recognized. Try clicking directly in the input.", { canBind: true }); return; }
      bound = { key: start, editor };
      showNotice("Input recognized. Choose a bundle.");
      schedule();
    }, { capture: true, signal: controller.signal });
  });
  document.addEventListener("pointerdown", (event) => {
    if (!event.composedPath().includes(host) && menu.matches(":popover-open")) closeMenu();
  }, true);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (menu.matches(":popover-open")) { event.stopPropagation(); closeMenu(true); }
      binding?.abort();
      operation?.abort();
    } else if (menu.matches(":popover-open") && ["ArrowDown", "ArrowUp"].includes(event.key) &&
      event.composedPath().includes(host)) {
      const rows = [...menu.querySelectorAll(".option:not(:disabled)")];
      if (!rows.length || !rows.includes(ui.activeElement)) return;
      event.preventDefault();
      const active = rows.indexOf(ui.activeElement);
      const direction = event.key === "ArrowDown" ? 1 : -1;
      const next = active < 0 ? (direction > 0 ? 0 : rows.length - 1) :
        (active + direction + rows.length) % rows.length;
      rows[next].focus();
    }
  }, true);
  new MutationObserver((changes) => {
    if (!host.isConnected || mountedEditor && !mountedEditor.isConnected || attached && !attached.isConnected ||
      fullscreenControl && !fullscreenControl.isConnected ||
      !location.href || !contextKey.startsWith(location.href + "|")) {
      schedule();
      return;
    }
    if (browserConversationRoute() && changes.some(addedFullscreenControl)) {
      schedule();
      return;
    }
    // A viewer toolbar may mount or unmount independently of the chat composer.
    if (filePage() && changes.some(({ addedNodes, removedNodes }) =>
      [...addedNodes, ...removedNodes].some((node) => node instanceof Element &&
        node !== host && (node.matches(viewerControls) || node.querySelector(viewerControls))))) {
      schedule();
      return;
    }
    if (changes.some(({ addedNodes }) => [...addedNodes].some((node) =>
      node instanceof Element && node !== host && (node.matches(plusSelector + "," + native.bindSelector + "," + viewerSelector) ||
        node.querySelector(plusSelector + "," + native.bindSelector + "," + viewerSelector))))) schedule();
  }).observe(document.body, { childList: true, subtree: true });
  new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
  window.addEventListener("resize", schedule);
  window.addEventListener("scroll", () => {
    if (menu.matches(":popover-open") || !attached) schedule();
  }, { passive: true, capture: true });
  window.addEventListener("popstate", schedule);
  window.addEventListener("pageshow", schedule);
  window.addEventListener("pagehide", suspend);
  document.addEventListener("freeze", suspend);
  document.addEventListener("resume", schedule);
  document.addEventListener("fullscreenchange", schedule);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) suspend();
    else schedule();
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", schedule);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes["plugin-sets.profile"] && menu.matches(":popover-open")) closeMenu();
  });
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id === chrome.runtime.id && message?.channel === "plugin-sets.attach" && message.type === "ping") {
      reply({ alive: true, ready: host.isConnected });
    }
  });
  document.addEventListener("click", (event) => {
    if (event.isTrusted && !event.composedPath().includes(host) &&
      event.target instanceof Element && event.target.closest("button,[role=tab],a")) schedule();
  }, true);
  place();
  globalThis.bundlesComposer = { schedule };
})();
