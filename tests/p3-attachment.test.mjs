import assert from "node:assert/strict";
import test from "node:test";
import { composerStatus } from "../extension/attachment.mjs";

function fixture(url = "https://chatgpt.com/c/example", { ready = false, install = true, denied = false } = {}) {
  const calls = [];
  const api = {
    tabs: {
      async query(options) {
        assert.deepEqual(options, { active: true, lastFocusedWindow: true });
        return [{ id: 11, url }];
      },
      async sendMessage(tabId, message, options) {
        assert.equal(tabId, 11);
        assert.equal(message.type, "ping");
        assert.deepEqual(options, { frameId: 0 });
        calls.push("ping");
        if (!ready) throw new Error("No receiver");
        return typeof ready === "object" ? ready : { ready: true };
      },
    },
    scripting: {
      async executeScript(options) {
        calls.push(options);
        if (denied) throw new Error("Site access disabled");
        ready = install;
      },
    },
  };
  return { api, calls };
}

test("opening settings checks the active ChatGPT tab without injecting", async () => {
  const { api, calls } = fixture();
  assert.deepEqual(await composerStatus(api), { composer: "missing" });
  assert.deepEqual(calls, ["ping"]);
});

test("restoration injects only into the active ChatGPT tab and skips an already running instance", async () => {
  const { api, calls } = fixture();
  assert.deepEqual(await composerStatus(api, true), { composer: "ready" });
  assert.deepEqual(await composerStatus(api, true), { composer: "ready" });
  assert.deepEqual(calls, ["ping", { target: { tabId: 11 }, files: ["native-menu.js", "set-filter.js", "composer.js"] }, "ping", "ping"]);
});

test("other domains and unsupported pages cannot trigger injection", async () => {
  const external = fixture("https://chatgpt.com.example.org/");
  assert.deepEqual(await composerStatus(external.api, true), { composer: "outside" });
  assert.deepEqual(external.calls, []);
  const unsupported = fixture("https://chatgpt.com/settings", { ready: { alive: true, ready: false } });
  assert.deepEqual(await composerStatus(unsupported.api, true), { composer: "unavailable" });
  assert.deepEqual(unsupported.calls, ["ping"]);
});

test("a blocked injection or old document gets an explicit result without reloading the tab", async () => {
  const blocked = fixture(undefined, { denied: true });
  assert.deepEqual(await composerStatus(blocked.api, true), { composer: "blocked" });
  const old = fixture(undefined, { install: false });
  assert.deepEqual(await composerStatus(old.api, true), { composer: "reload" });
});
