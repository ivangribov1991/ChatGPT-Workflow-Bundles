export const PROFILE_KEY = "plugin-sets.profile";
export const MAX_IMPORT_BYTES = 20_000_000;
export const MAX_PROMPT_LENGTH = 500_000;
export const TEXT_COLLECTIONS = ["links", "prompts"];
const EXTRA_COLLECTIONS = ["skills", ...TEXT_COLLECTIONS];
export const COLLECTIONS = ["plugins", ...EXTRA_COLLECTIONS];
const SCHEMA = 3;
const ID = /^[a-z0-9_-]{1,80}$/i;
const URI = /^(?:app|plugin):\/\/[a-zA-Z0-9][a-zA-Z0-9_.@-]{0,199}$/;
const SKILL_URI = /^skill:\/\/[a-zA-Z0-9][a-zA-Z0-9_./@-]{0,199}$/;

function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}

function label(raw, type) {
  const value = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  requireThat(value && value.length <= 100 && !/[\u0000-\u001f\u007f<>]/.test(value),
    `Enter a valid ${type} (up to 100 characters).`);
  return value;
}

export function nameKey(name) {
  return name.normalize("NFKC").toLowerCase();
}

function identity(plugin) {
  return plugin.uri || `name:${nameKey(plugin.query)}`;
}

function learnedRow(row) {
  if (!row || !["div", "button", "li", "span"].includes(row.tag) ||
    typeof row.label !== "string" || !row.label.trim() || row.label.length > 250 ||
    typeof row.role !== "string" || !/^[\w-]{0,32}$/.test(row.role) ||
    typeof row.parent !== "string" || !/^[a-z0-9-]{0,32}$/.test(row.parent) ||
    !Array.isArray(row.classes) || row.classes.length > 8 ||
    !row.classes.every((value) => typeof value === "string" && /^[\w-]{2,60}$/.test(value))) return undefined;
  return { tag: row.tag, label: row.label, role: row.role, parent: row.parent, classes: [...row.classes] };
}

function pluginFields(raw) {
  requireThat(typeof raw?.name === "string" && (raw.query === undefined || typeof raw.query === "string"),
    "Enter an app name and optionally a search name.");
  const name = label(raw.name.replace(/^\s*@/, ""), "app name");
  const query = label((raw.query || name).replace(/^\s*@/, ""), "search name");
  requireThat(!/[@\[\]]/.test(query), "The search name must not contain @, [, or ].");
  const uri = raw.uri?.trim?.() || "";
  requireThat(!raw.uri || (typeof raw.uri === "string" && URI.test(uri)),
    "Enter an app://… or plugin://… URI.");
  return { name, query, ...(uri ? { uri } : {}) };
}

function mentionRecord(raw, fields, keepLearned) {
  requireThat(typeof raw?.id === "string" && ID.test(raw.id), "The file contains an invalid item ID.");
  const learned = keepLearned && learnedRow(raw.learned);
  return { id: raw.id, ...fields(raw), ...(learned ? { learned } : {}) };
}

function extraFields(raw, list) {
  if (list === "skills") {
    const name = label(typeof raw?.name === "string" ? raw.name.replace(/^\s*\//, "") : "", "skill name");
    requireThat(raw.query === undefined || typeof raw.query === "string", "Enter a valid search name.");
    const query = label((raw.query || name).replace(/^\s*\//, ""), "search name");
    requireThat(!/[/@\[\]]/.test(name + query), "Enter a skill name from the mention menu.");
    const uri = typeof raw.uri === "string" ? raw.uri.trim() : "";
    requireThat(raw.uri === undefined || typeof raw.uri === "string" && (!uri || SKILL_URI.test(uri)),
      "Enter a skill://… URI or leave blank.");
    return { name, query, ...(uri ? { uri } : {}) };
  }
  const kind = list === "links" ? "link" : "prompt";
  const name = label(raw?.name, `${kind} name`);
  const text = typeof raw?.text === "string" ? raw.text.replace(/\r\n?/g, "\n") : "";
  requireThat(text.trim() && text.length <= MAX_PROMPT_LENGTH && !text.includes("\0"),
    `Enter ${kind} text up to 500,000 characters.`);
  return { name, text };
}

function uniqueTags(tags) {
  const byKey = new Map();
  for (const tag of tags) {
    const key = nameKey(tag);
    if (!byKey.has(key)) byKey.set(key, tag);
  }
  return [...byKey.values()];
}

function setRecord(raw, ids) {
  requireThat(typeof raw?.id === "string" && ID.test(raw.id), "The file contains an invalid bundle ID.");
  requireThat(Array.isArray(raw.members) && new Set(raw.members).size === raw.members.length &&
    raw.members.every((id) => ids.has(id)), "The bundle contains an unknown or duplicate item.");
  requireThat(raw.tags === undefined || Array.isArray(raw.tags), "Bundle tags must be a list.");
  const tags = uniqueTags((raw.tags ?? []).map((tag) => {
    const value = label(tag, "tag name");
    requireThat(value.length <= 40 && !value.includes(",") && !["untagged", "\u0431\u0435\u0437 \u0442\u0435\u0433\u0430"].includes(nameKey(value)),
      "Enter a tag of up to 40 characters. “Untagged” is assigned automatically.");
    return value;
  }));
  return { id: raw.id, name: label(raw.name, "bundle name"), members: [...raw.members], ...(tags.length ? { tags } : {}) };
}

export function parseProfile(raw, keepLearned = true) {
  const version = raw?.schemaVersion;
  requireThat([1, 2, SCHEMA].includes(version), "The file has an unsupported settings version.");
  requireThat(Array.isArray(raw.plugins) && Array.isArray(raw.sets), "The file has no collection or bundle list.");
  const plugins = raw.plugins.map((entry) => mentionRecord(entry, pluginFields, keepLearned));
  const extras = {};
  for (const list of EXTRA_COLLECTIONS) {
    const values = version === 1 || (version === 2 && list === "links") ? [] : raw[list];
    requireThat(Array.isArray(values), "A collection section is missing from the file.");
    extras[list] = values.map((entry) => {
      if (list === "skills") return mentionRecord(entry, (raw) => extraFields(raw, list), keepLearned);
      requireThat(typeof entry?.id === "string" && ID.test(entry.id), "The file contains an invalid item ID.");
      return { id: entry.id, ...extraFields(entry, list) };
    });
    requireThat(new Set(extras[list].map((entry) => nameKey(entry.name))).size === values.length,
      "The file has duplicate names in the same collection section.");
  }
  const entries = [...plugins, ...Object.values(extras).flat()];
  const ids = new Set(entries.map((entry) => entry.id));
  requireThat(ids.size === entries.length && new Set(plugins.map(identity)).size === plugins.length,
    "The file has duplicate collection items.");
  const sets = raw.sets.map((entry) => setRecord(entry, ids));
  requireThat(new Set(sets.map((entry) => entry.id)).size === sets.length &&
    new Set(sets.map((entry) => nameKey(entry.name))).size === sets.length, "The file has duplicate bundles.");
  return { schemaVersion: SCHEMA, revision: Number.isSafeInteger(raw.revision) && raw.revision >= 0 ? raw.revision : 0,
    plugins, ...extras, sets };
}

export function migrateLegacy(storage, createId = () => crypto.randomUUID()) {
  const records = new Map();
  for (const [key, entry] of Object.entries(storage)) {
    if (!key.startsWith("p0.catalog.")) continue;
    try {
      const fields = pluginFields(entry);
      const id = identity(fields);
      const previous = records.get(id);
      const learned = learnedRow(entry.learned) || previous?.learned;
      records.set(id, { id: previous?.id || createId(), ...fields, ...(learned ? { learned } : {}) });
    } catch {
      // The legacy key remains available even when its value cannot be migrated.
    }
  }
  return { schemaVersion: SCHEMA, revision: 0, plugins: [...records.values()], skills: [], links: [], prompts: [], sets: [] };
}

export function mergeProfile(current, incoming, createId = () => crypto.randomUUID()) {
  const imported = parseProfile(incoming, false);
  const plugins = [...current.plugins];
  const sets = [...current.sets];
  const known = new Map(plugins.map((plugin) => [identity(plugin), plugin]));
  const names = new Map(sets.map((set) => [nameKey(set.name), set]));
  const idMap = new Map();
  const summary = { pluginsAdded: 0, skillsAdded: 0, linksAdded: 0, promptsAdded: 0,
    setsAdded: 0, setsRenamed: 0, setsTagged: 0, pluginsKept: 0, setsKept: 0,
    learnedOmitted: [...incoming.plugins, ...(incoming.schemaVersion >= 2 ? incoming.skills : [])]
      .filter((entry) => entry?.learned).length };
  for (const plugin of imported.plugins) {
    const key = identity(plugin);
    let existing = known.get(key);
    if (existing) {
      summary.pluginsKept++;
    } else {
      existing = { ...plugin, id: createId() };
      known.set(key, existing);
      plugins.push(existing);
      summary.pluginsAdded++;
    }
    idMap.set(plugin.id, existing.id);
  }
  const extras = {};
  for (const list of EXTRA_COLLECTIONS) {
    const hasText = TEXT_COLLECTIONS.includes(list);
    const entries = [...current[list]];
    const byName = new Map(entries.map((entry) => [nameKey(entry.name), entry]));
    for (const entry of imported[list]) {
      let name = entry.name;
      let index = 2;
      let existing = byName.get(nameKey(name));
      while (existing && hasText && existing.text !== entry.text) {
        const suffix = ` (${index++})`;
        name = entry.name.slice(0, 100 - suffix.length).trimEnd() + suffix;
        existing = byName.get(nameKey(name));
      }
      if (!existing) {
        existing = { ...entry, name, id: createId() };
        byName.set(nameKey(name), existing);
        entries.push(existing);
        summary[`${list}Added`]++;
      }
      idMap.set(entry.id, existing.id);
    }
    extras[list] = entries;
  }
  for (const set of imported.sets) {
    const members = set.members.map((id) => idMap.get(id));
    let name = set.name;
    let index = 2;
    let same = false;
    while (names.has(nameKey(name))) {
      const existing = names.get(nameKey(name));
      if (existing.members.length === members.length && existing.members.every((id, i) => id === members[i])) {
        const tags = uniqueTags([...(existing.tags ?? []), ...(set.tags ?? [])]);
        if (tags.length > (existing.tags?.length ?? 0)) {
          const updated = { ...existing, tags };
          sets[sets.indexOf(existing)] = updated;
          names.set(nameKey(name), updated);
          summary.setsTagged++;
        }
        same = true;
        break;
      }
      const suffix = ` (${index++})`;
      name = set.name.slice(0, 100 - suffix.length).trimEnd() + suffix;
    }
    if (same) {
      summary.setsKept++;
      continue;
    }
    if (name !== set.name) summary.setsRenamed++;
    const next = { ...set, id: createId(), name, members };
    names.set(nameKey(name), next);
    sets.push(next);
    summary.setsAdded++;
  }
  return { profile: { ...current, plugins, ...extras, sets }, summary };
}

export function applyChange(current, change, createId = () => crypto.randomUUID()) {
  let { plugins, sets } = current;
  switch (change.type) {
    case "move": {
      requireThat([...COLLECTIONS, "sets"].includes(change.list) && [-1, 1].includes(change.direction),
        "Could not determine the move direction.");
      const items = [...current[change.list]];
      const index = items.findIndex((item) => item.id === change.id);
      const target = index + change.direction;
      requireThat(index >= 0 && target >= 0 && target < items.length, "The item cannot be moved further.");
      [items[index], items[target]] = [items[target], items[index]];
      return { ...current, [change.list]: items };
    }
    case "learn": {
      const list = change.list ?? "plugins";
      requireThat(list === "plugins" || list === "skills", "This item type cannot be matched.");
      const learned = learnedRow(change.learned);
      const previous = current[list].find((entry) => entry.id === change.id && entry.query === change.query &&
        entry.uri === change.uri);
      const type = list === "skills" ? "skill" : "app";
      requireThat(previous && learned, `The ${type} changed. Reopen the bundle.`);
      return { ...current, [list]: current[list].map((entry) => entry === previous ? { ...entry, learned } : entry) };
    }
    case "savePlugin": {
      const fields = pluginFields(change.entry);
      const id = change.entry.id || createId();
      const previous = plugins.find((entry) => entry.id === id);
      requireThat(!change.entry.id || previous, "The app has already been deleted.");
      requireThat(!plugins.some((entry) => entry.id !== id && identity(entry) === identity(fields)),
        "This app already exists in your collection.");
      const learned = previous?.query === fields.query && previous.uri === fields.uri ? previous.learned : undefined;
      const entry = { id, ...fields, ...(learned ? { learned } : {}) };
      plugins = previous ? plugins.map((item) => item.id === id ? entry : item) : [...plugins, entry];
      break;
    }
    case "saveExtra": {
      const { list, entry } = change;
      requireThat(EXTRA_COLLECTIONS.includes(list), "Unknown collection section.");
      const fields = extraFields(entry, list);
      const items = current[list];
      const id = entry.id || createId();
      requireThat(!entry.id || items.some((item) => item.id === id), "The item has already been deleted.");
      requireThat(!items.some((item) => item.id !== id && nameKey(item.name) === nameKey(fields.name)),
        "This name already exists in this section.");
      const previous = items.find((item) => item.id === id);
      const learned = list === "skills" && previous?.query === fields.query && previous?.uri === fields.uri && previous?.learned;
      const next = { id, ...fields, ...(learned ? { learned } : {}) };
      return { ...current, [list]: entry.id ? items.map((item) => item.id === id ? next : item) : [...items, next] };
    }
    case "deletePlugin":
    case "deleteExtra": {
      const list = change.type === "deletePlugin" ? "plugins" : change.list;
      requireThat(COLLECTIONS.includes(list) && current[list].some((item) => item.id === change.id), "The item has already been deleted.");
      const used = sets.some((set) => set.members.includes(change.id));
      requireThat(!used || change.removeFromSets === true, "Confirm removal of the item from bundles.");
      return { ...current, [list]: current[list].filter((item) => item.id !== change.id),
        sets: sets.map((set) => ({ ...set, members: set.members.filter((id) => id !== change.id) })) };
    }
    case "saveSet": {
      const id = change.entry.id || createId();
      const entry = setRecord({ ...change.entry, id }, new Set(COLLECTIONS.flatMap((list) => current[list].map((item) => item.id))));
      requireThat(!change.entry.id || sets.some((set) => set.id === id), "The bundle has already been deleted.");
      requireThat(entry.members.length || sets.some((set) => set.id === id && !set.members.length),
        "Add at least one item to the bundle.");
      requireThat(!sets.some((set) => set.id !== id && nameKey(set.name) === nameKey(entry.name)),
        "A bundle with this name already exists.");
      sets = change.entry.id ? sets.map((set) => set.id === id ? entry : set) : [...sets, entry];
      break;
    }
    case "deleteSet":
      requireThat(sets.some((set) => set.id === change.id), "The bundle has already been deleted.");
      sets = sets.filter((set) => set.id !== change.id);
      break;
    case "import":
      return mergeProfile(current, change.data, createId).profile;
    default:
      throw new Error("Unknown action.");
  }
  return { ...current, plugins, sets };
}
