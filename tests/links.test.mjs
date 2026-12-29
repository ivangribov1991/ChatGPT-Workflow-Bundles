import assert from "node:assert/strict";
import test from "node:test";
import { applyChange, MAX_PROMPT_LENGTH, mergeProfile, migrateLegacy, parseProfile, PROFILE_KEY } from "../extension/profile.mjs";
import { createProfileStore } from "../extension/storage.mjs";

const old = {
  schemaVersion: 2,
  revision: 5,
  plugins: [{ id: "app", name: "\u041f\u043e\u0438\u0441\u043a", query: "Search", uri: "app://example" }],
  skills: [{ id: "skill", name: "\u041f\u0440\u043e\u0432\u0435\u0440\u043a\u0430", query: "Check" }],
  prompts: [{ id: "prompt", name: "\u041c\u0430\u0442\u0435\u0440\u0438\u0430\u043b\u044b", text: "\u0421\u0440\u0430\u0432\u043d\u0438 \u0438\u0441\u0442\u043e\u0447\u043d\u0438\u043a\u0438." }],
  sets: [{ id: "set", name: "\u0421\u043c\u0435\u0448\u0430\u043d\u043d\u044b\u0439", members: ["app", "prompt", "skill"], tags: ["\u041f\u0440\u043e\u0432\u0435\u0440\u043a\u0430", "\u0420\u0430\u0431\u043e\u0442\u0430"] }],
};
const text = "\u0421\u0432\u0435\u0440\u044c https://example.org/report?lang=ru&view=1 \u0438 https://example.org/notes\n\n~/\u0414\u043e\u043a\u0443\u043c\u0435\u043d\u0442\u044b/\u041c\u043e\u0438 \u043e\u0442\u0447\u0451\u0442\u044b/\u0441\u0432\u043e\u0434\u043a\u0430.pdf";
const saveLink = (name, text, id) => ({ type: "saveExtra", list: "links", entry: { id, name, text } });

test("v2 migration and storage retries keep the original IDs, content, tags and order", async () => {
  let state = structuredClone(old);
  const local = {
    async get() { return { [PROFILE_KEY]: structuredClone(state) }; },
    async set(data) {
      if (rejectWrite) throw new Error("quota");
      state = structuredClone(data[PROFILE_KEY]);
    },
  };
  let rejectWrite = true;
  const store = createProfileStore(local);
  const { profile } = await store.request({ type: "get" });
  assert.deepEqual(profile, { ...old, schemaVersion: 3, links: [] });
  const add = { type: "change", revision: 5, change: saveLink("\u041c\u0430\u0442\u0435\u0440\u0438\u0430\u043b\u044b", text) };
  await assert.rejects(store.request(add), /quota/);
  await assert.rejects(store.request({ type: "change", revision: 5,
    change: { type: "import", data: { ...profile, links: [{ id: "bad", name: "Bad", text: "\0" }] } },
  }), /link text/);
  assert.deepEqual(state, old);
  rejectWrite = false;
  const { profile: saved } = await store.request(add);
  assert.equal(saved.links.length, 1);
  assert.equal(saved.links[0].text, text);
  assert.deepEqual(saved.sets, old.sets);
  assert.equal((await store.request(add)).conflict, true);
  assert.deepEqual((await createProfileStore(local).request({ type: "get" })).profile, saved);
});

test("links validate the shared text limit, normalize line endings and support reorder and deletion", () => {
  let profile = parseProfile(old);
  const validName = "\u0438".repeat(100);
  const maximum = "\u0430".repeat(MAX_PROMPT_LENGTH);
  profile = applyChange(profile, saveLink(validName, maximum), () => "max");
  profile = applyChange(profile, saveLink("\u041c\u0430\u0442\u0435\u0440\u0438\u0430\u043b\u044b", text.replaceAll("\n", "\r\n")), () => "link");
  profile = applyChange(profile, saveLink("\u041c\u0430\u0442\u0435\u0440\u0438\u0430\u043b\u044b", text + "\n\u041e\u0431\u043d\u043e\u0432\u043b\u0435\u043d\u0438\u0435", "link"));
  assert.equal(profile.links[0].text, maximum);
  assert.equal(profile.links[1].text, text + "\n\u041e\u0431\u043d\u043e\u0432\u043b\u0435\u043d\u0438\u0435");
  assert.throws(() => applyChange(profile, saveLink(validName + "\u044f", text)), /100/);
  for (const invalid of [" \n ", maximum + "\u0430", "\u0432\0\u0433"]) {
    assert.throws(() => applyChange(profile, saveLink("\u041d\u0435\u0432\u0435\u0440\u043d\u043e", invalid)), /500,000/);
  }
  profile = applyChange(profile, { type: "move", list: "links", id: "link", direction: -1 });
  assert.deepEqual(profile.links.map(({ id }) => id), ["link", "max"]);
  profile = applyChange(profile, { type: "saveSet", entry: { name: "\u0422\u043e\u043b\u044c\u043a\u043e \u0441\u0441\u044b\u043b\u043a\u0430", members: ["link"] } }, () => "link-set");
  profile = applyChange(profile, { type: "saveSet", entry: { ...profile.sets[0],
    members: ["app", "link", "skill", "prompt"] } });
  const remove = { type: "deleteExtra", list: "links", id: "link" };
  assert.throws(() => applyChange(profile, remove), /Confirm/);
  assert.deepEqual(profile.sets[1].members, ["link"]);
  const deleted = applyChange(profile, { ...remove, removeFromSets: true });
  assert.equal(deleted.links.length, 1);
  assert.deepEqual(deleted.sets.map(({ members }) => members), [["app", "skill", "prompt"], []]);
});

test("link import resolves name conflicts and remaps mixed members with one scoped text response", async () => {
  const current = applyChange(parseProfile(old), saveLink("\u041c\u0430\u0442\u0435\u0440\u0438\u0430\u043b\u044b", "\u0414\u0440\u0443\u0433\u043e\u0439 \u0442\u0435\u043a\u0441\u0442"), () => "local");
  const link = { id: "incoming", name: "\u041c\u0430\u0442\u0435\u0440\u0438\u0430\u043b\u044b", text };
  const incoming = JSON.parse(JSON.stringify({ ...old, schemaVersion: 3, links: [link],
    sets: [{ ...old.sets[0], members: ["app", "incoming", "prompt", "skill"] },
      { id: "links-only", name: "\u0421\u0441\u044b\u043b\u043a\u0438", members: ["incoming"] }] }));
  const restored = mergeProfile(migrateLegacy({}), incoming).profile;
  assert.equal(restored.links[0].text, text);
  assert.deepEqual(restored.sets[0].members, [restored.plugins[0].id, restored.links[0].id,
    restored.prompts[0].id, restored.skills[0].id]);
  assert.deepEqual(restored.sets[0].tags, old.sets[0].tags);
  const { profile, summary } = mergeProfile(current, incoming);
  assert.equal(summary.linksAdded, 1);
  assert.equal(profile.links[1].name, "\u041c\u0430\u0442\u0435\u0440\u0438\u0430\u043b\u044b (2)");
  assert.equal(mergeProfile(profile, incoming).summary.linksAdded, 0);
  assert.deepEqual(mergeProfile(profile, incoming).profile, profile);
  const store = createProfileStore({ async get() { return { [PROFILE_KEY]: profile }; } });
  const channel = "plugin-sets.composer";
  const listed = (await store.request({ channel, type: "get" })).profile;
  assert.deepEqual(listed.links, profile.links.map(({ id, name }) => ({ id, name })));
  assert.equal(listed.prompts[0].text, undefined);
  const get = (name) => store.request({ channel, type: "getSet", revision: profile.revision,
    id: profile.sets.find((set) => set.name === name).id });
  const { items } = await get("\u0421\u043c\u0435\u0448\u0430\u043d\u043d\u044b\u0439 (2)");
  assert.deepEqual(items.map(({ kind }) => kind), ["plugins", "links", "prompts", "skills"]);
  assert.equal(items[1].text, text);
  assert.deepEqual((await get("\u0421\u0441\u044b\u043b\u043a\u0438")).items, [items[1]]);
});
