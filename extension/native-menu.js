(() => {
  "use strict";

  const uriPattern = /^(?:app|plugin):\/\/[a-zA-Z0-9][a-zA-Z0-9_.@-]{0,199}$/;
  const skillUriPattern = /^skill:\/\/[a-zA-Z0-9][a-zA-Z0-9_./@-]{0,199}$/;

  function reference(uri, label) {
    const name = label?.trim().replace(/^[$@]/, "").trim();
    if (!uriPattern.test(uri ?? "") || !name || name.length > 100 || /[\r\n\[\]@]/.test(name)) return null;
    return { uri, name };
  }

  const referenceAttributes = ["href", "data-href", "data-uri", "data-mention-uri", "app-mention-path", "data-prompt-link-href"];
  const referenceSelector = referenceAttributes.map((attribute) => `[${attribute}]`).join(",");

  function uriOf(element, pattern = uriPattern) {
    return referenceAttributes.map((name) => element.getAttribute(name)).find((uri) => pattern.test(uri ?? ""));
  }


  function isVisible(element) {
    return element.getClientRects().length > 0 && !element.closest('[aria-hidden="true"],[inert]') &&
      !["hidden", "collapse"].includes(getComputedStyle(element).visibility);
  }


  const nativeMarker = [
    '[contenteditable="false"]', '[data-mention-type]', '[data-type="mention"]',
    '[data-node-type="mention"]', '[data-mention-id]', '[data-app-id]', '[data-plugin-id]',
    '[data-type="app"]', '[data-type="plugin"]', '[data-entity-type="app"]', '[data-entity-type="plugin"]',
    ...referenceAttributes.filter((name) => name !== "href").map((name) => `[${name}]`),
    'a[href^="app://"]', 'a[href^="plugin://"]',
  ].join(",");

  const bindSelector = 'textarea,[contenteditable="true"],[contenteditable="plaintext-only"]';
  const fileMarker = '[data-type="folder"],[data-mention-type="folder"],[data-entity-type="folder"],[data-type="file"],[data-mention-type="file"],[data-entity-type="file"]';
  const skillMarker = '[browser-skill-mention-path],[skill-mention-path],[data-skill-id],[data-type="skill"],[data-mention-type="skill"],[data-entity-type="skill"],' +
    referenceAttributes.map((attr) => `[${attr}^="skill://"]`).join(",");
  const appMarker = '[data-app-id],[data-plugin-id],[data-type="app"],[data-type="plugin"],[data-mention-type="app"],[data-mention-type="plugin"]';
  const nonPluginMarker = fileMarker + "," + skillMarker;
  const nonSkillMarker = fileMarker + "," + appMarker + "," + referenceAttributes.flatMap((attr) => ['[' + attr + '^="app://"]', '[' + attr + '^="plugin://"]']).join(",");

  function usableEditor(editor) {
    return editor?.isConnected && isVisible(editor) && !editor.closest('[role="search"]') &&
      (editor.matches("textarea") ? !editor.disabled && !editor.readOnly : editor.isContentEditable);
  }


  function itemFromNode(node) {
    const links = new Set([node, ...node.querySelectorAll(referenceSelector)].map((element) => uriOf(element)).filter(Boolean));
    const label = node.getAttribute("app-mention-name") || node.getAttribute("data-label") || node.textContent?.trim() || node.getAttribute("aria-label");
    const name = label?.replace(/\s+/g, " ").trim().replace(/^[@$]/, "").trim();
    if (links.size > 1 || !name || name.length > 100 || /[@\[\]<>]/.test(name)) return null;
    return links.size === 1 ? reference([...links][0], name) : { name };
  }

  function nativeItems(editor) {
    const result = new Map();
    const nodes = [...editor.querySelectorAll(nativeMarker)].filter((node) =>
      isVisible(node) && !node.closest(nonPluginMarker));
    // A plain HTTP link is not a native plugin chip, even if its label matches.
    if (!nodes.length) {
      const links = [...editor.querySelectorAll("a")].filter((node) => isVisible(node) && uriOf(node));
      if (links.length === 1 && links[0].textContent.trim() === draftText(editor).trim()) nodes.push(links[0]);
    }
    for (const node of nodes) {
      const item = itemFromNode(node);
      if (!item) continue;
      if (!item.uri && nodes.some((child) => child !== node && node.contains(child) &&
        (uriOf(child) || child.textContent?.trim() === node.textContent?.trim()))) continue;
      result.set(item.uri || `name:${item.name.toLowerCase()}`, item);
    }
    return [...result.values()].filter((item, _, items) =>
      item.uri || !items.some((other) => other.uri && other.name === item.name));
  }

  function normalizedName(name) {
    return name?.trim().replace(/^[@/$]/, "").trim().replace(/\s+/g, " ");
  }

  function nameKey(name) {
    return normalizedName(name)?.normalize("NFKC").toLowerCase();
  }


  const editorStateAttributes = new Set(["class", "aria-activedescendant", "aria-controls", "aria-expanded", "aria-owns"]);

  // ChatGPT's inert cumberbatch widget displays a suggested follow-up outside
  // the persisted draft. It disappears during real editing. Do not ignore
  // arbitrary hidden, inert, or contenteditable=false elements: actual chips
  // and other draft content must still participate in the preservation guard.
  function isGhostDecoration(node) {
    return node.nodeType === Node.ELEMENT_NODE && node.tagName === "SPAN" &&
      node.getAttribute("data-cumberbatch") !== null && node.getAttribute("inert") !== null &&
      node.getAttribute("aria-hidden") === "true" && node.getAttribute("contenteditable") === "false";
  }

  // ProseMirror renders a blank, src-less IMG adjacent to a non-editable
  // widget/chip solely to position the caret. This is not a draft attachment.
  function isEditorSeparator(node) {
    return node.nodeType === Node.ELEMENT_NODE && node.tagName === "IMG" &&
      node.getAttribute("class") === "ProseMirror-separator" &&
      node.getAttribute("alt") === "" && node.getAttribute("src") === null;
  }

  function isTrailingBreak(node) {
    return node.nodeType === Node.ELEMENT_NODE && node.tagName === "BR" &&
      node.classList.contains("ProseMirror-trailingBreak");
  }

  function draftTextNodes(node) {
    if (isGhostDecoration(node)) return [];
    if (node.nodeType === Node.TEXT_NODE) return [node];
    return [...node.childNodes].flatMap(draftTextNodes);
  }

  function hasDraftAtoms(node) {
    return [...node.childNodes].some((child) => child.nodeType === Node.ELEMENT_NODE && !isGhostDecoration(child) && !isEditorSeparator(child) &&
      (child.matches('a,img,[contenteditable="false"]') || hasDraftAtoms(child)));
  }

  // The native editor toggles precisely these purely visual attributes on a
  // paragraph when it gets its first character. Preserve all other markup,
  // including paragraph boundaries, formatting, links, and mention identity.
  function snapshotAttributes(node, root, chatComposer) {
    const attrs = [];
    const emptyParagraph = chatComposer && !root && node.tagName === "P" &&
      node.getAttribute("data-empty-paragraph") === "true";
    for (const { name, value } of node.attributes) {
      if (root && editorStateAttributes.has(name)) continue;
      // The observed Codex "/" picker changes editor accessibility from a
      // textbox to a combobox while loading suggestions. It is not content.
      if (root && chatComposer && node.getAttribute("data-codex-composer") === "true" &&
          (name === "role" && ["textbox", "combobox"].includes(value) ||
           name === "aria-autocomplete" && value === "list" ||
           name === "aria-multiline" && value === "true")) continue;
      if (emptyParagraph && (name === "data-empty-paragraph" || name === "data-placeholder")) continue;
      if (emptyParagraph && name === "class") {
        const classes = value.split(/\s+/).filter((token) => token !== "placeholder" && token !== "before:composer-placeholder");
        if (classes.length) attrs.push([name, classes.join(" ")]);
        continue;
      }
      attrs.push([name, value]);
    }
    return JSON.stringify(attrs.sort());
  }

  function snapshot(node, root = true, chatComposer = root && node.nodeType === Node.ELEMENT_NODE &&
    node.getAttribute("data-composer-markdown") !== null) {
    if (node.nodeType === Node.TEXT_NODE) return { text: node.data.replaceAll("\u00a0", " ") };
    if (node.nodeType !== Node.ELEMENT_NODE || isTrailingBreak(node) || isGhostDecoration(node) || isEditorSeparator(node)) return null;
    const children = [];
    for (const child of node.childNodes) {
      const value = snapshot(child, false, chatComposer);
      if (!value) continue;
      const last = children.at(-1);
      if (last && "text" in last && "text" in value) last.text += value.text;
      else children.push(value);
    }
    return {
      tag: node.tagName,
      attrs: snapshotAttributes(node, root, chatComposer),
      children,
    };
  }

  function keepsPrefix(before, after, tail = true) {
    if (!after) return false;
    if ("text" in before) return typeof after.text === "string" &&
      (tail ? after.text.startsWith(before.text) : after.text === before.text);
    if (before.tag !== after.tag || before.attrs !== after.attrs) return false;
    if (!tail && before.children.length !== after.children.length) return false;
    return before.children.every((child, index) =>
      keepsPrefix(child, after.children[index], tail && index === before.children.length - 1));
  }

  function endOfEditor(editor) {
    editor.focus({ preventScroll: true });
    if (editor.matches("textarea")) {
      editor.setSelectionRange(editor.value.length, editor.value.length);
      return;
    }
    const range = document.createRange();
    const last = [...editor.childNodes].findLast((node) => !isGhostDecoration(node) && !isTrailingBreak(node) && !isEditorSeparator(node));
    const container = last?.nodeType === Node.ELEMENT_NODE && last.matches("p") ? last : editor;
    range.selectNodeContents(container);
    // Do not put the cursor inside or after an inert suggested-follow-up widget.
    const offset = [...container.childNodes].findLastIndex((node) => !isGhostDecoration(node) && !isTrailingBreak(node) && !isEditorSeparator(node)) + 1;
    if (offset !== container.childNodes.length) range.setEnd(container, offset);
    range.collapse(false);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function separator(editor) {
    const last = [...editor.childNodes].findLast((node) => !isGhostDecoration(node) && !isTrailingBreak(node) && !isEditorSeparator(node));
    // textContent concatenates separate paragraphs. In an empty final
    // paragraph the caret is already on a fresh line, so no space is needed.
    if (last?.nodeType === Node.ELEMENT_NODE && last.matches("p") &&
      !draftText(last) && !hasDraftAtoms(last)) return "";
    const text = draftText(editor);
    return text && !/\s$/.test(text) ? " " : "";
  }

  function draftText(editor) {
    return editor.matches("textarea") ? editor.value : draftTextNodes(editor).map((node) => node.data).join("");
  }

  function removeQuerySuffix(editor, suffix) {
    if (!suffix || !isFocused(editor)) return false;
    if (editor.matches("textarea")) {
      editor.setSelectionRange(editor.value.length - suffix.length, editor.value.length);
    } else {
      const nodes = draftTextNodes(editor);
      const last = nodes.at(-1);
      if (!last) return false;
      let remaining = suffix.length;
      while (nodes.length && nodes.at(-1).length < remaining) remaining -= nodes.pop().length;
      const first = nodes.at(-1);
      if (!first) return false;
      const range = document.createRange();
      range.setStart(first, first.length - remaining);
      range.setEnd(last, last.length);
      if (range.toString() !== suffix || range.cloneContents().querySelector(nativeMarker + ",img,a,br")) return false;
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }
    document.execCommand("delete", false);
    return true;
  }


  function menuRows() {
    return [...document.querySelectorAll(
      '[role="option"],[role="menuitem"],[role="listbox"] button,[role="menu"] button,[cmdk-item], [data-mention-section-items] button[data-list-navigation-item],' + skillMarker
    )].filter(isVisible);
  }

  function controlledSkillRow(row, editor) {
    const controls = [editor.getAttribute("aria-controls"), editor.getAttribute("aria-owns")].filter(Boolean).join(" ");
    return row.matches('[role="option"],[role="menuitem"]') && controls.split(/\s+/).some((id) =>
      id && document.getElementById(id)?.contains(row));
  }

  function safeMenuRow(row, skill = false) {
    const excluded = skill ? nonSkillMarker : nonPluginMarker;
    return !row.matches('a[href],[disabled],[aria-disabled="true"],[role="menuitemcheckbox"],[type="submit"]') &&
      !(row instanceof HTMLButtonElement && row.form && row.type === "submit") &&
      !row.matches(excluded) && !row.querySelector('a[href],[type="submit"],' + excluded);
  }


  async function waitFor(condition, current, timeout) {
    const until = performance.now() + timeout;
    while (current()) {
      const result = condition();
      if (result) return result;
      if (performance.now() >= until) break;
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    return null;
  }

  // @ is a mixed menu: a name or editor-controlled option alone is not proof
  // that a row is a skill. A typed marker, skill URI, or explicitly labelled
  // native skill group is required before automatic selection.
  function typedSkillRow(row, item) {
    const refs = skillRefs(row);
    if (refs.length) return !item.uri || refs.every((uri) => uri === item.uri);
    // Current Web groups results by entity type for non-exact queries.
    if (row.closest('[data-mention-section-id="skills"]')) return true;
    if (row.closest('[data-mention-section-id="skills-and-apps"]') &&
      row.localName === "button" && row.getAttribute("data-list-navigation-item") === "true") {
      return [...row.querySelectorAll("span,div")].some((label) => !label.children.length &&
        /^(\u043e\u0431\u043b\u0430\u0447\u043d\u044b\u0439 \u043d\u0430\u0432\u044b\u043a|\u043b\u043e\u043a\u0430\u043b\u044c\u043d\u044b\u0439 \u043d\u0430\u0432\u044b\u043a|cloud skill|local skill)$/i.test(label.textContent.trim()));
    }
    if (item.uri) return false;
    if (row.matches(skillMarker) || row.querySelector(skillMarker)) return true;
    const group = row.closest('[role="group"],[cmdk-group]');
    if (!group) return false;
    const label = group.getAttribute("aria-label") ||
      (group.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) =>
        document.getElementById(id)?.textContent || "").join(" ").trim() ||
      group.querySelector(":scope > [cmdk-group-heading],:scope > [role=heading]")?.textContent || "";
    return /^(skills|\u043d\u0430\u0432\u044b\u043a\u0438)$/i.test(label.trim());
  }

  // Web exposes the canonical plugin identity on the actionable native row,
  // not as an anchor. Its primary label is followed by a separate description.
  function nativePluginUri(row) {
    const id = row.getAttribute("data-plugin-impression-id");
    return row.localName === "button" && row.getAttribute("data-list-navigation-item") === "true" &&
      id && uriPattern.test("app://" + id) ? "app://" + id : undefined;
  }

  function matchesPluginRow(row, item) {
    const exact = nativePluginUri(row) || itemFromNode(row)?.uri;
    return (!item.uri || !exact || exact === item.uri) &&
      (item.uri && exact === item.uri || hasMenuLabel(row, item));
  }

  function rowForCatalogItem(rows, item, skill, editor, mixed = false) {
    const expected = nameKey(item.name);
    const named = rows.filter((row) => skill ? matchesSkillRow(row, item) && (!mixed || typedSkillRow(row, item)) :
      matchesPluginRow(row, item));
    const matches = named.filter((row) => !named.some((parent) => parent !== row && parent.contains(row)));
    if (matches.length !== 1 || !safeMenuRow(matches[0], skill)) return null;
    const row = matches[0];
    if (skill) {
      const proven = item.uri ? skillRefs(row).includes(item.uri) || mixed && typedSkillRow(row, item)
        : typedSkillRow(row, item) || !mixed && controlledSkillRow(row, editor);
      return proven ? row : null;
    }
    const exact = nativePluginUri(row) || itemFromNode(row)?.uri;
    if (item.uri ? exact === item.uri : exact || row.matches(appMarker) || row.querySelector(appMarker)) return row;
    return null;
  }

  function skillRefs(node) {
    return [node, ...node.querySelectorAll(referenceSelector)].map((element) => uriOf(element, skillUriPattern)).filter(Boolean);
  }

  function matchesSkillRow(row, item) {
    const refs = skillRefs(row);
    if (item.uri && refs.length) return refs.every((uri) => uri === item.uri);
    if (row.closest('[data-mention-section-id="skills-and-apps"]') && typedSkillRow(row, item)) {
      const key = (value) => nameKey(value)?.replace(/[-_\s]+/g, " ");
      return [row, ...row.querySelectorAll("span,div,p,strong,[aria-label],[data-label]")]
        .some((node) => [node.textContent, node.getAttribute("aria-label"), node.getAttribute("data-label")]
          .some((value) => key(value) === key(item.name)));
    }
    return hasMenuLabel(row, item);
  }

  function hasMenuLabel(row, item, exactCase = false) {
    const normalize = exactCase ? normalizedName : nameKey;
    return [row, ...row.querySelectorAll("span,div,p,strong,[aria-label],[data-label]")].some((node) =>
      [node.textContent, node.getAttribute("aria-label"), node.getAttribute("data-label")]
        .some((value) => normalize(value) === normalize(item.name)));
  }

  function menuArea(row, editor, skill = false) {
    if (!isVisible(row) || editor.contains(row) || row.contains(editor) || row.closest("[data-ai-extension-bundles]") || !safeMenuRow(row, skill)) {
      return false;
    }
    if (skill && row.matches('[role="listbox"],[role="menu"],[role="dialog"]')) return false;
    const section = row.closest("[data-mention-section-id]")?.getAttribute("data-mention-section-id");
    if (section && (skill ? !["skills", "skills-and-apps", "exact-matches"].includes(section) : ["skills", "files", "folders"].includes(section))) return false;
    const a = row.getBoundingClientRect();
    const b = editor.getBoundingClientRect();
    return a.height >= 12 && a.height <= 90 && a.width >= 50 &&
      a.left < b.right && a.right > b.left && a.top < b.bottom + 420 && a.bottom > b.top - 420;
  }

  function hasAvailableSuggestion(editor, item, skill, initialRows) {
    const matches = (row) => skill ? matchesSkillRow(row, item) :
      matchesPluginRow(row, item);
    if (menuRows().some((row) => !initialRows.has(row) && menuArea(row, editor, skill) && matches(row))) return true;
    // Some native menus use generic rows with a label and no accessible role.
    return [...document.querySelectorAll('button,span,[data-label],[aria-label]')].some((node) => {
      if (editor.contains(node) || node.closest('[disabled],[aria-disabled="true"],header,nav,aside')) return false;
      const exact = [node.textContent, node.getAttribute("data-label"), node.getAttribute("aria-label")]
        .some((text) => nameKey(text) === nameKey(item.name));
      return exact && (menuArea(node, editor, skill) || node.parentElement instanceof Element &&
        menuArea(node.parentElement, editor, skill));
    });
  }

  function rowShape(row) {
    const tag = row.localName;
    if (!["div", "button", "li", "span"].includes(tag)) return null;
    const label = normalizedName(row.innerText || row.textContent);
    if (!label) return null;
    const classes = [...row.classList].filter((name) => /^[\w-]{2,60}$/.test(name)).sort().slice(0, 8);
    return { tag, role: row.getAttribute("role") || "", classes, label: label.slice(0, 250), parent: row.parentElement?.localName || "" };
  }

  function learnedCandidates(item, editor, skill) {
    const known = item.learned;
    if (!known || !["div", "button", "li", "span"].includes(known.tag) || !Array.isArray(known.classes)) return [];
    const className = known.classes[0];
    const describedSkill = skill && nameKey(known.label) !== nameKey(item.name);
    const selector = !describedSkill && className && /^[\w-]{2,60}$/.test(className)
      ? known.tag + "." + CSS.escape(className) : known.tag;
    return [...document.querySelectorAll(selector)].filter((row) => {
      if (!menuArea(row, editor, skill)) return false;
      const shape = rowShape(row);
      return shape && shape.label === known.label && shape.role === known.role && shape.parent === known.parent &&
        (describedSkill || shape.classes.join(" ") === known.classes.join(" ")) &&
        (skill ? matchesSkillRow(row, item) : hasMenuLabel(row, item));
    });
  }

  function isFocused(editor) {
    const active = editor.getRootNode().activeElement;
    return active === editor || editor.contains(active);
  }

  // Preserve logical line breaks, not the browser's rendered innerText
  // spacing. ChatGPT represents paragraphs as blocks and hard breaks as BR.
  function draftWithBreaks(node) {
    if (isGhostDecoration(node) || isEditorSeparator(node) || isTrailingBreak(node)) return "";
    if (node.nodeType === Node.TEXT_NODE) return node.data;
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    if (node.tagName === "BR") return "\n";
    if (node.getAttribute("contenteditable") === "false") return draftText(node);
    let text = "";
    let prevBlock = false;
    let seen = false;
    for (const child of node.childNodes) {
      if (isGhostDecoration(child) || isEditorSeparator(child) || isTrailingBreak(child)) continue;
      const block = child.nodeType === Node.ELEMENT_NODE &&
        /^(P|DIV|LI|H[1-6]|PRE|BLOCKQUOTE)$/.test(child.tagName);
      if (seen && (block || prevBlock)) text += "\n";
      text += draftWithBreaks(child);
      seen = true;
      prevBlock = block;
    }
    return text;
  }

  async function insertSavedText(editor, entry, current) {
    const stopped = { kind: "stopped", message: "Insertion stopped. Check your draft." };
    if (!current()) return stopped;
    endOfEditor(editor);
    if (!current() || !isFocused(editor)) return stopped;
    const before = draftText(editor);
    const beforeWithBreaks = editor.matches("textarea") ? before : draftWithBreaks(editor);
    const original = snapshot(editor);
    const blank = !before && !hasDraftAtoms(editor);
    const text = (blank ? "" : "\n\n") + entry.text;
    const interruption = new AbortController();
    let ownAction = true;
    let edited = false;
    const stillCurrent = () => !edited && current();
    window.addEventListener("beforeinput", (event) => {
      if (!ownAction && event.isTrusted && (event.target === editor || editor.contains(event.target))) edited = true;
    }, {capture: true, signal: interruption.signal});
    try {
      document.execCommand("insertText", false, text);
      ownAction = false;
      // ProseMirror's native insertion can briefly contain transient DIV/BR
      // structures before reconciling to paragraph nodes. Wait for exact
      // logical line breaks and the original prefix, not a flattened string.
      const comparable = (value) => value.replaceAll("\u00a0", " ");
      const validate = () => {
        const preserve = editor.matches("textarea") || blank || keepsPrefix(original, snapshot(editor));
        const complete = editor.matches("textarea") ? draftText(editor) === before + text
          : comparable(draftWithBreaks(editor)) === comparable(beforeWithBreaks + text);
        return complete && preserve;
      };
      const confirmed = await waitFor(validate, stillCurrent, 500);
      if (!stillCurrent()) return stopped;
      if (!confirmed && draftText(editor) === before &&
        JSON.stringify(original) === JSON.stringify(snapshot(editor))) return { kind: "skipped" };
      const kind = entry.kind === "links" ? "link" : "prompt";
      return confirmed ? { kind: "added" }
        : { kind: "failed", message: `Could not confirm insertion of ${kind} “${entry.name}”. Check your draft.` };
    } finally {
      interruption.abort();
    }
  }

  async function insert(editor, entry, { current: contextIsCurrent, signal, notify }) {
    if (entry.kind === "prompts" || entry.kind === "links") {
      return insertSavedText(editor, entry, () => !signal.aborted && contextIsCurrent());
    }
    if (entry.kind !== "skills") return insertMention(editor, entry, { current: contextIsCurrent, signal, notify }, "@");
    // Try the current web picker first. Fall back only if the first query
    // was safely removed and the original draft was restored.
    const before = draftText(editor);
    const name = entry.query || entry.name;
    const context = { current: contextIsCurrent, signal, notify };
    // An exact @ query in the current Web UI returns a generic exact-matches
    // section with no entity kind. A one-character-shorter query exposes the
    // native skills section. Match the full stored name, not the prefix.
    const partial = editor.getAttribute("data-composer-markdown") !== null && [...name].length > 1
      ? [...name].slice(0, -1).join("") : name;
    const dot = typeof location !== "undefined" && /^\/dots(?:\/|$)/.test(location.pathname);
    const nativeCloudSkill = dot || editor.getAttribute("data-codex-composer") === "true";
    const routes = [...(nativeCloudSkill ? [["$", name]] : []), ...(partial !== name ? [["@", partial]] : []),
      ["@", name], ["/", name], ...(!nativeCloudSkill ? [["$", name]] : [])];
    let result;
    for (const [prefix, query] of routes) {
      if (before.endsWith(prefix + query)) return { kind: "skipped" };
      result = await insertMention(editor, entry, context, prefix, query);
      if (result.kind !== "skipped" || signal.aborted || !contextIsCurrent() || draftText(editor) !== before) return result;
    }
    return result;
  }

  async function insertMention(editor, entry, { current: contextIsCurrent, signal, notify }, prefix, lookupName) {
    const skill = entry.kind === "skills";
    const mixed = skill && prefix !== "/";
    const noun = skill ? "skill" : "app";
    const item = { name: entry.query || entry.name, uri: entry.uri, learned: entry.learned };
    const chipMatches = (node) => {
      if (!isVisible(node)) return false;
      const cloudPath = node.getAttribute("skill-mention-path");
      if (cloudPath) {
        return skillUriPattern.test(cloudPath) && (!item.uri || cloudPath === item.uri) &&
          nameKey(node.getAttribute("skill-mention-name")) === nameKey(item.name);
      }
      const browserPath = node.getAttribute("browser-skill-mention-path");
      if (browserPath) {
        const actual = /^browser-skill:\/\/\/([^/?#]+)(?:[?#]|$)/.exec(browserPath)?.[1];
        const expected = item.uri && /^skill:\/\/user\/([^/]+)\//.exec(item.uri)?.[1];
        if (!actual || item.uri && actual !== expected) return false;
        return [node.getAttribute("browser-skill-mention-name"), node.getAttribute("browser-skill-mention-display-name"),
          node.getAttribute("data-prompt-link-label"), node.textContent].some((value) => nameKey(value) === nameKey(item.name));
      }
      return item.uri ? skillRefs(node).includes(item.uri)
        : nameKey(node.getAttribute("data-label") || node.textContent) === nameKey(item.name);
    };
    const genericSkillChip = '[contenteditable="false"],[data-type="mention"],[data-node-type="mention"],[data-mention-type]';
    const oldChips = skill ? new Set(editor.querySelectorAll(genericSkillChip)) : null;
    let typedChoice = false;
    const selected = (afterChoice = false) => skill ? [...editor.querySelectorAll(skillMarker)].some((node) =>
      !node.closest(nonSkillMarker) && chipMatches(node)) ||
      afterChoice && (!mixed || typedChoice) && [...editor.querySelectorAll(genericSkillChip)].some((node) =>
        !oldChips.has(node) && !node.closest(nonSkillMarker) && !node.querySelector(nonSkillMarker) && chipMatches(node))
      : nativeItems(editor).some((mention) =>
      item.uri ? mention.uri === item.uri : nameKey(mention.name) === nameKey(item.name));
    if (selected()) return { kind: "present" };
    const prior = draftText(editor);
    const search = prefix + (lookupName || item.name);
    if (prior.endsWith(search)) return { kind: "skipped" };
    const initialRows = new Set(menuRows());
    const initialLearned = new Set(learnedCandidates(item, editor, skill));
    const abort = new AbortController();
    let interrupted = false;
    let ownAction = false;
    let queryInserted = false;
    let waitingForChoice = false;
    let manualChoice = false;
    let autoSkillChoice = false;
    let manualShape;
    let choiceDeadline;
    const current = () => !signal.aborted && !interrupted && contextIsCurrent();
    const nextRow = () => {
      const learned = learnedCandidates(item, editor, skill).filter((row) => {
        const uri = nativePluginUri(row) || itemFromNode(row)?.uri;
        return !initialLearned.has(row) && (!item.uri || uri === item.uri || skill && !uri && typedSkillRow(row, item)) && (!mixed || typedSkillRow(row, item));
      });
      if (learned.length === 1) return learned[0];
      if (learned.length > 1) return null;
      return rowForCatalogItem(menuRows().filter((row) => !initialRows.has(row) && menuArea(row, editor, skill)), item, skill, editor, mixed);
    };
    const query = separator(editor) + search;
    const comparable = (text) => text.replaceAll("\u00a0", " ");
    const queryIntact = () => comparable(draftText(editor)) === comparable(prior + query);
    const isManualQuery = () => (waitingForChoice || skill && queryInserted) && !manualChoice && queryIntact();
    function chooseManually(rows) {
      manualChoice = true;
      typedChoice = mixed && rows.some((row) => typedSkillRow(row, item));
      const shapes = rows.map(rowShape).filter(Boolean);
      const actionable = skill && shapes.find((shape) => shape.tag === "button" || ["option", "menuitem"].includes(shape.role));
      manualShape = actionable || shapes.find((shape) => nameKey(shape.label) !== nameKey(item.name)) ||
        (skill ? shapes[0] : undefined);
      if (!rows.length) choiceDeadline = performance.now() + 900;
    }
    const listener = { capture: true, signal: abort.signal };
    window.addEventListener("beforeinput", (event) => {
      const skillReplacement = autoSkillChoice && (event.target === editor || editor.contains(event.target)) &&
        ["insertText", "insertReplacementText"].includes(event.inputType);
      if (event.isTrusted && !ownAction && !manualChoice && !skillReplacement) interrupted = true;
    }, listener);
    window.addEventListener("keydown", (event) => {
      if (!event.isTrusted || ownAction) return;
      if (skill && isManualQuery() && isFocused(editor) && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        if (event.key === "ArrowUp" || event.key === "ArrowDown") return;
        if (event.key === "Enter" || event.key === "Tab") {
          const rows = menuRows().filter((row) => !initialRows.has(row) && menuArea(row, editor, true) && matchesSkillRow(row, item));
          const active = editor.getAttribute("aria-activedescendant");
          const highlighted = rows.filter((row) => (active && row.id === active) || row.getAttribute("aria-selected") === "true" || row.getAttribute("aria-current") === "true");
          chooseManually(highlighted.length === 1 ? highlighted : rows.length === 1 ? rows : []);
          return;
        }
      }
      interrupted = true;
    }, listener);
    window.addEventListener("pointerdown", (event) => {
      if (!event.isTrusted || ownAction) return;
      if (!isManualQuery()) {
        interrupted = true;
        return;
      }
      const rows = event.composedPath().filter((node) =>
        node instanceof Element && menuArea(node, editor, skill) &&
        (skill ? matchesSkillRow(node, item) : matchesPluginRow(node, item)));
      if (!rows.length && !skill) {
        interrupted = true;
        return;
      }
      chooseManually(rows);
    }, listener);
    const stopped = () => ({ kind: "stopped", message: "Insertion stopped. Check your draft." });
    try {
      if (!current()) return stopped();
      endOfEditor(editor);
      if (!current() || !isFocused(editor)) return stopped();
      const original = snapshot(editor);
      const placeholderOnly = !prior && !hasDraftAtoms(editor);
      const preserved = () => placeholderOnly || keepsPrefix(original, snapshot(editor));
      const restored = () => comparable(draftText(editor)) === comparable(prior) &&
        (placeholderOnly || JSON.stringify(original) === JSON.stringify(snapshot(editor)));
      function skipUnavailable() {
        if (!current() || !queryIntact() || !preserved()) return null;
        ownAction = true;
        const removed = removeQuerySuffix(editor, draftText(editor).slice(prior.length));
        ownAction = false;
        return removed && current() && restored() ? { kind: "skipped" } : null;
      }
      ownAction = true;
      document.execCommand("insertText", false, query);
      ownAction = false;
      queryInserted = true;
      if (current() && restored()) return { kind: "skipped" };
      if (!current() || !queryIntact() || !preserved()) {
        return { kind: "failed", message: "Could not confirm the search query. Check your draft." };
      }
      const row = await waitFor(() => manualChoice || nextRow(), current, 1700);
      if (!current()) return stopped();
      if (!manualChoice) {
        if (!queryIntact() || !preserved()) {
          return { kind: "failed", message: `The draft changed before selecting “${item.name}”. Check the input.` };
        }
        if (row?.isConnected && nextRow() === row) {
          if (skill && !item.learned) manualShape = rowShape(row);
          typedChoice = mixed && typedSkillRow(row, item);
          autoSkillChoice = skill;
          ownAction = true;
          row.click();
          ownAction = false;
        } else {
          if (!hasAvailableSuggestion(editor, item, skill, initialRows)) {
            return skipUnavailable() ?? { kind: "failed", message: `Could not clear the query ${search}. Check your draft.` };
          }
          waitingForChoice = true;
          notify(`Choose the ${noun} “${item.name}” in the ${prefix} menu. If it did not open, click Cancel.`);
        }
      }
      const confirmed = await waitFor(() => (!waitingForChoice || manualChoice) &&
        !draftText(editor).endsWith(search) && selected(true),
      () => current() && (choiceDeadline === undefined || performance.now() < choiceDeadline), waitingForChoice || manualChoice ? 30_000 : 1000);
      if (!current() || !confirmed && choiceDeadline !== undefined) return stopped();
      if (!confirmed || !preserved()) {
        return skipUnavailable() ?? { kind: "failed", message: `Could not confirm “${item.name}”. Check the menu and draft.` };
      }
      return { kind: "added", learned: manualShape };
    } finally {
      abort.abort();
    }
  }

  globalThis.bundlesNativeMenu = { bindSelector, isVisible, usableEditor, insert };
})();
