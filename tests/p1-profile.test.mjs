import assert from "node:assert/strict";
import test from "node:test";
import { applyChange, mergeProfile, migrateLegacy, parseProfile, PROFILE_KEY } from "../extension/profile.mjs";
import { createProfileStore } from "../extension/storage.mjs";

const learned = { tag: "div", label: "PPLX-Web-10 · Search API", role: "", parent: "div", classes: ["result"] };
const legacy = {
  "p0.catalog.name%3Applx-web-10": { name: "PPLX-Web-10", learned },
  "p0.catalog.name%3Applx-web-15": { name: "PPLX-Web-15" },
  "p0.catalog.invalid": { name: "Bad", uri: "https://example.invalid" },
};
const withIds = () => {
  let index = 0;
  return () => `test-${++index}`;
};

test("migration retains validated P0 learning and name edits preserve its query", () => {
  const nextId = withIds();
  const migrated = migrateLegacy(legacy, nextId);
  assert.equal(migrated.plugins.length, 2);
  assert.deepEqual(migrated.plugins[0].learned, learned);
  const id = migrated.plugins[0].id;
  const renamed = applyChange(migrated, { type: "savePlugin", entry: { id, name: "\u041f\u043e\u0438\u0441\u043a 10", query: "@PPLX-Web-10" } });
  assert.equal(renamed.plugins[0].name, "\u041f\u043e\u0438\u0441\u043a 10");
  assert.deepEqual(renamed.plugins[0].learned, learned);
  const changed = applyChange(renamed, { type: "savePlugin", entry: { id, name: "\u041f\u043e\u0438\u0441\u043a", query: "Another" } });
  assert.equal(changed.plugins[0].learned, undefined);
  assert.throws(() => applyChange(changed, { type: "savePlugin", entry: { name: "pplx-web-15" } }), /already exists/);
});

test("sets preserve member order and reject deleting a referenced entry without confirmation", () => {
  const nextId = withIds();
  let profile = migrateLegacy(legacy, nextId);
  const [first, second] = profile.plugins.map((entry) => entry.id);
  profile = applyChange(profile, { type: "saveSet", entry: { name: "\u041f\u043e\u0438\u0441\u043a", members: [second, first] } }, nextId);
  assert.deepEqual(profile.sets[0].members, [second, first]);
  profile = applyChange(profile, { type: "saveSet", entry: { ...profile.sets[0], name: "\u0418\u0441\u0442\u043e\u0447\u043d\u0438\u043a\u0438", members: [first, second] } });
  assert.deepEqual(parseProfile(JSON.parse(JSON.stringify(profile))).sets[0].members, [first, second]);
  assert.throws(() => applyChange(profile, { type: "deletePlugin", id: first }), /Confirm/);
  const deleted = applyChange(profile, { type: "deletePlugin", id: first, removeFromSets: true });
  assert.deepEqual(deleted.sets[0].members, [second]);
  assert.equal(applyChange(deleted, { type: "deleteSet", id: deleted.sets[0].id }).plugins.length, 1);
});

test("moving collection entries and sets preserves each set's insertion order", () => {
  const nextId = withIds();
  let profile = migrateLegacy(legacy, nextId);
  const [first, second] = profile.plugins.map((entry) => entry.id);
  profile = applyChange(profile, { type: "saveSet", entry: { name: "\u041f\u043e\u0438\u0441\u043a", members: [first, second] } }, nextId);
  profile = applyChange(profile, { type: "saveSet", entry: { name: "\u0414\u0440\u0443\u0433\u043e\u0439", members: [second] } }, nextId);
  profile = applyChange(profile, { type: "move", list: "plugins", id: second, direction: -1 });
  assert.deepEqual(profile.plugins.map((entry) => entry.id), [second, first]);
  const [one, two] = profile.sets;
  profile = applyChange(profile, { type: "move", list: "sets", id: one.id, direction: 1 });
  assert.deepEqual(profile.sets.map((entry) => entry.id), [two.id, one.id]);
  assert.deepEqual(profile.sets[1].members, [first, second]);
  assert.throws(() => applyChange(profile, { type: "move", list: "plugins", id: second, direction: -1 }), /cannot/);
});

test("composer learning uses the current plugin identity and rejects stale matching", async () => {
  const values = structuredClone(legacy);
  const local = {
    async get() { return structuredClone(values); },
    async set(changes) { Object.assign(values, structuredClone(changes)); },
  };
  const store = createProfileStore(local);
  const { profile } = await store.request({ type: "get" });
  const plugin = profile.plugins[1];
  const shape = { ...learned, label: "PPLX-Web-15 · Search API" };
  const match = { type: "learn", id: plugin.id, query: plugin.query, learned: shape };
  const { profile: updated } = await store.request(match);
  assert.deepEqual(updated.plugins[1].learned, shape);
  await store.request({ type: "change", revision: updated.revision,
    change: { type: "savePlugin", entry: { ...plugin, query: "Different" } } });
  await assert.rejects(store.request(match), /The app changed/);
  assert.equal((await store.request({ type: "get" })).profile.plugins[1].learned, undefined);
});

test("import remaps member IDs, keeps existing metadata and renames a conflicting set", () => {
  const nextId = withIds();
  let current = migrateLegacy(legacy, nextId);
  const [first, second] = current.plugins.map((entry) => entry.id);
  current = applyChange(current, { type: "saveSet", entry: { name: "\u041f\u043e\u0438\u0441\u043a", members: [first] } }, nextId);
  const incoming = {
    schemaVersion: 1,
    plugins: [{ id: "external-one", name: "\u043f\u0435\u0440\u0432\u044b\u0439", query: "pplx-web-10", learned },
      { id: "external-three", name: "\u041f\u0440\u0438\u043b\u043e\u0436\u0435\u043d\u0438\u0435", query: "Third", uri: "app://example_third", learned }],
    sets: [{ id: "imported", name: "\u041f\u043e\u0438\u0441\u043a", members: ["external-three", "external-one"] }],
  };
  const { profile, summary } = mergeProfile(current, incoming, nextId);
  assert.deepEqual(summary, { pluginsAdded: 1, skillsAdded: 0, linksAdded: 0, promptsAdded: 0, setsAdded: 1, setsRenamed: 1, setsTagged: 0, pluginsKept: 1, setsKept: 0,
    learnedOmitted: 2 });
  assert.deepEqual(profile.plugins.slice(0, 2), current.plugins);
  assert.equal(profile.plugins[2].learned, undefined);
  assert.deepEqual(profile.sets[0], current.sets[0]);
  assert.equal(profile.sets[1].name, "\u041f\u043e\u0438\u0441\u043a (2)");
  assert.deepEqual(profile.sets[1].members, [profile.plugins[2].id, first]);
  assert.ok(profile.plugins.some((plugin) => plugin.id === second));
  assert.equal(mergeProfile(profile, incoming, nextId).summary.setsAdded, 0);
  assert.throws(() => mergeProfile(current, { ...incoming, schemaVersion: 4 }), /unsupported/);
  assert.throws(() => mergeProfile(current, { ...incoming, sets: [{ ...incoming.sets[0], members: ["missing"] }] }), /unknown/);
});

test("set tags survive export and merge without overwriting local tags", () => {
  const nextId = withIds();
  const base = parseProfile({ schemaVersion: 1, plugins: [{ id: "app", name: "Search" }],
    sets: [{ id: "old", name: "\u041f\u043e\u0438\u0441\u043a", members: ["app"] }] });
  assert.equal(base.sets[0].tags, undefined);
  const change = (tags) => ({ type: "saveSet", entry: { ...base.sets[0], tags } });
  const local = applyChange(base, change([" \u0420\u0430\u0431\u043e\u0442\u0430 ", "\u0440\u0430\u0431\u043e\u0442\u0430", "Web"]), nextId);
  const imported = applyChange(base, change(["\u0420\u0410\u0411\u041e\u0422\u0410", "\u0418\u0441\u0442\u043e\u0447\u043d\u0438\u043a\u0438"]), nextId);
  const { profile, summary } = mergeProfile(local, JSON.parse(JSON.stringify(imported)), nextId);
  assert.equal(summary.setsAdded, 0);
  assert.equal(summary.setsTagged, 1);
  assert.deepEqual(profile.sets[0].tags, ["\u0420\u0430\u0431\u043e\u0442\u0430", "Web", "\u0418\u0441\u0442\u043e\u0447\u043d\u0438\u043a\u0438"]);
  assert.equal(mergeProfile(profile, imported, nextId).summary.setsTagged, 0);
  assert.equal(applyChange(profile, change([]), nextId).sets[0].tags, undefined);
  assert.throws(() => applyChange(local, change(["\u0411\u0435\u0437 \u0442\u0435\u0433\u0430"]), nextId), /automatically/);
});

test("v1 profiles migrate and a large mixed set survives export, import and targeted retrieval", async () => {
  const nextId = withIds();
  const previous = { schemaVersion: 1, revision: 5, plugins: [{ id: "app", name: "Search" }],
    sets: [{ id: "old", name: "\u041f\u043e\u0438\u0441\u043a", members: ["app"] }] };
  let profile = parseProfile(previous);
  assert.deepEqual(profile.sets, previous.sets);
  const text = "\u042f\u0432\u043d\u044b\u0439 \u0442\u0435\u043a\u0441\u0442 <b>\n\n".repeat(28_000);
  profile = applyChange(profile, { type: "saveExtra", list: "skills", entry: { name: "/skill-creator" } }, nextId);
  profile = applyChange(profile, { type: "saveExtra", list: "prompts", entry: { name: "\u041f\u043b\u0430\u043d", text } }, nextId);
  profile = applyChange(profile, { type: "saveSet", entry: { name: "\u0421\u043c\u0435\u0448\u0430\u043d\u043d\u044b\u0439",
    members: [profile.prompts[0].id, "app", profile.skills[0].id] } }, nextId);
  const restored = mergeProfile(parseProfile(previous), JSON.parse(JSON.stringify(profile)), nextId).profile;
  const store = createProfileStore({ async get() { return { [PROFILE_KEY]: restored }; } });
  const channel = "plugin-sets.composer";
  const listed = (await store.request({ channel, type: "get" })).profile;
  assert.equal(listed.prompts[0].text, undefined);
  const id = listed.sets[1].id;
  const { items } = await store.request({ channel, type: "getSet", id, revision: listed.revision });
  assert.deepEqual(items.map(({ kind }) => kind), ["prompts", "plugins", "skills"]);
  assert.equal(items[0].text, text);
  assert.equal(items[2].name, "skill-creator");
  await assert.rejects(store.request({ channel, type: "getSet", id, revision: 0 }), /changed/);
  assert.throws(() => applyChange(restored, { type: "deleteExtra", list: "skills", id: items[2].id }), /Confirm/);
});

test("one storage writer rejects a stale save and retains data after reopening", async () => {
  const values = structuredClone(legacy);
  const local = {
    async get() { return structuredClone(values); },
    async set(changes) { Object.assign(values, structuredClone(changes)); },
  };
  const store = createProfileStore(local);
  const { profile } = await store.request({ type: "get" });
  const write = (name) => ({ type: "change", revision: profile.revision, change: { type: "savePlugin", entry: { name } } });
  const [a, b] = await Promise.all([store.request(write("One")), store.request(write("Two"))]);
  assert.equal(a.profile.revision, 1);
  assert.equal(b.conflict, true);
  assert.equal(b.profile.plugins.at(-1).name, "One");
  const reopened = await createProfileStore(local).request({ type: "get" });
  assert.deepEqual(reopened.profile, values[PROFILE_KEY]);
  assert.deepEqual(values["p0.catalog.name%3Applx-web-10"], legacy["p0.catalog.name%3Applx-web-10"]);
});

test("the model supports 100 plugins, 20 named sets and a 20-item order", () => {
  const nextId = withIds();
  let current = migrateLegacy({}, nextId);
  for (let i = 0; i < 100; i++) {
    current = applyChange(current, { type: "savePlugin", entry: { name: `\u041f\u043b\u0430\u0433\u0438\u043d ${i}` } }, nextId);
  }
  const members = current.plugins.slice(0, 20).reverse().map((plugin) => plugin.id);
  for (let i = 0; i < 20; i++) {
    current = applyChange(current, { type: "saveSet", entry: { name: `\u041d\u0430\u0431\u043e\u0440 ${i}`, members } }, nextId);
  }
  const restored = parseProfile(JSON.parse(JSON.stringify(current)));
  assert.equal(restored.plugins.length, 100);
  assert.equal(restored.sets.length, 20);
  assert.deepEqual(restored.sets[19].members, members);
});
