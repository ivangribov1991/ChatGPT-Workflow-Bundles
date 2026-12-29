import { applyChange, COLLECTIONS, mergeProfile, migrateLegacy, parseProfile, PROFILE_KEY, TEXT_COLLECTIONS } from "./profile.mjs";

export function createProfileStore(local, onFailure = () => {}) {
  let queue = Promise.resolve();

  async function checked(action, code, message) {
    try {
      return await action();
    } catch (error) {
      await onFailure(message, code);
      throw error;
    }
  }

  function save(profile, message) {
    return checked(() => local.set({ [PROFILE_KEY]: profile }), "PROFILE_WRITE_FAILED", message);
  }

  async function load(message) {
    const stored = await checked(() => local.get(PROFILE_KEY), "PROFILE_READ_FAILED", message);
    if (Object.hasOwn(stored, PROFILE_KEY)) {
      return checked(() => parseProfile(stored[PROFILE_KEY]), "PROFILE_INVALID", message);
    }
    const all = await checked(() => local.get(null), "PROFILE_READ_FAILED", message);
    const profile = migrateLegacy(all);
    await save(profile, message);
    return profile;
  }

  function request(message) {
    const next = queue.then(async () => {
      const current = await load(message);
      if (message.channel === "plugin-sets.composer" && message.type === "get") {
        const profile = { ...current };
        for (const list of TEXT_COLLECTIONS) profile[list] = current[list].map(({ id, name }) => ({ id, name }));
        return { profile };
      }
      if (message.type === "get") return { profile: current };
      if (message.type === "getSet") {
        const set = current.sets.find(({ id }) => id === message.id);
        if (!set || message.revision !== current.revision) throw new Error("The bundle changed. Reopen the list.");
        const entries = new Map(COLLECTIONS.flatMap((list) => current[list].map((entry) =>
          [entry.id, { ...entry, kind: list }])));
        return { items: set.members.map((id) => entries.get(id)) };
      }
      if (message.type === "learn") {
        const profile = { ...applyChange(current, message), revision: current.revision + 1 };
        await save(profile, message);
        return message.channel === "plugin-sets.composer" ? { saved: true } : { profile };
      }
      if (message.revision !== current.revision) {
        await onFailure(message, "PROFILE_CONFLICT");
        return { conflict: true, profile: current };
      }
      if (message.type === "preview") {
        return { summary: await checked(() => mergeProfile(current, message.data).summary, "IMPORT_REJECTED", message) };
      }
      if (message.type !== "change") throw new Error("Unknown action.");
      const changed = message.change?.type === "import"
        ? await checked(() => applyChange(current, message.change), "IMPORT_REJECTED", message)
        : applyChange(current, message.change);
      const profile = { ...changed, revision: current.revision + 1 };
      await save(profile, message);
      return { profile };
    });
    queue = next.catch(() => {});
    return next;
  }

  return { request };
}
