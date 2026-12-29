# ChatGPT Workflow Bundles

An unofficial, local-first Chrome extension that helps assemble reusable ChatGPT workflows from apps (plugins), skills, links, and prompts. Instead of selecting the same tools and typing the same instructions every time, build a named bundle once and insert it into the current draft.

This public snapshot is based on the working Chrome extension **0.2.11**, with an English interface. It is independent of OpenAI, not an official ChatGPT extension, and not affiliated with or endorsed by OpenAI.

## What it does

- Build and reuse named bundles of apps, skills, saved links and prompt text.
- Choose the bundle's order and optional tags.
- Insert into the active ChatGPT composer, using the platform's native app/skill mention menu where supported.
- Append links and instructions without replacing the existing draft; detect changes or ambiguous native matches and stop rather than select a wrong result.
- Keep native mention identity and avoid inserting a duplicate chip when it is already present.
- Import/export your local collection as JSON. The extension does not send a message automatically.

## Install in Chrome

1. Download this repository using **Code → Download ZIP**, or clone it with Git.
2. Extract the ZIP, open `chrome://extensions/`, and enable **Developer mode**.
3. Click **Load unpacked** and choose the repository's `extension/` folder, which contains `manifest.json`.
4. Reload ChatGPT. Pin **ChatGPT Workflow Bundles** from Chrome's extensions menu if desired.
5. Open the extension icon and add your own collection items. Create a bundle and use its **Bundles** button next to the composer.

You can import the neutral [example bundle](examples/example-bundle.json); it contains only a public example URL and a generic prompt. Add apps/skills that you actually have installed and permitted in your account.

## Scope and privacy

The manifest requests `storage` and `scripting`, with host access limited to `https://chatgpt.com/*`. The collection is stored in Chrome's local extension storage. This project has no external backend, analytics endpoint or integrated model API. It does not distribute anyone's collection, account data, chat history, personal configuration, or access tokens. Exports are yours and may contain any private text you explicitly saved, so inspect them before sharing.

The extension is intended for the user's own authorized ChatGPT interface. It does not add permissions, install apps/skills for you, provide model access, or bypass platform restrictions. The native mention picker and page layout are not stable public APIs; compatibility can change with account rollout, locale or UI updates. If the picker behaves differently, use the native UI manually. Review the extension's source and Chrome permissions before installing.

## Development

No build step is required for the extension. Run the synthetic offline unit tests with Node.js 20 or later:

```sh
node --test tests/*.test.mjs
```

The tests cover profile storage, import/export, links, diagnostics, native picker identity, composer draft preservation, and attachment behavior. Live behavior still depends on the version of the ChatGPT UI available to you.

## Feedback and license

If this workflow is useful, share reproducible feedback or report an issue without including your private draft, identifiers or exported collections. The repository is published as a source-readable project; no permissive open-source license has been selected yet.
