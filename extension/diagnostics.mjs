export const DIAGNOSTICS_KEY = "plugin-sets.diagnostics";
export const MAX_EVENTS = 250;
export const RETENTION_DAYS = 30;
const day = 86_400_000;
const chatSurfaces = ["chat", "work", "codex", "file", "task", "cloud_browser", "unspecified"];
const codes = {
  PROFILE_READ_FAILED: ["profile.read", "Chrome storage did not return the profile."],
  PROFILE_INVALID: ["profile.read", "The saved profile failed validation."],
  PROFILE_WRITE_FAILED: ["profile.write", "Chrome storage did not save the profile."],
  PROFILE_CONFLICT: ["profile.write", "The profile revision changed."],
  IMPORT_TOO_LARGE: ["profile.import", "The file exceeds the size limit."],
  IMPORT_JSON_INVALID: ["profile.import", "Could not read the file as JSON."],
  IMPORT_REJECTED: ["profile.import", "The input data failed validation."],
  EXPORT_FAILED: ["profile.export", "The extension could not prepare the settings file."],
  ATTACH_FAILED: ["composer.attach", "Chrome did not confirm attachment to the tab."],
  ATTACH_UNAVAILABLE: ["composer.attach", "No supported input field or tab is available."],
  PROFILE_UNAVAILABLE: ["composer.menu", "The ChatGPT input did not receive the bundle profile."],
  EDITOR_NOT_FOUND: ["composer.insert", "Could not uniquely identify the message input."],
  SET_UNAVAILABLE: ["composer.insert", "The latest bundle contents are unavailable."],
  INSERT_INTERRUPTED: ["composer.insert", "Insertion stopped after the context changed or was canceled."],
  INSERT_PARTIAL: ["composer.insert", "Not all available bundle items were added."],
  INSERT_SKIPPED: ["composer.insert", "Some items were skipped."],
  INSERT_UNCONFIRMED: ["composer.insert", "Check the insertion result in your draft."],
};

export function composerSurface(value) {
  return chatSurfaces.includes(value) ? value : "unspecified";
}

const popupCodes = ["IMPORT_TOO_LARGE", "IMPORT_JSON_INVALID", "EXPORT_FAILED"];
const composerCodes = ["PROFILE_UNAVAILABLE", "EDITOR_NOT_FOUND", "SET_UNAVAILABLE", "INSERT_INTERRUPTED",
  "INSERT_PARTIAL", "INSERT_SKIPPED", "INSERT_UNCONFIRMED"];

export function permitsDiagnostic(isPopup, code) {
  return (isPopup ? popupCodes : composerCodes).includes(code);
}

function eventFields(code) {
  if (!Object.hasOwn(codes, code)) return null;
  const [operation, reason] = codes[code];
  return { operation, code, reason };
}

function utcDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Enter a date in YYYY-MM-DD format.");
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== value) throw new Error("Enter a valid date.");
  return ms;
}

export function createDiagnosticStore(local, version, now = Date.now, uuid = () => crypto.randomUUID()) {
  const startedAt = new Date(now()).toISOString();
  let queue = Promise.resolve();
  let failedWrites = 0;

  function serialized(task) {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  }

  async function retained(at) {
    const state = (await local.get(DIAGNOSTICS_KEY))[DIAGNOSTICS_KEY];
    const { events = [], losses = {}, collectingSince = startedAt } = state ?? {};
    const recent = events.filter(({ at: timestamp }) => Date.parse(timestamp) >= at - RETENTION_DAYS * day);
    return { collectingSince, events: recent, losses: {
      expired: (losses.expired ?? 0) + (events.length - recent.length),
      evicted: losses.evicted ?? 0,
      storage: losses.storage ?? 0,
    } };
  }

  function record(surface, code, metrics) {
    const fields = eventFields(code);
    if (!fields) return Promise.resolve(false);
    return serialized(async () => {
      try {
        const at = now();
        const state = await retained(at);
        const counts = {};
        for (const key of ["elapsedMs", "added", "present", "skipped"]) {
          const value = metrics?.[key];
          if (Number.isSafeInteger(value) && value >= 0) counts[key] = value;
        }
        state.events.push({ id: uuid(), at: new Date(at).toISOString(), version,
          surface: surface === "settings" ? surface : composerSurface(surface), ...fields, ...counts });
        const excess = Math.max(0, state.events.length - MAX_EVENTS);
        state.events.splice(0, excess);
        state.losses.evicted += excess;
        state.losses.storage += failedWrites;
        await local.set({ [DIAGNOSTICS_KEY]: state });
        failedWrites = 0;
        return true;
      } catch {
        failedWrites++;
        return false;
      }
    });
  }

  function report({ from, through }) {
    return serialized(async () => {
      const at = now();
      const start = from ? utcDay(from) : at - RETENTION_DAYS * day;
      const end = through ? Math.min(at, utcDay(through) + day - 1) : at;
      if (start > end) throw new Error("The start date must be on or before the end date.");
      const { collectingSince, events, losses } = await retained(at);
      return {
        period: { start: new Date(start).toISOString(), end: new Date(end).toISOString() },
        coverage: { collectingSince, oldestRetainedAt: events[0]?.at ?? null, retentionDays: RETENTION_DAYS, maxEvents: MAX_EVENTS },
        losses: { ...losses, pendingStorage: failedWrites },
        events: events.filter(({ at: timestamp }) => {
          const ms = Date.parse(timestamp);
          return ms >= start && ms <= end;
        }),
      };
    });
  }

  return { record, report };
}
