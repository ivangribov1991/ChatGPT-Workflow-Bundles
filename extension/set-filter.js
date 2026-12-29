(() => {
  "use strict";

  const tagKey = (value) => value.normalize("NFKC").toLowerCase();
  const tagsOf = (set) => set.tags?.length ? set.tags : [""];
  const tagCaption = (set) => set.tags?.length ? set.tags.join(" · ") : "Untagged";

  function matches(set, query, selected, names) {
    if (selected.size && !tagsOf(set).some((tag) => selected.has(tagKey(tag)))) return false;
    const term = tagKey(query.trim());
    return [set.name, tagCaption(set), ...set.members.map((id) => names.get(id) ?? "")]
      .some((value) => tagKey(value).includes(term));
  }

  function createSetFilter(sets, names, refresh) {
    const controls = document.createElement("div");
    controls.className = "set-filter";
    const search = document.createElement("input");
    search.type = "search";
    search.placeholder = "Search bundles";
    search.setAttribute("aria-label", search.placeholder);
    search.addEventListener("input", refresh);
    search.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      event.stopPropagation();
    });
    const tags = document.createElement("div");
    tags.className = "tag-filters";
    tags.setAttribute("role", "group");
    tags.setAttribute("aria-label", "Filter by tag");
    const options = new Map();
    for (const set of sets) {
      for (const tag of tagsOf(set)) {
        const key = tagKey(tag);
        if (!options.has(key)) options.set(key, tag);
      }
    }
    const selected = new Set();
    for (const [key, tag] of options) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.textContent = tag || "Untagged";
      chip.setAttribute("aria-pressed", "false");
      chip.addEventListener("click", () => {
        if (selected.has(key)) selected.delete(key);
        else selected.add(key);
        chip.setAttribute("aria-pressed", String(selected.has(key)));
        refresh();
      });
      tags.append(chip);
    }
    controls.append(search, tags);
    return { controls, search, matches: (set) => matches(set, search.value, selected, names) };
  }

  globalThis.bundlesSetFilter = { createSetFilter, tagCaption };
})();
