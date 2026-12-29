import { COLLECTIONS, MAX_IMPORT_BYTES, MAX_PROMPT_LENGTH, nameKey, TEXT_COLLECTIONS } from "./profile.mjs";
import "./set-filter.js";

const { createSetFilter, tagCaption } = globalThis.bundlesSetFilter;

const screen = document.querySelector("#screen");
const feedback = document.querySelector("#feedback");
const tabs = [...document.querySelectorAll("[data-tab]")];
const dialog = document.querySelector("#confirm");
const fileInput = document.querySelector("#import-file");
const restoreComposer = document.querySelector("#restore-composer");
let profile;
let section = "plugins";
let collection = "plugins";
let busy = false;
let reordering = false;
const titles = { plugins: "Apps", skills: "Skills", links: "Links", prompts: "Prompts" };
const addLabels = { plugins: "Add app", skills: "Add skill", links: "Add link", prompts: "Add prompt" };
const marks = { skills: "@", links: "↗", prompts: "¶" };
const collectionEntries = () => COLLECTIONS.flatMap((list) => profile[list]);

function element(tag, text = "", className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, action, className = "", accessibleName) {
  const node = element("button", text, className);
  node.type = "button";
  if (accessibleName) node.setAttribute("aria-label", accessibleName);
  if (action) node.addEventListener("click", action);
  return node;
}

function field(text, value = "", options = {}) {
  const wrapper = element("label", text);
  const input = document.createElement("input");
  input.type = "text";
  input.value = value;
  input.required = Boolean(options.required);
  input.maxLength = options.maxLength ?? 101;
  input.placeholder = options.placeholder ?? "";
  wrapper.append(input);
  return { wrapper, input };
}

function searchField(placeholder) {
  const input = document.createElement("input");
  input.type = "search";
  input.placeholder = placeholder;
  input.setAttribute("aria-label", placeholder);
  return input;
}

function status(text = "", error = false) {
  feedback.textContent = text;
  feedback.hidden = !text;
  feedback.toggleAttribute("data-error", error);
}

async function request(message) {
  const response = await chrome.runtime.sendMessage({ channel: "plugin-sets.settings", ...message });
  if (!response) throw new Error("Extension settings are unavailable.");
  if (response.error) throw new Error(response.error);
  if (response.conflict) {
    profile = response.profile;
    renderList();
    throw new Error("Settings changed in another window. Review the updated list and try again.");
  }
  return response;
}

async function perform(action) {
  if (busy) return;
  busy = true;
  try { await action(); }
  catch (error) { status(error.message || "Could not complete the action.", true); }
  finally { busy = false; }
}

async function diagnostic(code) {
  try { await request({ type: "recordDiagnostic", code }); }
  catch { /* The original popup error remains available when the log cannot be saved. */ }
}

function downloadJson(value, name) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

async function save(change, message, revision = profile.revision, focusId) {
  const response = await request({ type: "change", revision, change });
  profile = response.profile;
  renderList(focusId);
  status(message);
}

function confirm(title, text, action) {
  document.querySelector("#confirm-title").textContent = title;
  document.querySelector("#confirm-text").textContent = text;
  document.querySelector("#confirm-action").textContent = action;
  dialog.returnValue = "";
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "yes"), { once: true });
    dialog.showModal();
  });
}

function navigate(next) {
  if (!profile || busy) return;
  section = next;
  reordering = false;
  status();
  renderList();
}

function header(title, action) {
  const row = element("div", "", "section-title");
  row.append(element("h2", title));
  if (action) row.append(action);
  return row;
}

function card(title, detail, mark, edit) {
  const row = element("li", "", "card");
  const badge = element("span", mark, "badge");
  badge.setAttribute("aria-hidden", "true");
  const description = element("div", "", "summary");
  description.append(element("strong", title), element("p", detail));
  row.append(badge, description, button("⋯", edit, "icon-button", `Edit “${title}”`));
  return row;
}

function renderList(focusId) {
  const isCollection = section === "plugins";
  const listKey = isCollection ? collection : "sets";
  const plugins = listKey === "plugins";
  const catalog = collectionEntries();
  document.querySelector("#plugin-count").textContent = catalog.length;
  document.querySelector("#set-count").textContent = profile.sets.length;
  for (const tab of tabs) {
    if (tab.dataset.tab === section) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  }
  const entries = profile[listKey];
  if (entries.length < 2) reordering = false;
  const edit = isCollection ? (plugins ? editPlugin : (entry) => editExtra(listKey, entry)) : editSet;
  const add = button(isCollection ? addLabels[listKey] : "New bundle", () => edit(), "primary");
  add.disabled = !isCollection && !catalog.length;
  screen.replaceChildren();
  if (isCollection) {
    const sections = element("div", "", "collection-tabs");
    for (const list of COLLECTIONS) {
      const tab = button(titles[list], () => {
        if (busy || collection === list) return;
        collection = list;
        navigate("plugins");
        screen.querySelector('[aria-pressed="true"]')?.focus();
      });
      tab.setAttribute("aria-pressed", String(list === listKey));
      sections.append(tab);
    }
    screen.append(sections);
  }
  screen.append(header(isCollection ? titles[listKey] : "Bundles", add));
  if (!entries.length) {
    const empty = element("div", "", "empty");
    const collectionHint = { plugins: "Add apps by name.", skills: "Add skills by name from the Skills section of the @ menu.",
      links: "Save links, paths, and notes to insert into a draft.",
      prompts: "Save reusable text to insert with a bundle." };
    empty.append(element("p", isCollection ? collectionHint[listKey] : catalog.length
      ? "Combine apps, skills, links, and prompts from your collection into a bundle." : "Add something to your collection first."));
    if (!isCollection && !catalog.length) empty.append(button("Open collection", () => navigate("plugins")));
    screen.append(empty);
    return;
  }
  const search = isCollection ? searchField("Search this section") : null;
  const list = element("ul", "", "cards");
  const names = new Map(catalog.map((item) => [item.id, item.name]));
  const filter = isCollection ? null : createSetFilter(entries, names, () => draw());
  const draw = () => {
    const term = nameKey(search?.value.trim() ?? "");
    list.replaceChildren();
    for (const [index, entry] of entries.entries()) {
      if (!reordering && (filter ? !filter.matches(entry) :
        !nameKey(entry.name).includes(term) && !(entry.query && nameKey(entry.query).includes(term)))) continue;
      const detail = plugins || listKey === "skills"
        ? entry.learned ? "Selection saved" : entry.uri ? "Link saved · verification required" : "Needs matching"
        : TEXT_COLLECTIONS.includes(listKey) ? `${entry.text.length.toLocaleString("en")} chars`
          : entry.members.length ? entry.members.map((id) => names.get(id)).join(" · ") : "Empty bundle";
      const mark = plugins ? [...entry.name].slice(0, 2).join("").toUpperCase()
        : isCollection ? marks[listKey] : String(entry.members.length);
      const row = card(entry.name, detail, mark, () => edit(entry));
      if (filter) row.querySelector(".summary").append(element("p", tagCaption(entry), "set-tags"));
      if (reordering) {
        const move = (direction) => void perform(() => save({
          type: "move", list: listKey, id: entry.id, direction,
        }, "Order saved.", profile.revision, entry.id));
        const up = button("↑", () => move(-1), "icon-button", `Move “${entry.name}” up`);
        const down = button("↓", () => move(1), "icon-button", `Move “${entry.name}” down`);
        up.disabled = index === 0;
        down.disabled = index === entries.length - 1;
        row.lastElementChild.replaceWith(up, down);
        list.append(row);
        if (focusId === entry.id) (up.disabled ? down : up).focus();
      } else list.append(row);
    }
    if (!list.childElementCount) list.append(element("li", "No results found.", "empty"));
  };
  search?.addEventListener("input", draw);
  const controls = element("div", "", "list-controls");
  if (!reordering && search) controls.append(search);
  if (entries.length > 1) controls.append(button(reordering ? "Done" : "Reorder", () => {
    if (busy) return;
    reordering = !reordering;
    renderList();
    screen.querySelector(".list-controls button")?.focus();
  }, "quiet-button"));
  if (filter && !reordering) screen.append(filter.controls);
  screen.append(controls, list);
  draw();
}

function openEditor(title) {
  status();
  const form = document.createElement("form");
  const back = button("‹ Back", () => navigate(section), "form-back");
  screen.replaceChildren(back, header(title), form);
  return form;
}

function finishEditor(form, submit, remove) {
  const actions = element("div", "", "form-actions");
  if (remove) actions.append(button("Delete", () => void perform(remove), "danger"));
  const saveButton = button("Save", null, "primary");
  saveButton.type = "submit";
  actions.append(saveButton);
  form.append(actions);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void perform(submit);
  });
}

function mentionAdvanced(entry, skill = false) {
  const query = field("Name to search in ChatGPT", entry?.query,
    { placeholder: "Defaults to the display name" });
  const uri = field(skill ? "Skill URI" : "App URI", entry?.uri,
    { maxLength: 210, placeholder: skill ? "skill://…" : "app://… or plugin://…" });
  const advanced = document.createElement("details");
  advanced.append(element("summary", "Advanced"), query.wrapper, uri.wrapper);
  return { advanced, query, uri };
}

function editPlugin(entry) {
  if (busy) return;
  const form = openEditor(entry ? "Edit app" : "New app");
  const name = field("App name", entry?.name, { required: true, placeholder: "@Example App" });
  const { advanced, query, uri } = mentionAdvanced(entry);
  form.append(name.wrapper, element("p", "Enter the name exactly as it appears in the ChatGPT @ menu.", "hint"), advanced);
  const revision = profile.revision;
  finishEditor(form, () => save({ type: "savePlugin", entry: {
    id: entry?.id, name: name.input.value, query: query.input.value, uri: uri.input.value,
  } }, "App saved.", revision), entry ? async () => {
    const used = profile.sets.filter((set) => set.members.includes(entry.id));
    const note = used.length ? `The app will also be removed from bundles: ${used.map((set) => set.name).join(", ")}.`
      : "The item will be removed from your collection.";
    if (await confirm(`Delete “${entry.name}”?`, note, "Delete")) {
      await save({ type: "deletePlugin", id: entry.id, removeFromSets: true }, "App deleted.", revision);
    }
  } : null);
  name.input.focus();
}

function editExtra(list, entry) {
  if (busy) return;
  const skill = list === "skills";
  const link = list === "links";
  const form = openEditor(skill ? entry ? "Edit skill" : "New skill" : titles[list]);
  const name = field(skill ? "Skill name" : link ? "Name" : "Prompt name", entry?.name,
    { required: true, maxLength: link ? 100 : undefined,
      placeholder: skill ? "@skill-creator" : link ? "e.g. Project sources" : "e.g. Research summary" });
  form.append(name.wrapper);
  let text;
  const options = skill ? mentionAdvanced(entry, true) : null;
  if (options) {
    form.append(element("p", "Enter the name from the Skills section in the ChatGPT @ menu. The legacy / menu is also supported.", "hint"), options.advanced);
  } else {
    const label = element("label", link ? "Text" : "Prompt text");
    text = document.createElement("textarea");
    text.value = entry?.text ?? "";
    text.required = true;
    text.maxLength = MAX_PROMPT_LENGTH;
    text.placeholder = link ? "Links, paths, and notes" : "Paste reusable text";
    label.append(text);
    form.append(label, element("p", "Up to 500,000 characters. Long text scrolls inside the field.", "hint"));
  }
  const revision = profile.revision;
  finishEditor(form, () => save({ type: "saveExtra", list, entry: { id: entry?.id, name: skill ? name.input.value.replace(/^\s*[@/$]/, "") : name.input.value,
    ...(options ? { query: options.query.input.value.replace(/^\s*[@/$]/, ""), uri: options.uri.input.value } : { text: text.value }) } },
    skill ? "Skill saved." : "Item saved.", revision), entry ? async () => {
    const used = profile.sets.filter((set) => set.members.includes(entry.id));
    const note = used.length ? `The item will also be removed from bundles: ${used.map((set) => set.name).join(", ")}.`
      : "The item will be removed from your collection.";
    if (await confirm(`Delete “${entry.name}”?`, note, "Delete")) {
      await save({ type: "deleteExtra", list, id: entry.id, removeFromSets: true }, "Item deleted.", revision);
    }
  } : null);
  name.input.focus();
}

function editSet(entry) {
  const catalog = collectionEntries();
  if (busy || !catalog.length && !entry) return;
  const form = openEditor(entry ? "Edit bundle" : "New bundle");
  const name = field("Bundle name", entry?.name, { required: true, placeholder: "e.g. Research" });
  const tags = field("Tags", entry?.tags?.join(", "), { maxLength: 2000, placeholder: "e.g. Work, Research" });
  const tagHint = element("p", "Separate with commas. Leave blank for “Untagged”.", "hint");
  tagHint.id = "set-tags-hint";
  tags.input.setAttribute("aria-describedby", tagHint.id);
  const members = [...(entry?.members ?? [])];
  const byId = new Map(catalog.map((item) => [item.id, item]));
  const selection = document.createElement("fieldset");
  const search = searchField("Search collection");
  const checklist = element("ul", "", "checklist");
  selection.append(element("legend", "From your collection"), search, checklist);
  const order = document.createElement("fieldset");
  const ordered = element("ol", "", "order");
  order.append(element("legend", "Insertion order"), ordered);
  form.append(name.wrapper, tags.wrapper, tagHint, selection, order);
  if (!entry) form.append(element("p", "Choose a saved bundle beside the ChatGPT input. If the native @ or / menu opens, select the appropriate app or skill.", "hint set-hint"));

  function drawOrder(focus) {
    order.hidden = !members.length;
    ordered.replaceChildren();
    for (const [index, id] of members.entries()) {
      const title = byId.get(id).name;
      const row = element("li");
      function move(offset) {
        [members[index], members[index + offset]] = [members[index + offset], members[index]];
        drawOrder(id);
      }
      const up = button("↑", () => move(-1), "icon-button", `Move ${title} up`);
      const down = button("↓", () => move(1), "icon-button", `Move ${title} down`);
      up.disabled = index === 0;
      down.disabled = index === members.length - 1;
      row.append(element("span", `${index + 1}. ${title}`), up, down);
      ordered.append(row);
      if (focus === id) (up.disabled ? down : up).focus();
    }
  }
  function drawChecklist() {
    checklist.replaceChildren();
    const term = nameKey(search.value.trim());
    for (const list of COLLECTIONS) {
      const matches = profile[list].filter((item) => nameKey(item.name).includes(term) ||
        item.query && nameKey(item.query).includes(term));
      if (!matches.length) continue;
      checklist.append(element("li", titles[list], "collection-group"));
      for (const item of matches) {
        const row = element("li");
        const caption = element("label");
        const check = document.createElement("input");
        check.type = "checkbox";
        check.checked = members.includes(item.id);
        check.addEventListener("change", () => {
          if (check.checked) members.push(item.id);
          else members.splice(members.indexOf(item.id), 1);
          drawOrder();
        });
        caption.append(check, item.name);
        row.append(caption);
        checklist.append(row);
      }
    }
    if (!checklist.childElementCount) checklist.append(element("li", "No results found.", "hint"));
  }
  search.addEventListener("input", drawChecklist);
  drawChecklist();
  drawOrder();
  const revision = profile.revision;
  finishEditor(form, () => save({ type: "saveSet", entry: { id: entry?.id, name: name.input.value, members,
    tags: tags.input.value.split(",").map((tag) => tag.trim()).filter(Boolean) } },
    "Bundle saved.", revision), entry ? async () => {
    if (await confirm(`Delete “${entry.name}”?`, "Items will remain in your collection.", "Delete")) {
      await save({ type: "deleteSet", id: entry.id }, "Bundle deleted.", revision);
    }
  } : null);
  name.input.focus();
}

for (const tab of tabs) tab.addEventListener("click", () => navigate(tab.dataset.tab));
document.querySelector("#import").addEventListener("click", () => { if (profile && !busy) fileInput.click(); });
fileInput.addEventListener("change", () => {
  const [file] = fileInput.files;
  fileInput.value = "";
  if (!file) return;
  void perform(async () => {
    if (file.size > MAX_IMPORT_BYTES) {
      await diagnostic("IMPORT_TOO_LARGE");
      throw new Error("The file must be no larger than 20 MB.");
    }
    let data;
    try { data = JSON.parse(await file.text()); }
    catch {
      await diagnostic("IMPORT_JSON_INVALID");
      throw new Error("Choose a valid JSON file.");
    }
    const revision = profile.revision;
    const { summary } = await request({ type: "preview", revision, data });
    const message = [
      `Apps to add: ${summary.pluginsAdded}. Bundles: ${summary.setsAdded}.`,
      `Skills to add: ${summary.skillsAdded}. Prompts: ${summary.promptsAdded}.`,
      `Links to add: ${summary.linksAdded}.`,
      `Existing items will be kept. Existing apps: ${summary.pluginsKept}; bundles: ${summary.setsKept}.`,
      summary.setsRenamed ? `Bundles with the same name but different contents: ${summary.setsRenamed}. A number will be appended.` : "",
      summary.setsTagged ? `Tags will be added to existing bundles: ${summary.setsTagged}.` : "",
      summary.learnedOmitted ? "Imported menu matches need confirmation in ChatGPT. Local matches will be kept." : "",
    ].filter(Boolean).join("\n");
    if (!summary.pluginsAdded && !summary.skillsAdded && !summary.linksAdded && !summary.promptsAdded &&
        !summary.setsAdded && !summary.setsTagged) {
      status(message);
      return;
    }
    if (await confirm("Import settings", message, "Merge")) {
      await save({ type: "import", data }, "Settings merged.", revision);
    }
  });
});
document.querySelector("#export").addEventListener("click", () => {
  if (!profile) return;
  void perform(async () => {
    try {
      const response = await request({ type: "get" });
      downloadJson(response.profile, "plugin-sets.json");
    } catch (error) {
      await diagnostic("EXPORT_FAILED");
      throw error;
    }
    status("Settings file ready.");
  });
});

document.querySelector("#diagnostics").addEventListener("submit", (event) => {
  event.preventDefault();
  const dates = new FormData(event.currentTarget);
  void perform(async () => {
    const { report } = await request({ type: "exportDiagnostics", from: dates.get("from"), through: dates.get("through") });
    downloadJson(report, "plugin-sets-diagnostics.json");
    status(`Log file ready. Events: ${report.events.length}.`);
  });
});

restoreComposer.addEventListener("click", () => void perform(async () => {
  const { composer } = await request({ type: "restoreComposer" });
  if (composer === "ready") {
    restoreComposer.hidden = true;
    status("The Bundles button has been restored. Close this window.");
  } else if (composer === "outside") {
    status("Open a ChatGPT tab first.", true);
  } else if (composer === "unavailable") {
    status("This page has no supported ChatGPT input. Open a chat and try again.", true);
  } else if (composer === "reload") {
    status("This tab still uses an older version. Save your draft and reload ChatGPT.", true);
  } else {
    status("Could not enable the button. Check the extension's access to chatgpt.com.", true);
  }
}));

try {
  ({ profile } = await request({ type: "get" }));
  renderList();
} catch (error) {
  screen.replaceChildren(element("p", "Collection unavailable. Close and reopen the extension window.", "empty"));
  status(error.message, true);
} finally {
  screen.removeAttribute("aria-busy");
}

void request({ type: "composerStatus" }).then(({ composer }) => {
  restoreComposer.hidden = composer !== "missing";
}).catch(() => {});
