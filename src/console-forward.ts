import { ENV } from "./constants";
import type { ConsoleHandler } from "./driver";
import { SENTINEL_PREFIX } from "./types";

/**
 * Browser-side `console.*` calls are piped to the host process, so a
 * `console.log` inside a `"use browser"` file shows up in the terminal the same
 * way a host-side one does. Set `BTR_FORWARD_CONSOLE=0` to silence browser
 * output instead.
 */
export const isConsoleForwardingEnabled = (): boolean => {
	const raw = process.env[ENV.FORWARD_CONSOLE];
	return raw !== "0" && raw !== "false";
};

/**
 * Writes a forwarded browser console call to the matching host console method.
 * Sentinel lines used by the in-browser test harness to ship results back to
 * the host are dropped so they do not pollute the report.
 */
export const forwardingConsoleHandler: ConsoleHandler = (type, ...args) => {
	const [first] = args;
	if (typeof first === "string" && first.startsWith(SENTINEL_PREFIX)) return;
	const target = (
		console as unknown as Record<
			string,
			((...a: unknown[]) => void) | undefined
		>
	)[type];
	if (typeof target === "function") {
		target(...args);
		return;
	}
	console.log(...args);
};
