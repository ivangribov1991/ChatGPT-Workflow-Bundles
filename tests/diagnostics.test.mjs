import assert from "node:assert/strict";
import test from "node:test";
import { createDiagnosticStore, DIAGNOSTICS_KEY, MAX_EVENTS } from "../extension/diagnostics.mjs";
import { PROFILE_KEY, parseProfile } from "../extension/profile.mjs";

function fixture() {
  const state = {};
  let denyJournalWrite = false;
  const local = {
    async get(key) { return key === null ? structuredClone(state) : { [key]: structuredClone(state[key]) }; },
    async set(changes) {
      if (denyJournalWrite && Object.hasOwn(changes, DIAGNOSTICS_KEY)) throw new Error("private quota details");
      Object.assign(state, structuredClone(changes));
    },
  };
  return { state, local, denyWrite(deny) { denyJournalWrite = deny; } };
}

test("concurrent writes stay bounded and a reopened report explains capacity, expiry and storage losses", async () => {
  const disk = fixture();
  let at = Date.parse("2026-11-28T10:00:00.000Z");
  let id = 0;
  const open = () => createDiagnosticStore(disk.local, "0.2.3", () => at, () => String(++id));
  const log = open();
  await Promise.all(Array.from({ length: MAX_EVENTS + 5 }, () => log.record("settings", "IMPORT_JSON_INVALID")));
  assert.deepEqual(disk.state[DIAGNOSTICS_KEY].losses, { expired: 0, evicted: 5, storage: 0 });
  assert.equal(disk.state[DIAGNOSTICS_KEY].events[0].id, "6");
  disk.denyWrite(true);
  assert.equal(await log.record("chat", "INSERT_UNCONFIRMED"), false);
  assert.equal((await log.report({})).losses.pendingStorage, 1);
  disk.denyWrite(false);
  at = Date.parse("2026-12-29T11:00:00.000Z");
  assert.equal(await log.record("chat", "INSERT_UNCONFIRMED"), true);
  assert.deepEqual((await open().report({ from: "2026-11-28", through: "2026-11-28" })).events, []);
  const reopened = await open().report({ from: "2026-12-29" });
  assert.equal(reopened.events.length, 1);
  assert.equal(reopened.events[0].code, "INSERT_UNCONFIRMED");
  assert.deepEqual(reopened.losses, { expired: MAX_EVENTS, evicted: 5, storage: 1, pendingStorage: 0 });
  await assert.rejects(open().report({ from: "2026-02-31" }), /valid date/);
});

test("the background reports a safe import failure after restart and profile export retains its format", async () => {
  const { state, local } = fixture();
  const original = parseProfile({ schemaVersion: 3, revision: 8, sets: [], links: [], skills: [],
    plugins: [{ id: "app", name: "Private name", query: "Private query", uri: "app://synthetic" }], prompts: [] });
  await local.set({ [PROFILE_KEY]: original });
  const popup = { id: "demo", url: "chrome-extension://demo/popup.html" };
  const composer = { id: "demo", url: "https://chatgpt.com/c/private-document", frameId: 0 };
  async function open(revision) {
    let listener;
    globalThis.chrome = {
      storage: { local },
      runtime: {
        id: "demo",
        getURL: (path) => `chrome-extension://demo/${path}`,
        getManifest: () => ({ version: "0.2.3" }),
        onMessage: { addListener(callback) { listener = callback; } },
      },
    };
    await import(new URL(`../extension/background.mjs?revision=${revision}`, import.meta.url));
    return (sender, channel, message) => new Promise((resolve) => {
      if (!listener({ channel: `plugin-sets.${channel}`, ...message }, sender, resolve)) resolve(undefined);
    });
  }
  try {
    const send = await open(1);
    const invalid = await send(popup, "settings", { type: "preview", revision: 8, data: {
      schemaVersion: 3, private: "Private import https://example.org/", plugins: [{ name: "Invalid", uri: "https://example.org/" }],
    } });
    assert.ok(invalid.error);
    assert.equal(await send(composer, "composer", { type: "exportDiagnostics" }), undefined);
    assert.equal(await send(composer, "composer", { type: "recordDiagnostic", code: "IMPORT_JSON_INVALID" }), undefined);
    assert.equal(await send({ ...composer, frameId: 1 }, "composer", { type: "recordDiagnostic", code: "INSERT_PARTIAL" }), undefined);
    await send(composer, "composer", { type: "recordDiagnostic", code: "INSERT_PARTIAL",
      surface: composer.url, metrics: { added: 1, skipped: 2, elapsedMs: 55, name: "Private set", present: "Private prompt" } });
    const reopened = await open(2);
    const { report } = await reopened(popup, "settings", { type: "exportDiagnostics" });
    assert.deepEqual(report.events.map(({ surface, operation, code }) => [surface, operation, code]), [
      ["settings", "profile.import", "IMPORT_REJECTED"], ["unspecified", "composer.insert", "INSERT_PARTIAL"],
    ]);
    assert.equal(report.events[1].skipped, 2);
    assert.doesNotMatch(JSON.stringify(report), /Private|https:|app:/);
    assert.deepEqual((await reopened(popup, "settings", { type: "get" })).profile, original);
    assert.deepEqual(state[PROFILE_KEY], original);
  } finally {
    delete globalThis.chrome;
  }
});
