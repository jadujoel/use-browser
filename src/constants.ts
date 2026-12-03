/**
 * Centralized constants shared across the host and browser sides.
 *
 * Keeping every magic string in one place makes it easy to grep, easy to
 * rename, and avoids the "string literal duplicated four times" pattern.
 */

/** The directive that opts a test file into WebView execution. */
export const USE_BROWSER_DIRECTIVE = "use browser" as const;

/** Module specifiers resolved by the bundler plugin. */
export const MODULE_BUN_TEST = "bun:test" as const;
export const MODULE_USER_FILE = "btr:user-file" as const;
export const MODULE_USE_BROWSER_CONTEXT = "use-browser/context" as const;
export const MODULE_USE_BROWSER_SCRIPT = "use-browser/script" as const;

/**
 * Page-to-host control channel.
 *
 * A page cannot screenshot itself — only the host holds the `Bun.WebView`. So
 * the host runs a loopback HTTP server for the length of one run and injects
 * its URL as `window.__btrControlUrl`. The page calls it and awaits the answer,
 * which works while the host's `evaluate()` is still in flight.
 *
 * The same server also serves the page document. Chrome refuses every network
 * request a `data:` URL document makes, so a page loaded that way could not
 * reach the channel at all. Served over loopback the page is same-origin with
 * the channel, on both backends.
 */
export const GLOBAL_CONTROL_URL = "__btrControlUrl" as const;
export const CONTROL_ROUTE_SCREENSHOT = "screenshot" as const;
export const CONTROL_ROUTE_PAGE = "page" as const;
export const CONTROL_HOSTNAME = "127.0.0.1" as const;

/**
 * External-target mode: the script runs inside a real website.
 *
 * The default mode serves the bundle from a loopback control page, which keeps
 * the page same-origin with the host channel but seals it off from the internet.
 * In external mode the host navigates the WebView to a real URL and injects the
 * bundle into that page, so the script sees the site's own origin, cookies and
 * network. The loopback channel is unreachable from an `https:` page (mixed
 * content), so the page and the host talk through this state object instead.
 */
export const GLOBAL_EXTERNAL_FLAG = "__btrExternal" as const;
export const GLOBAL_EXTERNAL_STATE = "__ubExternal" as const;

/** Environment variables consumed by the host driver/runner. */
export const ENV = {
	FORWARD_CONSOLE: "BTR_FORWARD_CONSOLE",
	POOL_SIZE: "BTR_POOL_SIZE",
	BACKEND: "BTR_BACKEND",
	CONSOLE_DEPTH: "BTR_CONSOLE_DEPTH",
	UPDATE_SNAPSHOTS: "BTR_UPDATE_SNAPSHOTS",
	RUN_TIMEOUT_MS: "BTR_RUN_TIMEOUT_MS",
	SCREENSHOTS_DIR: "BTR_SCREENSHOTS_DIR",
	/** URL a `"use browser"` script should run against. */
	TARGET_URL: "BTR_TARGET_URL",
	/** Extra milliseconds to wait after the target page loads. */
	TARGET_WAIT_MS: "BTR_TARGET_WAIT_MS",
	/** DevTools endpoint of a Chrome to drive instead of a headless WebView. */
	CDP_URL: "BTR_CDP_URL",
	/** Close the tab the run opened in that Chrome. */
	CDP_CLOSE_TAB: "BTR_CDP_CLOSE_TAB",
	/** Start a visible Chrome and drive that. */
	HEADFUL: "BTR_HEADFUL",
	/** Keep a started Chrome open after the run. */
	HEADFUL_KEEP: "BTR_HEADFUL_KEEP",
	/** Profile directory for the Chrome `BTR_HEADFUL` starts. */
	HEADFUL_PROFILE: "BTR_HEADFUL_PROFILE",
	/** Path of the browser binary to start. */
	CHROME_PATH: "BTR_CHROME_PATH",
} as const;

/**
 * Default nesting depth used when the in-browser console patch snapshots
 * host objects (AudioContext, DOM nodes, etc.) for forwarding to the host.
 */
export const DEFAULT_CONSOLE_DEPTH = 3 as const;
