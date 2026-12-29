import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../extension/composer.js", import.meta.url), "utf8");
const filterSource = await readFile(new URL("../extension/set-filter.js", import.meta.url), "utf8");

class Element {
  constructor(tag = "div") {
    this.tag = tag;
    this.children = [];
    this.attributes = new Map();
    this.events = {};
    this.style = { setProperty(name, value) { this[name] = value; } };
    this.isConnected = true;
    this.value = "";
  }
  attachShadow() {
    this.shadow = new Element();
    this.shadow.controls = new Map([".trigger", ".menu", ".notice", '[role="status"]',
      "[data-cancel]", "[data-bind]", "[data-close]"].map((selector) => [selector, new Element("button")]));
    return this.shadow;
  }
  setAttribute(name, value) { this.attributes.set(name, value); }
  removeAttribute(name) { this.attributes.delete(name); }
  toggleAttribute(name, set) { if (set) this.attributes.set(name, ""); else this.attributes.delete(name); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  addEventListener(name, fn) { this.events[name] = fn; }
  emit(name, event = { isTrusted: true }) { return this.events[name]?.(event); }
  matches(selector) { return selector === ":popover-open" && Boolean(this.open); }
  showPopover() { this.open = true; }
  hidePopover() { this.open = false; }
  querySelector(selector) {
    return this.controls?.get(selector) ||
      (selector === "button:not(:disabled)" ? this.children.find((node) => node.tag === "button" && !node.disabled) ??
        this.children.map((node) => node.querySelector(selector)).find(Boolean) : null);
  }
  replaceChildren(...children) { this.children = children; }
  get firstElementChild() { return this.children[0] ?? null; }
  append(...children) {
    this.children.push(...children);
    for (const child of children) child.isConnected = true;
  }
  after(node) { node.anchor = this; node.isConnected = true; }
  remove() { this.isConnected = false; }
  closest() { return null; }
  focus() {}
  getBoundingClientRect() { return this.rect ?? { left: 20, right: 520, top: 200, bottom: 240, width: 96, height: 32 }; }
  get offsetWidth() { return 200; }
  get offsetHeight() { return 100; }
}

function fixture(initialMode = "\u0420\u0430\u0431\u043e\u0442\u0430", sets = [{ id: "set", name: "\u041f\u043e\u0438\u0441\u043a", members: ["one"] }], items = [
  { id: "one", name: "One", kind: "plugins" },
], results, delays = {}) {
  let editor = new Element();
  editor.id = "prompt-textarea";
  let plus = new Element("button");
  let host;
  let sequence = 0;
  let inserts = 0;
  let insertionSignal;
  let runtimeListeners = 0;
  const applied = [];
  const diagnostics = [];
  const targets = [];
  const mode = new Element("button");
  mode.textContent = initialMode;
  mode.matches = () => true;
  const preview = new Element("button");
  preview.textContent = "\u041e\u0442\u043a\u0440\u044b\u0442\u044c \u043d\u0430 \u0431\u043e\u043a\u043e\u0432\u043e\u0439 \u043f\u0430\u043d\u0435\u043b\u0438";
  preview.isConnected = false;
  const frames = [];
  const observers = [];
  const resizeObservers = [];
  const window = new EventTarget();
  const document = new EventTarget();
  Object.assign(document, {
    hidden: false, body: new Element(), documentElement: new Element(),
    querySelector: (selector) => selector === "[data-ai-extension-bundles]" && host?.isConnected ? host : null,
    querySelectorAll: (selector) => selector === "[editor]" ? [editor] :
      selector.startsWith("#composer-plus-btn") ? [plus] :
      selector.startsWith('[role="tab"]') ? [mode] : selector === "button" && preview.isConnected ? [preview] : [],
    createElement: (tag) => {
      const element = new Element(tag);
      if (!host) { host = element; host.isConnected = false; }
      return element;
    },
  });
  const location = { href: "https://chatgpt.com/c/one", pathname: "/c/one" };
  const runtime = {
    id: "fixture", onMessage: { addListener() { runtimeListeners++; } },
    async sendMessage({ type, ...message }) {
      if (type === "recordDiagnostic") {
        diagnostics.push(message);
        return { saved: true };
      }
      if (type === "getSet") { if (delays.getSet) await delays.getSet; return { items }; }
      if (type === "learn") { if (delays.learn) await delays.learn; return { saved: true }; }
      return { profile: { revision: 1, sets, plugins: items.filter((item) => item.kind === "plugins"),
        skills: items.filter((item) => item.kind === "skills"), links: items.filter((item) => item.kind === "links"),
        prompts: items.filter((item) => item.kind === "prompts") } };
    },
  };
  const env = vm.createContext({
    document, window, location, Element, AbortController,
    innerWidth: 800, innerHeight: 600,
    MutationObserver: class {
      constructor(handler) {
        this.handler = handler;
        this.targets = new Map();
        observers.push(this);
      }
      observe(target, options) { this.targets.set(target, options); }
      disconnect() { this.targets.clear(); }
    },
    ResizeObserver: class {
      constructor(handler) { this.handler = handler; this.targets = new Set(); resizeObservers.push(this); }
      observe(node) { this.targets.add(node); }
      disconnect() { this.targets.clear(); }
    },
    requestAnimationFrame: (fn) => frames.push(fn),
    matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
    chrome: { runtime, storage: { onChanged: { addListener() {} } } },
    bundlesNativeMenu: {
      bindSelector: "[editor]", usableEditor: (node) => node?.isConnected, isVisible: (node) => node.isConnected,
      insert(target, item, { signal }) {
        targets.push(target);
        inserts++;
        insertionSignal = signal;
        applied.push(item.id);
        if (results) return Promise.resolve(typeof results[item.id] === "object" ? results[item.id] : { kind: results[item.id] ?? "added" });
        return new Promise((resolve) => signal.addEventListener("abort", () => resolve({ kind: "stopped" }), { once: true }));
      },
    },
  });
  function run() { vm.runInContext(filterSource, env); vm.runInContext(source, env); }
  function flush() { while (frames.length) frames.shift()(); }
  function replace() {
    editor.isConnected = false;
    plus.isConnected = false;
    editor = Object.assign(new Element(), { id: "prompt-textarea" });
    plus = new Element("button");
    location.href = "https://chatgpt.com/c/" + ++sequence;
    window.dispatchEvent(new Event("popstate"));
    flush();
  }
  return { run, flush, replace, document, window, applied, diagnostics, targets, editor: () => editor, host: () => host, anchor: () => plus,
    mutate(target, records) {
      for (const observer of observers) {
        if (observer.targets.has(target)) observer.handler(records);
      }
      flush();
    },
    resizeTarget(node) {
      for (const observer of resizeObservers) {
        if (observer.targets.has(node)) observer.handler([{ target: node }]);
      }
      flush();
    },
    resize(width) {
      env.innerWidth = width;
      window.dispatchEvent(new Event("resize"));
      flush();
    },
    setWideEditor() { editor.rect = { ...editor.getBoundingClientRect(), left: 50, right: 750, width: 700 }; },
    showPreview() {
      const rect = { left: 350, right: 700, top: 350, bottom: 430, width: 350, height: 80 };
      editor.rect = rect;
      plus.rect = { ...rect, top: 404, bottom: 436, height: 32, width: 32 };
      preview.isConnected = true;
      window.dispatchEvent(new Event("resize"));
      flush();
    },
    setMode(text) { mode.textContent = text; window.dispatchEvent(new Event("popstate")); flush(); },
    navigate(pathname) {
      Object.assign(location, { pathname, href: "https://chatgpt.com" + pathname });
      window.dispatchEvent(new Event("popstate"));
      flush();
    },
    setScrollableDraft() {
      const form = new Element("form");
      const controls = new Element();
      const inputFrame = new Element();
      form.append(inputFrame, controls);
      inputFrame.append(editor);
      controls.append(plus);
      plus.parentElement = controls;
      form.contains = (node) => node === editor || node === plus;
      inputFrame.contains = (node) => node === editor;
      editor.closest = (selector) => selector === "form" ? form : selector.startsWith("form,") ? inputFrame : null;
      plus.closest = (selector) => selector.startsWith("form") ? form : null;
      form.rect = { left: 20, right: 720, top: 290, bottom: 570, width: 700, height: 280 };
      editor.rect = { ...form.rect, top: 305, bottom: 520, height: 215 };
      inputFrame.getBoundingClientRect = () => editor.rect;
      plus.rect = { left: 32, right: 64, top: 525, bottom: 557, width: 32, height: 32 };
    },
    scrollDraft() {
      editor.rect = { ...editor.rect, top: 65, bottom: 280 };
      window.dispatchEvent(new Event("scroll"));
      flush();
    },
    signal: () => insertionSignal, inserts: () => inserts, listeners: () => runtimeListeners };
}

test("reinjection registers once, and a route change reattaches the same button to the new composer", () => {
  const page = fixture();
  page.run();
  const buttonHost = page.host();
  assert.equal(buttonHost.anchor, page.anchor());
  page.run();
  page.flush();
  assert.equal(page.listeners(), 1);
  page.replace();
  assert.equal(page.host(), buttonHost);
  assert.equal(buttonHost.anchor, page.anchor());
});

test("unavailable plugins and skills are reported and the mixed set continues in its original order", async () => {
  const items = [
    { id: "missing", kind: "plugins", name: "\u041d\u0435\u0434\u043e\u0441\u0442\u0443\u043f\u043d\u044b\u0439 \u043f\u043b\u0430\u0433\u0438\u043d" },
    { id: "skill", kind: "skills", name: "skill-creator" },
    { id: "link", kind: "links", name: "\u041c\u0430\u0442\u0435\u0440\u0438\u0430\u043b\u044b \u043f\u0440\u043e\u0435\u043a\u0442\u0430" },
    { id: "prompt", kind: "prompts", name: "\u041f\u0440\u043e\u043c\u043f\u0442" },
    { id: "last", kind: "plugins", name: "\u041f\u043e\u0441\u043b\u0435\u0434\u043d\u0438\u0439 \u043f\u043b\u0430\u0433\u0438\u043d" },
  ];
  const page = fixture("\u0427\u0430\u0442", [{ id: "set", name: "\u0422\u0435\u0441\u0442", members: items.map(({ id }) => id) }], items,
    { missing: "skipped", skill: "skipped" });
  page.run();
  const shadow = page.host().shadow;
  shadow.querySelector(".trigger").emit("click");
  await new Promise(setImmediate);
  const [header, list] = shadow.querySelector(".menu").children;
  const [search] = header.children[1].children;
  search.value = "\u043c\u0430\u0442\u0435\u0440\u0438\u0430\u043b\u044b";
  search.emit("input");
  list.querySelector("button:not(:disabled)").emit("click");
  await new Promise(setImmediate);
  assert.deepEqual(page.applied, ["missing", "skill", "link", "prompt", "last"]);
  assert.equal(shadow.querySelector('[role="status"]').textContent,
    "Added: 3. Already in draft: 0. Skipped (2): \u041d\u0435\u0434\u043e\u0441\u0442\u0443\u043f\u043d\u044b\u0439 \u043f\u043b\u0430\u0433\u0438\u043d, skill-creator.");
});

test("an ordinary chat without mode tabs places Bundles above the input and Work puts it beside plus", () => {
  const page = fixture("");
  page.run();
  const host = page.host();
  assert.equal(host.hasAttribute("data-fallback"), true);
  assert.equal(host.style.left, "20px");
  assert.equal(host.style.top, "160px");
  assert.equal(host.anchor, undefined);
  page.setMode("\u0420\u0430\u0431\u043e\u0442\u0430");
  assert.equal(page.host(), host);
  assert.equal(host.hasAttribute("data-fallback"), false);
  assert.equal(host.anchor, page.anchor());
});

test("the chat column can move the form and open menu without resizing the editor", async () => {
  const page = fixture("");
  const column = new Element("main");
  page.editor().parentElement = Object.assign(new Element(), { parentElement: column });
  page.run();
  const host = page.host();
  host.shadow.querySelector(".trigger").emit("click");
  await new Promise(setImmediate);
  const menu = host.shadow.querySelector(".menu");
  for (const shift of [160, 0, 80, 0]) {
    page.editor().rect = { left: 20 + shift, right: 520 + shift, top: 200, bottom: 240, width: 500, height: 40 };
    page.anchor().rect = { ...page.editor().rect, left: 30 + shift, width: 32 };
    page.resizeTarget(column);
    assert.equal(page.host(), host);
    assert.equal(host.style.left, 30 + shift + "px");
    assert.equal(menu.style.left, 28 + shift + "px");
    assert.equal(menu.open, true);
  }
  page.replace();
  page.anchor().rect = { ...page.anchor().getBoundingClientRect(), left: 100 };
  page.resizeTarget(column);
  assert.equal(host.style.left, "20px", "the old column is no longer observed");
});

test("browser Codex keeps Bundles beside plus when the draft scrolls inside the composer", async () => {
  const page = fixture("");
  page.setScrollableDraft();
  page.navigate("/local/session");
  page.run();
  const host = page.host();
  assert.equal(host.anchor, page.anchor());
  assert.equal(host.hasAttribute("data-fallback"), false);
  assert.equal(host.style.position, undefined);
  const trigger = host.shadow.querySelector(".trigger");
  trigger.rect = { left: 64, top: 525, width: 96, height: 32 };
  trigger.emit("click");
  await new Promise(setImmediate);
  const menu = host.shadow.querySelector(".menu");
  assert.equal(menu.style.bottom, "318px");
  page.scrollDraft();
  assert.equal(host.hasAttribute("data-fallback"), false);
  assert.equal(menu.open, true);
  assert.equal(menu.style.bottom, "318px");
  page.navigate("/c/conversation");
  assert.equal(page.host(), host);
  assert.equal(host.hasAttribute("data-fallback"), true);
  assert.equal(host.style.position, "fixed");
});

test("image preview keeps the launcher by the editor and the list above the input", async () => {
  const page = fixture("");
  page.showPreview();
  page.run();
  const host = page.host();
  assert.equal(host.style.left, "246px");
  assert.equal(host.style.top, "404px");
  const trigger = host.shadow.querySelector(".trigger");
  trigger.rect = { left: 246, top: 404, bottom: 436, width: 96, height: 32 };
  trigger.emit("click");
  await new Promise(setImmediate);
  const menu = host.shadow.querySelector(".menu");
  assert.equal(menu.style.bottom, "258px");
  assert.equal(menu.style["--menu-room"], "334px");
  assert.equal(menu.children[0].children[0].textContent, "Saved bundles");
  assert.equal(menu.style.left, "358px");
  assert.equal(menu.style.width, "334px");
  assert.equal(menu.children[1].className, "bundle-list");
});

test("the set menu follows the composer width and combines text with multi-tag filters", async () => {
  const sets = [
    { id: "work", name: "\u041f\u043e\u0438\u0441\u043a \u043f\u043e \u0440\u0430\u0431\u043e\u0442\u0435", members: ["one"], tags: ["\u0420\u0430\u0431\u043e\u0442\u0430"] },
    { id: "learn", name: "\u041f\u043e\u0438\u0441\u043a \u0434\u043b\u044f \u0443\u0447\u0451\u0431\u044b", members: ["one"], tags: ["\u0423\u0447\u0451\u0431\u0430"] },
    { id: "none", name: "\u041f\u043e\u0438\u0441\u043a \u0431\u0435\u0437 \u043a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u0438", members: ["one"] },
    { id: "report", name: "\u041e\u0442\u0447\u0451\u0442", members: ["one"], tags: ["\u0440\u0430\u0431\u043e\u0442\u0430"] },
  ];
  const page = fixture("\u0420\u0430\u0431\u043e\u0442\u0430", sets);
  page.setWideEditor();
  page.run();
  const shadow = page.host().shadow;
  shadow.querySelector(".trigger").emit("click");
  await new Promise(setImmediate);
  const menu = shadow.querySelector(".menu");
  assert.equal(menu.style.left, "58px");
  assert.equal(menu.style.width, "684px");
  assert.equal(menu.hasAttribute("data-wide"), true);
  const [header, list] = menu.children;
  const [search, tags] = header.children[1].children;
  assert.deepEqual(tags.children.map((button) => button.textContent), ["\u0420\u0430\u0431\u043e\u0442\u0430", "\u0423\u0447\u0451\u0431\u0430", "Untagged"]);
  const titles = () => list.children.map((row) => row.children[0].textContent);
  tags.children[0].emit("click");
  tags.children[1].emit("click");
  search.value = "\u041f\u041e\u0418\u0421\u041a";
  search.emit("input");
  assert.deepEqual(titles(), ["\u041f\u043e\u0438\u0441\u043a \u043f\u043e \u0440\u0430\u0431\u043e\u0442\u0435", "\u041f\u043e\u0438\u0441\u043a \u0434\u043b\u044f \u0443\u0447\u0451\u0431\u044b"]);
  tags.children[2].emit("click");
  assert.deepEqual(titles(), ["\u041f\u043e\u0438\u0441\u043a \u043f\u043e \u0440\u0430\u0431\u043e\u0442\u0435", "\u041f\u043e\u0438\u0441\u043a \u0434\u043b\u044f \u0443\u0447\u0451\u0431\u044b", "\u041f\u043e\u0438\u0441\u043a \u0431\u0435\u0437 \u043a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u0438"]);
  page.resize(680);
  assert.equal(menu.hasAttribute("data-wide"), false);
  assert.equal(menu.style.width, "612px");
});

for (const interrupt of ["hide", "replace"]) {
  test(`an in-flight set stops on ${interrupt} and does not reappear in the next context`, async () => {
    const page = fixture();
    page.run();
    const shadow = page.host().shadow;
    shadow.querySelector(".trigger").emit("click");
    await new Promise(setImmediate);
    shadow.querySelector(".menu").children[1].querySelector("button:not(:disabled)").emit("click");
    await new Promise(setImmediate);
    assert.equal(page.inserts(), 1);
    if (interrupt === "hide") {
      page.document.hidden = true;
      page.document.dispatchEvent(new Event("visibilitychange"));
      page.document.hidden = false;
      page.window.dispatchEvent(new Event("pageshow"));
      page.flush();
    } else page.replace();
    await new Promise(setImmediate);
    assert.equal(page.signal().aborted, true);
    assert.equal(page.inserts(), 1);
    assert.equal(shadow.querySelector(".notice").open, false);
    assert.equal(shadow.querySelector(".trigger").disabled, false);
  });
}

for (const [path, hint] of [
  ["/", "\u041f\u043e\u0440\u0443\u0447\u0438\u0442\u0435 \u0447\u0442\u043e \u0443\u0433\u043e\u0434\u043d\u043e"],
  ["/library", "\u0421\u043f\u0440\u043e\u0441\u0438\u0442\u0435 \u043e\u0431 \u044d\u0442\u043e\u043c \u0444\u0430\u0439\u043b\u0435"],
  ["/space/file/example", "Ask about this file"],
  ["/space/page_example", "\u0420\u0430\u0431\u043e\u0442\u0430\u0439\u0442\u0435 \u0441 \u044d\u0442\u043e\u0439 \u0441\u0442\u0440\u0430\u043d\u0438\u0446\u0435\u0439"],
  ["/space/local-page-123", "\u0420\u0430\u0431\u043e\u0442\u0430\u0439\u0442\u0435 \u0441 \u044d\u0442\u043e\u0439 \u0441\u0442\u0440\u0430\u043d\u0438\u0446\u0435\u0439"],
]) {
  test(`the launcher clears the whole native panel on ${path}`, () => {
    const page = fixture("");
    page.navigate(path);
    const editor = page.editor();
    editor.setAttribute("placeholder", hint);
    const panel = new Element();
    panel.rect = { left: 20, right: 520, top: 145, bottom: 240, width: 500, height: 95 };
    editor.rect = { ...panel.rect, top: 200, height: 40 };
    editor.parentElement = panel;
    const original = { ...panel.rect };
    page.run();
    assert.equal(page.host().style.top, "105px");
    assert.deepEqual(panel.rect, original);
    assert.equal(panel.style.position, undefined);
  });
}

test("a conversation without a composer uses the main column's lower left and recovers on navigation", () => {
  const page = fixture("");
  const main = new Element();
  main.rect = { left: 160, right: 800 };
  page.document.querySelector = (selector) => selector.startsWith("main,") ? main : null;
  page.editor().isConnected = false;
  page.anchor().isConnected = false;
  page.run();
  assert.equal(page.host().style.left, "172px");
  assert.equal(page.host().style.bottom, "18px");
  page.replace();
  assert.equal(page.host().style.top, "160px");
  assert.equal(page.host().style.bottom, "auto");
});

test("the task dialog owns the launcher and receives only text from a mixed set", async () => {
  const items = [{ id: "app", name: "App", kind: "plugins" }, { id: "link", name: "Link", kind: "links" },
    { id: "text", name: "Text", kind: "prompts" }];
  const page = fixture("\u0420\u0430\u0431\u043e\u0442\u0430", [{ id: "set", name: "Mixed", members: items.map((item) => item.id) }], items, {});
  page.run();
  const dialog = new Element();
  dialog.setAttribute("aria-label", "\u0417\u0430\u043f\u043b\u0430\u043d\u0438\u0440\u043e\u0432\u0430\u0442\u044c \u0437\u0430\u0434\u0430\u0447\u0443");
  dialog.rect = { left: 50, top: 50, width: 700, height: 440 };
  const cancel = new Element("button");
  cancel.textContent = "\u041e\u0442\u043c\u0435\u043d\u0430";
  cancel.rect = { left: 590, top: 440, height: 40 };
  const instructions = new Element("textarea");
  instructions.setAttribute("placeholder", "\u0418\u043d\u0441\u0442\u0440\u0443\u043a\u0446\u0438\u0438…");
  const title = new Element("textarea");
  title.setAttribute("placeholder", "\u041d\u0430\u0437\u0432\u0430\u043d\u0438\u0435");
  dialog.querySelectorAll = (selector) => selector === "button" ? [cancel] : [title, instructions];
  const documentQuery = page.document.querySelectorAll;
  page.document.querySelectorAll = (selector) => selector.startsWith("dialog,") && dialog.isConnected ? [dialog] : documentQuery(selector);
  page.host().offsetParent = dialog;
  page.resize(800);
  assert.ok(dialog.children.includes(page.host()));
  assert.equal(page.host().style.left, "16px");
  assert.equal(page.host().style.top, "394px");
  const ui = page.host().shadow;
  ui.querySelector(".trigger").emit("click");
  await new Promise(setImmediate);
  ui.querySelector(".menu").children[1].querySelector("button:not(:disabled)").emit("click");
  await new Promise(setImmediate);
  assert.deepEqual(page.applied, ["link", "text"]);
  assert.deepEqual(page.targets, [instructions, instructions]);
  assert.match(ui.querySelector('[role="status"]').textContent, /Skipped \(1\): App/);
  dialog.isConnected = false;
  page.resize(800);
  assert.equal(page.host().hasAttribute("data-task"), false);
  assert.equal(page.host().anchor, page.anchor());
});

function spaceViewer(path, hint, label) {
  const page = fixture("");
  page.navigate(path);
  const editor = page.editor();
  editor.setAttribute("placeholder", hint);
  editor.id = "";
  editor.rect = { left: 260, top: 400, right: 710, bottom: 472, width: 450, height: 72 };
  const tool = new Element("button");
  tool.textContent = label;
  const toolbar = new Element();
  toolbar.rect = { left: 195, right: 775, top: 355, bottom: 400, width: 580, height: 45 };
  tool.parentElement = toolbar;
  const docEditor = new Element();
  const query = page.document.querySelectorAll;
  page.document.querySelectorAll = (selector) => {
    if (selector === 'button,[role="button"],[role="combobox"]') return tool.isConnected ? [tool] : [];
    if (selector === "[editor]") return [docEditor, editor];
    return query(selector);
  };
  page.run();
  return { page, toolbar, tool, editor };
}

test("the image launcher clears the full editing toolbar and adapts when the side gutters disappear", () => {
  const { page, toolbar, tool } = spaceViewer("/space/file/img", "\u0421\u043f\u0440\u043e\u0441\u0438\u0442\u0435 \u043e\u0431 \u044d\u0442\u043e\u043c \u0444\u0430\u0439\u043b\u0435", "\u0423\u0434\u0430\u043b\u0438\u0442\u044c \u0444\u043e\u043d");
  assert.equal(page.host().style.left, "91px");
  assert.equal(page.host().style.top, "361.5px");
  toolbar.rect = { ...toolbar.rect, left: 8, width: 767 };
  page.resize(800);
  assert.equal(page.host().style.top, "315px");
  tool.isConnected = false;
  page.resize(800);
  assert.equal(page.host().style.top, "360px");
});

test("slides sharing a page URL place the launcher left of the chat below the slide, or inline when narrow", () => {
  const { page, editor } = spaceViewer("/space/page_deck", "\u0420\u0430\u0431\u043e\u0442\u0430\u0439\u0442\u0435 \u0441 ChatGPT", "Present");
  assert.equal(page.host().style.left, "156px");
  assert.equal(page.host().style.top, "408px");
  editor.rect = { ...editor.rect, left: 10, right: 795 };
  page.anchor().rect = { left: 16, right: 48, top: 436, bottom: 468, width: 32, height: 32 };
  page.resize(800);
  assert.equal(page.host().anchor, page.anchor());
  assert.equal(page.host().hasAttribute("data-fallback"), false);
});

test("the fullscreen cloud browser clears the title and input as one panel and adapts when the viewport narrows", async () => {
  const page = fixture("", undefined, undefined, { one: "added" });
  const editor = page.editor();
  const plus = page.anchor();
  const panel = new Element("form");
  const region = new Element("section");
  const title = new Element("h2");
  title.textContent = "\u041b\u044e\u0431\u043e\u0435 \u043d\u0430\u0437\u0432\u0430\u043d\u0438\u0435 \u0440\u0430\u0437\u0433\u043e\u0432\u043e\u0440\u0430";
  title.matches = (selector) => selector === 'h1,h2,h3,h4,h5,h6,[role="heading"]';
  title.rect = { left: 451, right: 700, top: 484, bottom: 505, width: 249, height: 21 };
  region.setAttribute("aria-labelledby", "conversation-caption");
  region.contains = (node) => [editor, plus, panel].includes(node);
  region.querySelectorAll = () => [];
  page.document.getElementById = (id) => id === "conversation-caption" ? title : null;
  const exit = new Element("button");
  exit.setAttribute("aria-label", "\u041f\u0435\u0440\u0435\u043a\u043b\u044e\u0447\u0438\u0442\u044c \u0440\u0435\u0436\u0438\u043c");
  exit.textContent = "\u0412\u0435\u0440\u043d\u0443\u0442\u044c\u0441\u044f \u043a \u043f\u0440\u0435\u0436\u043d\u0435\u043c\u0443 \u0432\u0438\u0434\u0443";
  const video = new Element("video");
  const browserHeading = new Element("h2");
  browserHeading.textContent = "\u041e\u0431\u043b\u0430\u0447\u043d\u044b\u0439 \u0431\u0440\u0430\u0443\u0437\u0435\u0440";
  const browser = new Element();
  browser.setAttribute("aria-label", "\u041e\u0431\u043b\u0430\u0447\u043d\u044b\u0439 \u0431\u0440\u0430\u0443\u0437\u0435\u0440");
  browser.contains = (node) => node === video;
  const browserOverlay = new Element();
  browser.closest = (selector) => selector === '[role="presentation"]' ? browserOverlay : null;
  const nativeFullscreen = new Element("button");
  nativeFullscreen.textContent = "\u0412\u0435\u0440\u043d\u0443\u0442\u044c\u0441\u044f \u043a \u043f\u0440\u0435\u0436\u043d\u0435\u043c\u0443 \u0432\u0438\u0434\u0443";
  browserOverlay.querySelectorAll = (selector) => {
    if (selector === 'h1,h2,h3,h4,h5,h6,[role="heading"]') return [browserHeading];
    if (selector === 'button,[role="button"]') return [exit];
    if (selector === '[role="tabpanel"]') return [browser];
    return [];
  };
  editor.setAttribute("aria-label", "\u041f\u043e\u043b\u0435 \u0434\u043b\u044f \u0441\u043e\u043e\u0431\u0449\u0435\u043d\u0438\u044f");
  const placeholder = new Element("p");
  placeholder.setAttribute("data-placeholder", "\u0420\u0430\u0431\u043e\u0442\u0430\u0439\u0442\u0435 \u0441 ChatGPT");
  editor.querySelector = (selector) => selector === "[data-placeholder]" ? placeholder : null;
  editor.querySelectorAll = () => [];
  editor.value = "\u0421\u043e\u0445\u0440\u0430\u043d\u0451\u043d\u043d\u044b\u0439 \u0447\u0435\u0440\u043d\u043e\u0432\u0438\u043a";
  const pageRegion = new Element("section");
  pageRegion.rect = { left: 52, right: 1314, top: 0, bottom: 600, width: 1262, height: 600 };
  pageRegion.setAttribute("aria-label", "\u041e\u0431\u043b\u0430\u0447\u043d\u044b\u0439 \u0431\u0440\u0430\u0443\u0437\u0435\u0440");
  pageRegion.contains = () => true;
  pageRegion.querySelectorAll = () => [browserHeading];
  const innerRegion = new Element("section");
  innerRegion.setAttribute("aria-label", "\u041f\u043e\u043b\u0435 \u0441\u043e\u043e\u0431\u0449\u0435\u043d\u0438\u044f");
  innerRegion.contains = (node) => [editor, plus].includes(node);
  innerRegion.querySelectorAll = () => [];
  innerRegion.parentElement = region;
  region.parentElement = pageRegion;
  region.closest = () => region;
  pageRegion.closest = () => pageRegion;
  editor.closest = (selector) => selector === 'section,[role="region"]' ? innerRegion : selector.startsWith("form") ? panel : null;
  plus.closest = editor.closest;
  panel.contains = (node) => node === editor || node === plus;
  let fullscreenMounted = false;
  const query = page.document.querySelectorAll;
  page.document.querySelectorAll = (selector) => {
    if (selector === '[role="tabpanel"]') return fullscreenMounted ? [browser] : [];
    if (selector === 'button,[role="button"]') return [nativeFullscreen, ...(fullscreenMounted ? [exit] : [])];
    return query(selector);
  };
  const main = new Element("main");
  main.rect = { left: 55 };
  const find = page.document.querySelector;
  page.document.querySelector = (selector) => selector === 'main,[role="main"]' ? main : find(selector);
  function layout({ left, right, top }) {
    region.rect = { left, right, top, bottom: top + 96, width: right - left, height: 96 };
    panel.rect = { left: left + 14, right: right - 14, top: top + 50, bottom: top + 96, width: right - left - 28, height: 46 };
    innerRegion.rect = panel.rect;
    plus.rect = { left: left + 14, right: left + 46, top: top + 54, bottom: top + 86, width: 32, height: 32 };
  }
  layout({ left: 397, right: 969, top: 473 });
  page.resize(1314);
  page.run();
  const launcher = page.host();
  const trigger = launcher.shadow.querySelector(".trigger");
  assert.equal(launcher.style.left, "411px");
  assert.equal(launcher.style.top, "483px");
  // The overlay can first appear while a response is still being processed.
  placeholder.setAttribute("data-placeholder", "\u041e\u0431\u0440\u0430\u0431\u043e\u0442\u043a\u0430…");
  fullscreenMounted = true;
  page.mutate(page.document.body, [{ target: page.document.body, addedNodes: [browserOverlay], removedNodes: [] }]);
  assert.equal(Number.parseInt(launcher.style.left) + trigger.getBoundingClientRect().width, 389);
  assert.equal(launcher.style.top, "479px");
  trigger.emit("click");
  await new Promise(setImmediate);
  assert.equal(launcher.shadow.querySelector(".menu").open, true);
  assert.equal(editor.value, "\u0421\u043e\u0445\u0440\u0430\u043d\u0451\u043d\u043d\u044b\u0439 \u0447\u0435\u0440\u043d\u043e\u0432\u0438\u043a");

  // The processing state may temporarily leave only the composer controls visible.
  editor.isConnected = false;
  page.mutate(page.document.body, [{ target: panel, addedNodes: [], removedNodes: [editor] }]);
  assert.equal(launcher.shadow.querySelector(".menu").open, false);
  assert.equal(Number.parseInt(launcher.style.left) + trigger.getBoundingClientRect().width, 389);
  assert.equal(launcher.style.top, "479px");
  editor.isConnected = true;
  placeholder.setAttribute("data-placeholder", "\u0420\u0430\u0431\u043e\u0442\u0430\u0439\u0442\u0435 \u0441 ChatGPT");
  page.mutate(page.document.body, [{ target: panel, addedNodes: [editor], removedNodes: [] }]);
  assert.equal(Number.parseInt(launcher.style.left) + trigger.getBoundingClientRect().width, 389);

  layout({ left: 70, right: 510, top: 473 });
  page.resize(530);
  assert.equal(launcher.anchor, plus);
  assert.equal(launcher.hasAttribute("data-compact"), true);
  assert.equal(page.host(), launcher);
  assert.equal(editor.value, "\u0421\u043e\u0445\u0440\u0430\u043d\u0451\u043d\u043d\u044b\u0439 \u0447\u0435\u0440\u043d\u043e\u0432\u0438\u043a");

  exit.textContent = "";
  exit.setAttribute("title", "Enter full screen");
  page.document.dispatchEvent(new Event("fullscreenchange"));
  page.flush();
  assert.equal(launcher.hasAttribute("data-compact"), false);
  assert.equal(launcher.style.top, "483px");
});

test("Dot keeps the launcher beside its attachment button as the editor moves and the window narrows", async () => {
  const page = fixture("");
  const editor = page.editor();
  const plus = page.anchor();
  const panel = new Element();
  panel.rect = { left: 100, right: 868, top: 460, bottom: 512, width: 768, height: 52 };
  panel.contains = (node) => node === editor || node === plus;
  plus.rect = { left: 108, right: 144, top: 468, bottom: 504, width: 36, height: 36 };
  // After insertion, the full launcher can push the editor beyond the geometric plus search.
  editor.rect = { left: 247, right: 770, top: 473, bottom: 499, width: 523, height: 26 };
  editor.closest = (selector) => selector.startsWith('[role="presentation"]:has(') ? panel : null;
  editor.value = "\u0427\u0435\u0440\u043d\u043e\u0432\u0438\u043a Dot";
  page.resize(1100);
  page.navigate("/dots/example");
  page.run();

  const launcher = page.host();
  assert.equal(launcher.anchor, plus);
  assert.equal(launcher.hasAttribute("data-dot"), true);
  assert.equal(launcher.hasAttribute("data-fallback"), false);
  assert.equal(launcher.hasAttribute("data-compact"), false);
  launcher.shadow.querySelector(".trigger").emit("click");
  await new Promise(setImmediate);
  assert.equal(launcher.shadow.querySelector(".menu").open, true);
  assert.equal(editor.value, "\u0427\u0435\u0440\u043d\u043e\u0432\u0438\u043a Dot");

  panel.rect = { ...panel.rect, right: 480, width: 380 };
  page.resize(500);
  assert.equal(launcher.hasAttribute("data-compact"), true);
  assert.equal(page.host(), launcher);
  assert.equal(editor.value, "\u0427\u0435\u0440\u043d\u043e\u0432\u0438\u043a Dot");

  page.navigate("/c/ordinary");
  assert.equal(launcher.hasAttribute("data-dot"), false);
  assert.equal(launcher.hasAttribute("data-compact"), false);
  assert.equal(launcher.hasAttribute("data-fallback"), true);
  assert.equal(launcher.shadow.querySelector(".menu").open, false);
});

test("a partial insertion reports counts and a known code without names or draft text", async () => {
  const sets = [{ id: "private", name: "Private set", members: ["one", "two"] }];
  const items = [{ id: "one", name: "Private plugin", kind: "plugins" }, { id: "two", name: "Private prompt", kind: "prompts" }];
  const page = fixture("\u0420\u0430\u0431\u043e\u0442\u0430", sets, items, { one: "added", two: "skipped" });
  page.run();
  const ui = page.host().shadow;
  ui.querySelector(".trigger").emit("click");
  await new Promise(setImmediate);
  ui.querySelector(".menu").children[1].querySelector("button:not(:disabled)").emit("click");
  await new Promise(setImmediate);
  const [{ type, surface, code, metrics }] = page.diagnostics;
  assert.equal(type, undefined);
  assert.equal(surface, "work");
  assert.equal(code, "INSERT_PARTIAL");
  assert.deepEqual([metrics.added, metrics.present, metrics.skipped], [1, 0, 1]);
  assert.doesNotMatch(JSON.stringify(page.diagnostics), /Private|https:/);
});

for (const gap of ["getSet","learn"]) {
  test("a genuine edit in the async " + gap + " gap stops later set items", async () => {
    let release;
    const delay = new Promise(resolve => { release = resolve; });
    const sets = [{id:"set",name:"Two",members:["one","two"]}];
    const items = [{id:"one",name:"One",kind:"plugins"},{id:"two",name:"Two",kind:"prompts"}];
    const page = fixture("\u0420\u0430\u0431\u043e\u0442\u0430", sets, items, {one:{kind:"added",learned:{tag:"div"}},two:"added"}, {[gap]:delay});
    page.run();
    const shadow=page.host().shadow;
    shadow.querySelector(".trigger").emit("click");
    await new Promise(setImmediate);
    shadow.querySelector(".menu").children[1].querySelector("button:not(:disabled)").emit("click");
    await new Promise(setImmediate);
    const expected = gap === "getSet" ? 0 : 1;
    assert.equal(page.inserts(),expected);
    const event = new Event("beforeinput");
    Object.defineProperty(event,"isTrusted",{value:true});
    Object.defineProperty(event,"target",{value:page.editor()});
    page.window.dispatchEvent(event);
    release();
    await new Promise(setImmediate);
    await new Promise(setImmediate);
    assert.equal(page.inserts(),expected);
  });
}
