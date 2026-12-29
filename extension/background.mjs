import { createProfileStore } from "./storage.mjs";
import { composerStatus } from "./attachment.mjs";
import { composerSurface, createDiagnosticStore, permitsDiagnostic } from "./diagnostics.mjs";

const diagnostics = createDiagnosticStore(chrome.storage.local, chrome.runtime.getManifest().version);
const surface = (message) => message.channel === "plugin-sets.settings" ? "settings" : composerSurface(message.surface);
const store = createProfileStore(chrome.storage.local, (message, code) => diagnostics.record(surface(message), code));

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  const popup = message?.channel === "plugin-sets.settings" && sender.url === chrome.runtime.getURL("popup.html");
  const composer = message?.channel === "plugin-sets.composer" && sender.frameId === 0 &&
    sender.url?.startsWith("https://chatgpt.com/");
  if (popup && message.type === "exportDiagnostics") {
    diagnostics.report(message).then((report) => reply({ report }),
      (error) => reply({ error: error.message || "Could not open the local log." }));
    return true;
  }
  if ((popup || composer) && message.type === "recordDiagnostic" && permitsDiagnostic(popup, message.code)) {
    diagnostics.record(surface(message), message.code, message.metrics).then((saved) => reply({ saved }));
    return true;
  }
  if (popup && ["composerStatus", "restoreComposer"].includes(message.type)) {
    const restore = message.type === "restoreComposer";
    composerStatus(chrome, restore).catch(() => ({ composer: "blocked" })).then(async (result) => {
      if (result.composer === "blocked" || restore && result.composer === "reload") {
        await diagnostics.record("settings", "ATTACH_FAILED");
      } else if (restore && ["outside", "unavailable"].includes(result.composer)) {
        await diagnostics.record("settings", "ATTACH_UNAVAILABLE");
      }
      reply(result);
    });
    return true;
  }
  const settings = popup &&
    ["get", "preview", "change"].includes(message.type) && message.change?.type !== "learn";
  if (!settings && !(composer && ["get", "getSet", "learn"].includes(message.type))) return;
  store.request(message).then(reply, (error) => reply({ error: error.message || "Could not save your settings." }));
  return true;
});
