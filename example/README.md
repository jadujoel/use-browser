# Example

Four test files showing the two execution modes side by side, plus one script showing run mode.

## Files

- [counter.test.ts](./counter.test.ts) — `"use browser"`. DOM, event listeners, real CSS layout.
- [dom-api.test.ts](./dom-api.test.ts) — `"use browser"`. Platform APIs: `URL`, `FormData`, `requestAnimationFrame`.
- [web-audio.test.ts](./web-audio.test.ts) — `"use browser"`. Web Audio: offline rendering and a live graph.
- [host.test.ts](./host.test.ts) — no directive. Runs on the Bun host (no `document`).
- [frames.ts](./frames.ts) — `"use browser"`, but not a test. A script driven by `bun example/frames.ts`.

## Run

From the repo root:

```sh
bun run example
```

Equivalent to `bun test example/`. The `[test] preload` entry in `bunfig.toml` auto-loads the directive plugin.

The script is a separate command, because `bun test` does not collect it:

```sh
bun example/frames.ts
```

Here the top-level `preload` entry in `bunfig.toml` auto-loads the run-mode plugin. It bundles the script into a page, runs it there, and ends the run at the `exit()` call.

## How it works

`bunfig.toml` registers [src/preload.ts](../src/preload.ts) as a `bun test` preload. The preload installs a `Bun.plugin` `onLoad` hook on test files. When a file's first non-comment statement is `"use browser"`, the plugin replaces it with a single host-side test that:

1. Bundles the original file with the `bun:test` shim ([src/browser/](../src/browser/)) targeting the browser.
2. Spawns a `Bun.WebView` (WebKit on macOS, Chrome elsewhere).
3. Runs the bundle inside the page and ferries the results back to the host.

Files without the directive pass through untouched and run on the host.

## Backend differences

The tests run against WebKit on macOS and Chrome elsewhere. Set `BTR_BACKEND=chrome` to reproduce the CI backend locally:

```sh
BTR_BACKEND=chrome bun run example
```

One difference matters for Web Audio. Headless Chrome applies the autoplay policy: a live `AudioContext` starts `suspended`, `resume()` never settles without a user gesture, and `currentTime` stays at 0. Scheduled nodes therefore never fire `onended`. Use `OfflineAudioContext` when a test must render audio.
