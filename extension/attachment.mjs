export async function composerStatus(api, restore = false) {
  const [tab] = await api.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab?.id || !tab.url?.startsWith("https://chatgpt.com/")) return { composer: "outside" };

  const ping = async () => {
    try {
      const reply = await api.tabs.sendMessage(tab.id, { channel: "plugin-sets.attach", type: "ping" }, { frameId: 0 });
      if (reply?.ready === true) return "ready";
      if (reply?.alive === true) return "unavailable";
      return null;
    } catch {
      return null;
    }
  };
  const before = await ping();
  if (before) return { composer: before };
  if (!restore) return { composer: "missing" };
  try {
    // The browser also enforces the exact ChatGPT host permission at injection time.
    await api.scripting.executeScript({ target: { tabId: tab.id }, files: ["native-menu.js", "set-filter.js", "composer.js"] });
  } catch {
    return { composer: "blocked" };
  }
  return { composer: await ping() || "reload" };
}
