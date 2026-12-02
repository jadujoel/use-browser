/**
 * Real input events, asked for from inside the page.
 *
 * A page can call `element.click()` on its own, but that produces an
 * untrusted event: a site that checks `event.isTrusted` sees the difference,
 * and some sites simply ignore untrusted input.
 *
 * The host owns the WebView, and with the Chrome backend it can send events
 * through the DevTools protocol — the same path a real user takes. So the page
 * works out where the target is and asks the host to send the event; the host
 * sends it and answers.
 *
 * These functions need external-target mode. In the default mode there is no
 * host channel for them, and they say so.
 */

import { requestInput } from "./external-bridge";

/**
 * The centre of the first element matching `selector`, in CSS pixels.
 *
 * The element is scrolled into view first, without animation — a smooth
 * scroll would still be moving when the host sends the event, and the
 * coordinates would be stale.
 */
const centerOf = (
	selector: string,
): { readonly x: number; readonly y: number } => {
	const el = document.querySelector(selector);
	if (el === null) {
		throw new Error(
			`use-browser: no element matches ${JSON.stringify(selector)}`,
		);
	}
	el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
	const rect = el.getBoundingClientRect();
	return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
};

/**
 * Clicks the first element matching `selector`.
 *
 * ```ts
 * await click("#submit");
 * ```
 */
export const click = async (selector: string): Promise<void> => {
	const { x, y } = centerOf(selector);
	await requestInput({ action: "click", x, y });
};

/**
 * Focuses the first element matching `selector` and types `text` into it.
 *
 * ```ts
 * await type("#search", "Claude Code");
 * ```
 */
export const type = async (selector: string, text: string): Promise<void> => {
	const { x, y } = centerOf(selector);
	await requestInput({ action: "type", x, y, text });
};

/**
 * Presses a key: `Enter`, `Tab`, `Escape`, `ArrowDown`, `Space`, and the rest
 * of the names below.
 *
 * ```ts
 * await press("Enter");
 * ```
 */
export const press = async (key: string): Promise<void> => {
	await requestInput({ action: "press", key });
};

/** The keys `press()` understands. */
export const PRESSABLE_KEYS = [
	"Enter",
	"Tab",
	"Escape",
	"Backspace",
	"Delete",
	"Space",
	"ArrowUp",
	"ArrowDown",
	"ArrowLeft",
	"ArrowRight",
	"Home",
	"End",
	"PageUp",
	"PageDown",
] as const;
