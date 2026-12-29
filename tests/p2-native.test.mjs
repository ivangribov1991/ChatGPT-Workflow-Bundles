import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { parseProfile, PROFILE_KEY } from "../extension/profile.mjs";
import { createProfileStore } from "../extension/storage.mjs";

const source = await readFile(new URL("../extension/native-menu.js", import.meta.url), "utf8");

class TextNode {
  constructor(data) { this.nodeType = 3; this.data = data; }
  get textContent() { return this.data; }
  get length() { return this.data.length; }
}

class Node {
  constructor(tag, attributes = {}, children = []) {
    this.nodeType = 1;
    this.localName = tag;
    this.tagName = tag.toUpperCase();
    this.attributes = Object.entries(attributes).map(([name, value]) => ({ name, value }));
    this.childNodes = children;
    this.classList = (attributes.class || "").split(/\s+/).filter(Boolean);
    this.classList.contains = (name) => this.classList.includes(name);
    this.parentElement = { localName: "div" };
    this.isConnected = true;
  }
  get children() { return this.childNodes.filter((child) => child.nodeType === 1); }
  get textContent() { return this.childNodes.map((child) => child.textContent).join(""); }
  get lastChild() { return this.childNodes.at(-1); }
  get lastElementChild() { return this.childNodes.findLast((child) => child.nodeType === 1); }
  getAttribute(key) { return this.attributes.find(({ name }) => name === key)?.value ?? null; }
  matches(selector) {
    return selector === this.localName || selector.split(",").some((part) => {
      if (part === this.localName) return true;
      const match = /^\[([\w-]+)(?:="([\w-]+)")?\]$/.exec(part);
      return match && this.getAttribute(match[1]) !== null && (!match[2] || this.getAttribute(match[1]) === match[2]);
    });
  }
  closest(selector) { return selector.includes("[inert]") && this.getAttribute("inert") !== null ? this : null; }
  getClientRects() { return [this.getBoundingClientRect()]; }
  getBoundingClientRect() { return { height: 36, width: 300, left: 20, right: 320, top: 100, bottom: 136 }; }
  contains(child) { return this.childNodes.includes(child) ||
    this.children.some((element) => element.contains(child)); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  querySelectorAll(selector) {
    const found = [];
    for (const child of this.childNodes.filter((node) => node.nodeType === 1)) {
      if (child.matches(selector) || selector.includes("[data-mention-type]") && child.getAttribute("data-mention-type") === "app" ||
        selector.includes("[data-uri]") && child.getAttribute("data-uri") ||
        selector.startsWith("span,") && child.localName === "span") found.push(child);
      found.push(...child.querySelectorAll(selector));
    }
    return found;
  }
}

function trailingBreak() {
  return new Node("br", { class: "ProseMirror-trailingBreak" });
}

function emptyParagraph(withGhost = false) {
  const ghost = new Node("span", { class: "select-none ProseMirror-widget", "data-cumberbatch": "",
    inert: "", "aria-hidden": "true", contenteditable: "false" },
  [new Node("span", { class: "cumberbatch-content" },
    [new Node("p", {}, [new Node("span", {}, [new TextNode("Suggested follow-up, not a draft")])])])]);
  return new Node("p", { "data-empty-paragraph": "true",
    ...(withGhost ? { "data-placeholder": "\u0420\u0430\u0431\u043e\u0442\u0430\u0439\u0442\u0435 \u0441 ChatGPT", class: "placeholder before:composer-placeholder" } : {}) },
  [...(withGhost ? [ghost, new Node("img", { class: "ProseMirror-separator", alt: "" })] : []), trailingBreak()]);
}

function setup(makeMenu, { earlyChoice, refreshEditor, controlled, asyncSkill, mixedMenu = false,
  currentWeb = false, dot = false, paragraphs, changeWhileWaiting, lossyText, delayedText, codex = false } = {}) {
  const editor = new Node("div", currentWeb ? { "data-composer-markdown": "", ...(codex ? {"data-codex-composer":"true",role:"textbox","aria-multiline":"true"} : {}) } : {}, paragraphs || [new TextNode("\u0427\u0435\u0440\u043d\u043e\u0432\u0438\u043a")]);
  let rows = [];
  let menuClicks = 0;
  let time = 0;
  let selection;
  let activeKind;
  function textNodes(node) {
    return node.nodeType === 3 ? [node] : node.childNodes.flatMap(textNodes);
  }
  function confirm(row, method) {
    const event = new Event(method === "Enter" ? "keydown" : "pointerdown");
    Object.defineProperty(event, "isTrusted", { value: true });
    event.key = method;
    event.composedPath = () => [row];
    window.dispatchEvent(event);
    row.click();
  }
  const document = {
    activeElement: null,
    querySelectorAll() { return rows; },
    getElementById(id) { return id === "skill-options" ? { contains: (row) => rows.includes(row) } : null; },
    createTreeWalker(root) {
      const nodes = textNodes(root);
      return { nextNode() { this.currentNode = nodes.shift(); return this.currentNode; } };
    },
    createRange() {
      return { selectNodeContents(node) { this.container = node; }, collapse() {}, setStart(node, start) { this.node = node; this.start = start; },
        setEnd(node, end) { this.endNode = node; this.end = end; },
        toString() { return this.node === this.endNode ? this.node.data.slice(this.start, this.end) : ""; },
        cloneContents() { return { querySelector: () => null }; } };
    },
    execCommand(name, _flag, text) {
      if (name === "delete") {
        if (codex) { editor.attributes = editor.attributes.filter(({name}) => !["role","aria-autocomplete","aria-expanded","aria-multiline"].includes(name)); editor.attributes.push({name:"role",value:"textbox"},{name:"aria-multiline",value:"true"}); }
        assert.equal(selection.node, selection.endNode);
        selection.node.data = selection.node.data.slice(0, selection.start) + selection.node.data.slice(selection.end);
        if (!selection.node.data) {
          const container = paragraphs ? editor.children.find((p) => p.childNodes.includes(selection.node)) : editor;
          container.childNodes = container.childNodes.filter((node) => node !== selection.node);
          if (paragraphs && !container.childNodes.length) {
            container.attributes.push({ name: "data-empty-paragraph", value: "true" });
            container.childNodes.push(trailingBreak());
          }
        }
        rows = [];
        return true;
      }
      assert.equal(name, "insertText");
      const container = paragraphs ? selection.container : editor;
      if (paragraphs) {
        // Mirror the observed Web editor: the inert ghost and trailing-break
        // decorations vanish, and paragraph placeholder attributes settle at
        // the next microtask while the native suggestions appear.
        container.childNodes = container.childNodes.filter((node) =>
          node.nodeType !== 1 || node.getAttribute("data-cumberbatch") === null &&
          !(node.tagName === "BR" && node.classList.contains("ProseMirror-trailingBreak")) &&
          !(node.tagName === "IMG" && node.classList.contains("ProseMirror-separator") && node.getAttribute("src") === null));
        queueMicrotask(() => {
          container.attributes = container.attributes.filter(({ name }) =>
            !["data-empty-paragraph", "data-placeholder", "class"].includes(name));
        });
      }
      const textNode = new TextNode((lossyText || delayedText) && ["prompts","links"].includes(activeKind) ? text.replaceAll("\n","") : text);
      container.childNodes.push(textNode);
      if (delayedText && ["prompts","links"].includes(activeKind)) queueMicrotask(() => { textNode.data = text; });
      if (changeWhileWaiting && /^\s*[@$/]/.test(text)) queueMicrotask(() => changeWhileWaiting(editor, window));
      const slash = text.trim()[0] === "/";
      if (codex && /^\s*[$/]/.test(text)) queueMicrotask(() => { editor.attributes=editor.attributes.filter(({name}) => !["role","aria-autocomplete","aria-expanded","aria-multiline"].includes(name)); editor.attributes.push({name:"role",value:"combobox"},{name:"aria-autocomplete",value:"list"},{name:"aria-expanded",value:"false"}); });
      const options = !slash && activeKind === "skills" && !mixedMenu ? [] : makeMenu(text.trim().slice(1), text.trim()[0]);
      rows = options.map(({ label, uri, detail, skill, classes, file, group, section, browserPath, cloudPath, cloudName, badge, pluginId, appPath, appName }) => {
        const row = new Node(badge || pluginId ? "button" : "div", { ...(pluginId ? { "data-plugin-impression-id": pluginId, "data-list-navigation-item": "true" } : {}), ...(badge ? { "data-list-navigation-item": "true" } : {}), ...(slash ? { role: "option" } : {}), ...(uri ? { "data-uri": uri } : {}),
          ...(skill ? { "data-skill-id": label } : {}), ...(file ? { "data-type": "file" } : {}) },
          [new Node("span", {}, [new TextNode(label)]), ...(detail ? [new TextNode(" " + detail)] : []), ...(badge ? [new Node("span", {}, [new TextNode(badge)])] : [])]);
        row.classList = classes ?? [];
        if (section) { const parent = new Node("div", { "data-mention-section-id": section });
          row.closest = (selector) => selector.includes("data-mention-section-id") && (!selector.includes('=') || selector.includes('"' + section + '"')) ? parent : null; }
        if (group) { const parent = new Node("div", { role: "group", "aria-label": group });
          row.closest = (selector) => selector.includes('[role="group"]') ? parent : null; }
        function applyChoice() {
          menuClicks++;
          container.childNodes.pop();
          const attrs = appPath ? { "app-mention-name": appName || label, "app-mention-path": appPath, "data-prompt-link-href": appPath, contenteditable: "false" } : cloudPath ? { "skill-mention-path": cloudPath, "skill-mention-name": cloudName, contenteditable: "false" } : browserPath ? { "browser-skill-mention-name": label, "browser-skill-mention-path": browserPath, contenteditable: "false" } : file ? { "data-mention-type": "file" } : skill ? { "data-mention-type": "skill", ...(uri ? { "data-uri": uri } : {}) }
            : slash || group === "\u041d\u0430\u0432\u044b\u043a\u0438" ? { contenteditable: "false" } : { "data-mention-type": "app", "data-uri": uri };
          if (codex) { editor.attributes=editor.attributes.filter(({name}) => !["role","aria-autocomplete","aria-expanded","aria-multiline"].includes(name)); editor.attributes.push({name:"role",value:"textbox"},{name:"aria-multiline",value:"true"}); }
          container.childNodes.push(new TextNode(" "), new Node("span", attrs,
            [new TextNode(label)]));
          rows = [];
        }
        row.click = () => {
          if (slash && asyncSkill) queueMicrotask(() => {
            const event = new Event("beforeinput");
            Object.defineProperty(event, "isTrusted", { value: true });
            Object.defineProperty(event, "target", { value: editor });
            event.inputType = "insertReplacementText";
            window.dispatchEvent(event);
            applyChoice();
          });
          else applyChoice();
        };
        return row;
      });
      if (slash && controlled) editor.attributes.push({ name: "aria-controls", value: "skill-options" });
      if (slash && (refreshEditor || earlyChoice)) queueMicrotask(() => {
        if (refreshEditor) {
          editor.attributes.push({ name: "class", value: "ProseMirror-focused" });
          editor.attributes.push({ name: "aria-activedescendant", value: "active-skill" });
          editor.lastChild.data = editor.lastChild.data.replace(/^ /, "\u00a0");
        }
        if (earlyChoice) confirm(rows[0], earlyChoice);
      });
      return true;
    },
  };
  editor.focus = () => { document.activeElement = editor; };
  editor.getRootNode = () => document;
  const window = new EventTarget();
  window.getSelection = () => ({ removeAllRanges() { selection = null; }, addRange(range) { selection = range; } });
  const env = vm.createContext({ document, window, location: { pathname: dot ? "/dots/test" : "/" }, Element: Node, HTMLButtonElement: class {},
    Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 }, NodeFilter: { SHOW_TEXT: 4 }, AbortController,
    getComputedStyle: () => ({ visibility: "visible" }),
    performance: { now: () => time += asyncSkill ? 100 : 2000 }, setTimeout: setImmediate, CSS: { escape: (value) => value } });
  vm.runInContext(source, env);
  const run = (name, extra = {}, method) => { activeKind = extra.kind; return env.bundlesNativeMenu.insert(editor, { query: name, ...extra }, {
    current: () => true, signal: new AbortController().signal,
    notify() {
      if (!method) return;
      if (rows.length) confirm(rows[0], method);
    },
  }); };
  return { editor, run, clicks: () => menuClicks };
}

test("the adapter inserts two exact rows in order, preserves the prefix and skips a repeat", async () => {
  const fixture = setup((name) => [{ label: name, uri: "app://example_" + name }]);
  assert.equal((await fixture.run("One", { uri: "app://example_One" })).kind, "added");
  assert.equal((await fixture.run("Two")).kind, "added");
  assert.equal((await fixture.run("One", { uri: "app://example_One" })).kind, "present");
  assert.equal(fixture.editor.textContent, "\u0427\u0435\u0440\u043d\u043e\u0432\u0438\u043a One Two");
  assert.equal(fixture.clicks(), 2);
});

test("saved links append literal text and preserve the existing draft, attachment and prompt order", async () => {
  const fixture = setup(() => []);
  const intro = new Node("strong", {}, [new TextNode("\u0421\u0442\u0430\u0440\u044b\u0439 \u0447\u0435\u0440\u043d\u043e\u0432\u0438\u043a")]);
  const attachment = new Node("span", { contenteditable: "false" }, [new TextNode("\u0444\u0430\u0439\u043b")]);
  fixture.editor.childNodes.push(intro, attachment);
  const link = "https://example.org/report?lang=ru&view=1\nhttps://example.org/notes\n~/\u0414\u043e\u043a\u0443\u043c\u0435\u043d\u0442\u044b/\u041c\u043e\u0438 \u043e\u0442\u0447\u0451\u0442\u044b/\u0441\u0432\u043e\u0434\u043a\u0430.pdf";
  assert.equal((await fixture.run("", { kind: "links", name: "\u041c\u0430\u0442\u0435\u0440\u0438\u0430\u043b\u044b", text: link })).kind, "added");
  assert.equal((await fixture.run("", { kind: "prompts", name: "\u0427\u0435\u0440\u043d\u043e\u0432\u0438\u043a", text: "\u0421\u0440\u0430\u0432\u043d\u0438 \u0438\u0441\u0442\u043e\u0447\u043d\u0438\u043a\u0438" })).kind, "added");
  assert.equal(fixture.editor.textContent, `\u0427\u0435\u0440\u043d\u043e\u0432\u0438\u043a\u0421\u0442\u0430\u0440\u044b\u0439 \u0447\u0435\u0440\u043d\u043e\u0432\u0438\u043a\u0444\u0430\u0439\u043b\n\n${link}\n\n\u0421\u0440\u0430\u0432\u043d\u0438 \u0438\u0441\u0442\u043e\u0447\u043d\u0438\u043a\u0438`);
  assert.equal(fixture.editor.childNodes[1], intro);
  assert.equal(fixture.editor.childNodes[2], attachment);
  assert.equal(fixture.clicks(), 0);
});

for (const method of ["click", "Enter"]) {
  test(`a verified manual skill selection by ${method} is stored and reused in a fresh editor`, async () => {
    const profile = parseProfile({ schemaVersion: 2, plugins: [], prompts: [],
      skills: [{ id: "skill", name: "\u0421\u043e\u0437\u0434\u0430\u043d\u0438\u0435 \u043d\u0430\u0432\u044b\u043a\u0430", query: "/skill-creator" }],
      sets: [{ id: "mixed", name: "\u041d\u0430\u0432\u044b\u043a", members: ["skill"] }] });
    const state = { [PROFILE_KEY]: profile };
    const local = { async get() { return structuredClone(state); }, async set(values) { Object.assign(state, values); } };
    const item = { ...profile.skills[0], kind: "skills" };
    const menu = (name) => [{ label: name }];
    const first = setup(menu);
    const result = await first.run("", item, method);
    assert.equal(result.kind, "added");
    assert.equal(result.learned.label, "skill-creator");
    const saved = await createProfileStore(local).request({ channel: "plugin-sets.composer", type: "learn",
      list: "skills", id: item.id, query: item.query, learned: result.learned });
    assert.deepEqual(saved, { saved: true });
    const { items } = await createProfileStore(local).request({ type: "getSet", id: "mixed", revision: 1 });
    const second = setup(menu);
    assert.equal((await second.run("", items[0])).kind, "added");
    assert.equal(second.clicks(), 1);
    assert.equal(second.editor.textContent, "\u0427\u0435\u0440\u043d\u043e\u0432\u0438\u043a skill-creator");
  });
}

test("a skill link must match the native reference before automatic selection", async () => {
  const fixture = setup((name) => [{ label: name, skill: true, uri: "skill://other" }]);
  const result = await fixture.run("", { kind: "skills", name: "skill-creator", uri: "skill://expected" });
  assert.equal(result.kind, "skipped");
  assert.equal(fixture.clicks(), 0);
});

test("an early native skill click survives editor state changes and allows the prompt to follow", async () => {
  const fixture = setup((name, prefix) => prefix === "/" ? [{ label: name, detail: "\u0421\u043e\u0437\u0434\u0430\u0442\u044c \u043d\u0430\u0432\u044b\u043a" }]
    : prefix === "@" ? [{ label: name, uri: "app://example_" + name }] : [],
  { earlyChoice: "click", refreshEditor: true });
  assert.equal((await fixture.run("One")).kind, "added");
  const skill = await fixture.run("", { kind: "skills", name: "skill-creator" });
  assert.equal(skill.kind, "added");
  assert.equal(skill.learned.label, "skill-creator \u0421\u043e\u0437\u0434\u0430\u0442\u044c \u043d\u0430\u0432\u044b\u043a");
  assert.equal((await fixture.run("", { kind: "prompts", name: "\u041f\u043b\u0430\u043d", text: "\u041f\u0435\u0440\u0432\u0430\u044f\n\u0412\u0442\u043e\u0440\u0430\u044f" })).kind, "added");
  assert.equal(fixture.editor.textContent, "\u0427\u0435\u0440\u043d\u043e\u0432\u0438\u043a One skill-creator\n\n\u041f\u0435\u0440\u0432\u0430\u044f\n\u0412\u0442\u043e\u0440\u0430\u044f");
});

test("a unique exact option controlled by the editor can be selected and remembered", async () => {
  const fixture = setup((name) => [{ label: name }], { controlled: true, asyncSkill: true });
  const result = await fixture.run("", { kind: "skills", name: "skill-creator" });
  assert.equal(result.kind, "added");
  assert.equal(result.learned.label, "skill-creator");
  assert.equal(fixture.clicks(), 1);
});

test("a remembered described skill survives changed visual classes", async () => {
  const detail = "Guide for creating and updating high-quality skills. ".repeat(8).trim();
  const item = { kind: "skills", name: "skill-creator" };
  const first = setup((name) => [{ label: name, detail, classes: ["highlight-light"] }]);
  const result = await first.run("", item, "click");
  assert.equal(result.kind, "added");
  assert.equal(result.learned.label.length, 250);
  const second = setup((name) => [{ label: name, detail, classes: ["highlight-dark"] }]);
  assert.equal((await second.run("", { ...item, learned: result.learned })).kind, "added");
  assert.equal(second.clicks(), 1);
});

test("the adapter does not click an ambiguous or wrong identity", async () => {
  const fixture = setup((name) => [{ label: name, uri: "app://wrong" }, { label: name, uri: "app://other" }]);
  const result = await fixture.run("Same", { uri: "app://expected" });
  assert.equal(result.kind, "skipped");
  assert.equal(fixture.clicks(), 0);
  assert.equal(fixture.editor.textContent, "\u0427\u0435\u0440\u043d\u043e\u0432\u0438\u043a");
});

test("a learned row with a different description does not collide with a folder", async () => {
  const fixture = setup((name) => [{ label: name, detail: "Folder" }, { label: name, detail: "Search API" }]);
  const learned = { tag: "div", role: "", parent: "div", label: "Search Search API", classes: [] };
  assert.equal((await fixture.run("Search", { learned })).kind, "added");
  assert.equal(fixture.clicks(), 1);
  assert.equal(fixture.editor.textContent, "\u0427\u0435\u0440\u043d\u043e\u0432\u0438\u043a Search");
});

test("slash chooses a native skill and mixed insertion retains existing text and mentions", async () => {
  const fixture = setup((name, prefix) => prefix === "/" ? [{ label: name, skill: true, detail: "\u041e\u043f\u0438\u0441\u0430\u043d\u0438\u0435" }]
    : prefix === "@" ? [{ label: name, uri: "app://example_" + name }] : []);
  assert.equal((await fixture.run("One")).kind, "added");
  const skill = { kind: "skills", name: "skill-creator" };
  assert.equal((await fixture.run("", skill)).kind, "added");
  const text = "\u041f\u043b\u0430\u043d\n\n  <b>\u041e\u0431\u044b\u0447\u043d\u044b\u0439 \u0442\u0435\u043a\u0441\u0442</b>";
  assert.equal((await fixture.run("", { kind: "prompts", name: "\u041f\u043b\u0430\u043d", text })).kind, "added");
  assert.equal((await fixture.run("", skill)).kind, "present");
  assert.equal(fixture.editor.textContent, `\u0427\u0435\u0440\u043d\u043e\u0432\u0438\u043a One skill-creator\n\n${text}`);
  assert.equal(fixture.clicks(), 2);
});

test("an untyped slash suggestion is never auto-clicked or reported as an added skill", async () => {
  const fixture = setup((name) => [{ label: name }]);
  assert.equal((await fixture.run("", { kind: "skills", name: "skill-creator" })).kind, "skipped");
  assert.equal(fixture.clicks(), 0);
});

test("a missing slash menu clears only its generated query and allows the next plugin and prompt", async () => {
  const fixture = setup((name, prefix) => prefix === "@" ? [{ label: name, uri: "app://example_" + name }] : []);
  assert.equal((await fixture.run("Before")).kind, "added");
  assert.equal((await fixture.run("", { kind: "skills", name: "skill-creator" })).kind, "skipped");
  assert.equal(fixture.editor.textContent, "\u0427\u0435\u0440\u043d\u043e\u0432\u0438\u043a Before");
  assert.equal((await fixture.run("After")).kind, "added");
  assert.equal((await fixture.run("", { kind: "prompts", name: "\u041f\u043b\u0430\u043d", text: "\u041f\u0435\u0440\u0432\u044b\u0439 \u0448\u0430\u0433" })).kind, "added");
  assert.equal(fixture.editor.textContent, "\u0427\u0435\u0440\u043d\u043e\u0432\u0438\u043a Before After\n\n\u041f\u0435\u0440\u0432\u044b\u0439 \u0448\u0430\u0433");
});

test("current @ menu selects a typed skill and never a same-named file or app", async () => {
  const item = { kind: "skills", name: "summary-mini", uri: "skill://user/mini" };
  const fixture = setup((name, prefix) => prefix === "@" ? [
    { label: name, file: true }, { label: name, uri: "app://other" },
    { label: "Summary-mini", skill: true, uri: item.uri, detail: "Transfer context" }
  ] : [], { mixedMenu: true });
  assert.equal((await fixture.run("", item)).kind, "added");
  assert.equal(fixture.clicks(), 1);
  assert.equal((await fixture.run("", item)).kind, "present");
  assert.equal((await fixture.run("", { kind: "prompts", name: "\u041f\u043b\u0430\u043d", text: "\u041f\u0440\u043e\u0434\u043e\u043b\u0436\u0430\u0439" })).kind, "added");
  assert.equal(fixture.editor.textContent, "\u0427\u0435\u0440\u043d\u043e\u0432\u0438\u043a Summary-mini\n\n\u041f\u0440\u043e\u0434\u043e\u043b\u0436\u0430\u0439");
});

test("mixed @ picker refuses a file, wrong skill URI, or untyped learned candidate", async () => {
  const item = { kind: "skills", name: "summary-mini", uri: "skill://user/mini",
    learned: { tag: "div", role: "", parent: "div", label: "summary-mini", classes: [] } };
  for (const row of [{ label: item.name, file: true }, { label: item.name, skill: true, uri: "skill://other" },
    { label: item.name, uri: "app://other" }, { label: item.name }]) {
    const fixture = setup((name, prefix) => prefix === "@" ? [row] : [], { mixedMenu: true });
    assert.equal((await fixture.run("", item)).kind, "skipped");
    assert.equal(fixture.clicks(), 0);
    assert.equal(fixture.editor.textContent, "\u0427\u0435\u0440\u043d\u043e\u0432\u0438\u043a");
  }
});

test("mixed @ picker accepts a typed, unique skill whose name matches case-insensitively", async () => {
  const fixture = setup((name, prefix) => prefix === "@" ? [{ label: "Summary-mini", skill: true }] : [], { mixedMenu: true });
  assert.equal((await fixture.run("", { kind: "skills", name: "summary-mini" })).kind, "added");
  assert.equal(fixture.editor.textContent, "\u0427\u0435\u0440\u043d\u043e\u0432\u0438\u043a Summary-mini");
  assert.equal(fixture.clicks(), 1);
});

test("mixed @ recognizes an exact row in a labelled skill group, ignoring names in other groups", async () => {
  const fixture = setup((name, prefix) => prefix === "@" ? [
    { label: name, group: "\u0424\u0430\u0439\u043b\u044b" }, { label: name, group: "\u041d\u0430\u0432\u044b\u043a\u0438" }
  ] : [], { mixedMenu: true });
  assert.equal((await fixture.run("", { kind: "skills", name: "summary-standard" })).kind, "added");
  assert.equal(fixture.editor.textContent, "\u0427\u0435\u0440\u043d\u043e\u0432\u0438\u043a summary-standard");
  assert.equal(fixture.clicks(), 1);
});

test("current Web partial lookup exposes typed skill section; browser-skill chip is recognized and prompt follows", async () => {
  const queries = [];
  const fixture = setup((query, prefix) => { queries.push(prefix + query); return prefix === "@" && query === "summary-min"
    ? [{ label: "Summary-mini", detail: "Summary", section: "skills", browserPath: "browser-skill:///example123?accountId=example" },
       { label: "Summary-mini", file: true, section: "files" }] : []; }, { mixedMenu: true, currentWeb: true });
  const item = { kind: "skills", name: "summary-mini", uri: "skill://user/example123/summary-mini" };
  assert.equal((await fixture.run("", item)).kind, "added");
  assert.equal((await fixture.run("", item)).kind, "present");
  assert.equal((await fixture.run("", { kind: "prompts", name: "Plan", text: "\u041f\u0440\u043e\u043c\u043f\u0442" })).kind, "added");
  assert.deepEqual(queries.slice(0,1), ["@summary-min"]);
  assert.equal(fixture.clicks(), 1);
  assert.equal(fixture.editor.textContent, "\u0427\u0435\u0440\u043d\u043e\u0432\u0438\u043a Summary-mini\n\n\u041f\u0440\u043e\u043c\u043f\u0442");
});

test("Dot prefers $ and verifies a cloud skill with space-separated display name, then inserts the prompt", async () => {
  const queries = [];
  const fixture = setup((query, prefix) => { queries.push(prefix + query); return prefix === "$" ? [
    { label: "Summary Mini", section: "skills-and-apps", badge: "\u041e\u0431\u043b\u0430\u0447\u043d\u044b\u0439 \u043d\u0430\u0432\u044b\u043a", detail: "Summary",
      cloudPath: "skill://user/example123/summary-mini", cloudName: "summary-mini" },
    { label: "Summary Mini", section: "skills-and-apps", badge: "\u041f\u043b\u0430\u0433\u0438\u043d", uri: "app://other" }
  ] : []; }, { mixedMenu: true, currentWeb: true, dot: true });
  const item = { kind: "skills", name: "summary-mini", uri: "skill://user/example123/summary-mini" };
  assert.equal((await fixture.run("", item)).kind, "added");
  assert.equal((await fixture.run("", item)).kind, "present");
  assert.equal((await fixture.run("", { kind: "prompts", name: "Plan", text: "\u041f\u0440\u043e\u043c\u043f\u0442" })).kind, "added");
  assert.equal(queries[0], "$summary-mini");
  assert.equal(fixture.clicks(), 1);
  assert.equal(fixture.editor.textContent, "\u0427\u0435\u0440\u043d\u043e\u0432\u0438\u043a Summary Mini\n\n\u041f\u0440\u043e\u043c\u043f\u0442");
});


const webSkill = { kind: "skills", name: "summary-standard", uri: "skill://user/example123/summary-standard" };
const webPrompt = { kind: "prompts", name: "Control prompt", text: "\u041f\u0440\u043e\u0432\u0435\u0440\u043a\u0430 \u0431\u0435\u0437 \u043e\u0442\u043f\u0440\u0430\u0432\u043a\u0438" };
function nativeSkillRow(query, prefix) {
  return prefix === "@" && query === "summary-standar" ?
    [{ label: "Summary-standard", section: "skills", browserPath: "browser-skill:///example123?accountId=example" }] : [];
}

test("inert suggested follow-up in an empty Web editor is not draft text; skill and prompt append once", async () => {
  const tail = emptyParagraph(true);
  const fixture = setup(nativeSkillRow, { currentWeb: true, mixedMenu: true, paragraphs: [tail] });
  assert.equal((await fixture.run("", webSkill)).kind, "added");
  assert.equal((await fixture.run("", webPrompt)).kind, "added");
  assert.equal((await fixture.run("", webSkill)).kind, "present");
  assert.equal(fixture.clicks(), 1);
  assert.equal(fixture.editor.children.length, 1);
  assert.equal(tail.textContent, " Summary-standard\n\n\u041f\u0440\u043e\u0432\u0435\u0440\u043a\u0430 \u0431\u0435\u0437 \u043e\u0442\u043f\u0440\u0430\u0432\u043a\u0438");
  assert.equal(tail.children.some((node) => node.getAttribute("browser-skill-mention-path") === "browser-skill:///example123?accountId=example"), true);
  assert.equal(tail.textContent.includes("Suggested follow-up"), false);
});

test("empty final Web paragraph after typed text remains a separate paragraph when selecting native skill", async () => {
  const prior = new Node("p", {}, [new Node("span", { "data-prompt-literal-paste": "" }, [new TextNode("1")])]);
  const tail = emptyParagraph();
  const queries = [];
  const fixture = setup((q,p) => { queries.push(p+q); return nativeSkillRow(q,p); },
    { currentWeb: true, mixedMenu: true, paragraphs: [prior, tail] });
  assert.equal((await fixture.run("", webSkill)).kind, "added");
  assert.equal(queries[0], "@summary-standar");
  assert.equal((await fixture.run("", webPrompt)).kind, "added");
  assert.equal((await fixture.run("", webSkill)).kind, "present");
  assert.equal(fixture.editor.childNodes[0], prior);
  assert.equal(fixture.editor.childNodes[1], tail);
  assert.equal(prior.textContent, "1");
  assert.equal(tail.textContent, " Summary-standard\n\n\u041f\u0440\u043e\u0432\u0435\u0440\u043a\u0430 \u0431\u0435\u0437 \u043e\u0442\u043f\u0440\u0430\u0432\u043a\u0438");
  assert.equal(fixture.clicks(), 1);
});

test("missing skill safely removes only its query from an empty trailing paragraph", async () => {
  const prior = new Node("p", {}, [new TextNode("1")]);
  const tail = emptyParagraph();
  const fixture = setup(() => [], { currentWeb: true, mixedMenu: true, paragraphs: [prior, tail] });
  assert.equal((await fixture.run("", webSkill)).kind, "skipped");
  assert.equal(fixture.editor.childNodes[0], prior);
  assert.equal(fixture.editor.childNodes[1], tail);
  assert.equal(prior.textContent, "1");
  assert.equal(tail.textContent, "");
  assert.equal(fixture.clicks(), 0);
});

test("a genuinely edited draft during skill lookup still interrupts before selecting", async () => {
  const prior = new Node("p", {}, [new TextNode("1")]);
  const tail = emptyParagraph(true);
  const fixture = setup(nativeSkillRow, { currentWeb: true, mixedMenu: true, paragraphs: [prior, tail],
    changeWhileWaiting(editor, window) {
      const event = new Event("beforeinput");
      Object.defineProperty(event, "isTrusted", { value: true });
      Object.defineProperty(event, "target", { value: editor });
      event.inputType = "insertText";
      window.dispatchEvent(event);
      prior.childNodes[0].data = "1 — \u043f\u043e\u043b\u044c\u0437\u043e\u0432\u0430\u0442\u0435\u043b\u044c \u043f\u0440\u043e\u0434\u043e\u043b\u0436\u0438\u043b \u0432\u0432\u043e\u0434";
    } });
  assert.equal((await fixture.run("", webSkill)).kind, "stopped");
  assert.equal(prior.textContent, "1 — \u043f\u043e\u043b\u044c\u0437\u043e\u0432\u0430\u0442\u0435\u043b\u044c \u043f\u0440\u043e\u0434\u043e\u043b\u0436\u0438\u043b \u0432\u0432\u043e\u0434");
  assert.equal(fixture.clicks(), 0);
});

test("real text or atom changes that keep the same string still fail the preservation check", async () => {
  const atom = new Node("span", { "contenteditable": "false", "data-mention-type": "app", "data-uri": "app://real" }, [new TextNode("Existing")]);
  const prior = new Node("p", {}, [atom]);
  const tail = emptyParagraph(true);
  const fixture = setup(nativeSkillRow, { currentWeb: true, mixedMenu: true, paragraphs: [prior, tail],
    changeWhileWaiting() {
      atom.attributes.find((attr) => attr.name === "data-uri").value = "app://changed";
    } });
  assert.equal((await fixture.run("", webSkill)).kind, "failed");
  assert.equal(atom.getAttribute("data-uri"), "app://changed");
  assert.equal(fixture.clicks(), 0);
});

test("actual Web Example Search row has a typed identity, description, app-mention-path; skill+plugin+prompt completes", async () => {
  const uri = "app://asdk_app_examplesearch";
  const examplesearch = { kind: "plugins", query: "examplesearch", uri };
  const fixture = setup((query,prefix) => nativeSkillRow(query,prefix).concat(query === "examplesearch" ?
    [{ label: "Example Search", detail: "Search and edit local notes", section: "exact-matches", pluginId: "asdk_app_examplesearch", appPath: uri, appName: "examplesearch" },
     { label: "Example Search", section: "files", file: true }] : []),
    { currentWeb: true, mixedMenu: true, paragraphs: [emptyParagraph(true)] });
  assert.equal((await fixture.run("", webSkill)).kind, "added");
  assert.equal((await fixture.run("examplesearch", examplesearch)).kind, "added");
  assert.equal((await fixture.run("", webPrompt)).kind, "added");
  assert.equal((await fixture.run("examplesearch", examplesearch)).kind, "present");
  assert.equal(fixture.clicks(), 2);
});
test("wrong actual Web plugin identity cannot be clicked", async () => {
  const fixture = setup(() => [{ label: "Example Search", section: "exact-matches", pluginId: "wrong", appPath: "app://wrong" }], { currentWeb: true });
  assert.equal((await fixture.run("examplesearch", { kind: "plugins", uri: "app://correct" })).kind, "skipped");
  assert.equal(fixture.clicks(), 0);
});

test("a native editor that drops line breaks must not report multiline text as complete", async () => {
  for (const kind of ["prompts","links"]) {
    const fixture = setup(() => [], { currentWeb: true, paragraphs: [emptyParagraph()], lossyText: true });
    const result = await fixture.run("", { kind, name: "Multiline", text: "One\nTwo\n\nThree" });
    assert.equal(result.kind, "failed");
  }
});
test("a learned row with no URI is not an automatic selection for a URI-backed plugin", async () => {
  const fixture = setup(() => [{ label: "Example Search", detail: "Search notes" }]);
  const result = await fixture.run("Example Search", { kind: "plugins", uri: "app://expected",
    learned: { tag: "div", role: "", parent: "div", label: "Example Search Search notes", classes: [] } });
  assert.equal(fixture.clicks(), 0);
  assert.equal(result.kind, "skipped");
});
test("a normal HTTP anchor named like a plugin is not a native mention", async () => {
  const fixture = setup(() => []);
  fixture.editor.childNodes = [new Node("a", { href: "https://example.com" }, [new TextNode("Example Search")])];
  const result = await fixture.run("Example Search", { kind: "plugins" });
  assert.notEqual(result.kind, "present");
  assert.equal(fixture.clicks(), 0);
});

test("Codex native picker accessibility role changes are not draft edits after a saved path", async () => {
  const queries=[];
  const fixture=setup((q,p)=>{queries.push(p+q);return p==="$"?[{label:"Summary Standard",section:"skills-and-apps",badge:"\u041e\u0431\u043b\u0430\u0447\u043d\u044b\u0439 \u043d\u0430\u0432\u044b\u043a",cloudPath:webSkill.uri,cloudName:webSkill.name}]:[]},
    {currentWeb:true,mixedMenu:true,codex:true,paragraphs:[new Node("p",{},[new TextNode("/Users/test/path")])]});
  assert.equal((await fixture.run("",webSkill)).kind,"added");
  assert.equal(queries[0],"$summary-standard");
  assert.equal(fixture.editor.textContent,"/Users/test/path Summary Standard");
});

test("two distinct apps, two distinct skills, multiline link and prompt retain exact sequence and dedupe native mentions", async () => {
  const mini={kind:"skills",name:"summary-mini",uri:"skill://user/mini/summary-mini"};
  const big={kind:"skills",name:"summary-big",uri:"skill://user/big/summary-big"};
  const a={kind:"plugins",name:"One",uri:"app://one"};
  const b={kind:"plugins",name:"Two",uri:"app://two"};
  const fixture=setup((q,p)=>p==="@"?[...(q==="One"?[{label:"One",uri:a.uri}]:[]),...(q==="Two"?[{label:"Two",uri:b.uri}]:[]),
    ...(q==="summary-mini"?[{label:"summary-mini",skill:true,uri:mini.uri}]:[]),...(q==="summary-big"?[{label:"summary-big",skill:true,uri:big.uri}]:[])]:[],{mixedMenu:true});
  assert.equal((await fixture.run("One",a)).kind,"added");
  assert.equal((await fixture.run("",{kind:"links",name:"Links",text:"https://example.org/a\nhttps://example.org/b"})).kind,"added");
  assert.equal((await fixture.run("",mini)).kind,"added");
  assert.equal((await fixture.run("Two",b)).kind,"added");
  assert.equal((await fixture.run("",big)).kind,"added");
  assert.equal((await fixture.run("",{kind:"prompts",name:"Prompt",text:"First\nSecond\n\nThird"})).kind,"added");
  assert.equal(fixture.editor.textContent,"\u0427\u0435\u0440\u043d\u043e\u0432\u0438\u043a One\n\nhttps://example.org/a\nhttps://example.org/b summary-mini Two summary-big\n\nFirst\nSecond\n\nThird");
  for (const item of [a,mini,b,big]) assert.equal((await fixture.run(item.kind==="skills"?"":item.name,item)).kind,"present");
  assert.equal(fixture.clicks(),4);
});

test("same-name typed skill rows with no pre-selection identity are not auto-clicked", async () => {
  const fixture=setup((q,p)=>p==="@"?[{label:"summary-standard",section:"skills",browserPath:"browser-skill:///one"},{label:"summary-standard",section:"skills",browserPath:"browser-skill:///two"}]:[],{mixedMenu:true,currentWeb:true});
  const result=await fixture.run("",webSkill);
  assert.equal(result.kind,"skipped");
  assert.equal(fixture.clicks(),0);
});

test("native multiline text is confirmed only after asynchronous paragraph normalization", async () => {
  const fixture = setup(() => [], {currentWeb:true,paragraphs:[emptyParagraph()],delayedText:true,asyncSkill:true});
  const result=await fixture.run("",{kind:"prompts",name:"Delayed",text:"One\nTwo\n\nThree"});
  assert.equal(result.kind,"added");
  assert.equal(fixture.editor.textContent,"One\nTwo\n\nThree");
});
