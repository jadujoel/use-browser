/**
 * Loopback control channel for one run.
 *
 * The page cannot screenshot itself: only the host holds the `Bun.WebView`. It
 * also cannot be called back through `evaluate()`, because the host already has
 * one `evaluate()` in flight running the tests. So the host listens on
 * `127.0.0.1` for the length of the run and the page reaches it with `fetch`.
 * `view.screenshot()` is independent of `evaluate()`, so the host can answer
 * while the tests are still running.
 *
 * The server starts before the view exists, because the page HTML has to carry
 * the URL. `setPage` hands it the built document and `attach` the leased view,
 * both once the runner has them.
 */

import {
	CONTROL_HOSTNAME,
	CONTROL_ROUTE_PAGE,
	CONTROL_ROUTE_SCREENSHOT,
} from "./constants";
import {
	type ScreenshotFormat,
	ScreenshotNamer,
	writeScreenshot,
} from "./screenshot";
import type { BrowserView } from "./view";

export interface ControlServerStartOptions {
	/** Absolute path of the `"use browser"` file, used to name screenshots. */
	readonly userFile: string;
	/** Directory screenshots go into. Defaults to `./test-results`. */
	readonly dir?: string;
}

/** What the page sends to the screenshot route. Every field is optional. */
export interface ScreenshotRequest {
	readonly name?: string;
	readonly testName?: string;
	readonly format?: ScreenshotFormat;
	readonly quality?: number;
}

export interface ScreenshotResponse {
	readonly path: string;
}

const CORS_HEADERS = {
	"access-control-allow-origin": "*",
	"access-control-allow-methods": "POST, OPTIONS",
	"access-control-allow-headers": "content-type",
} as const;

const json = (body: unknown, status: number): Response =>
	new Response(JSON.stringify(body), {
		status,
		headers: { ...CORS_HEADERS, "content-type": "application/json" },
	});

const isFormat = (v: unknown): v is ScreenshotFormat =>
	v === "png" || v === "jpeg" || v === "webp";

/** Reads only the fields we understand, so a page cannot smuggle a path in. */
const parseRequest = (raw: unknown): ScreenshotRequest => {
	if (typeof raw !== "object" || raw === null) return {};
	const r = raw as Record<string, unknown>;
	return {
		...(typeof r.name === "string" ? { name: r.name } : {}),
		...(typeof r.testName === "string" ? { testName: r.testName } : {}),
		...(isFormat(r.format) ? { format: r.format } : {}),
		...(typeof r.quality === "number" ? { quality: r.quality } : {}),
	};
};

export class ControlServer {
	private view: BrowserView | undefined = undefined;
	private html: string | undefined = undefined;
	/** Screenshots are taken one at a time, in the order the page asked. */
	private queue: Promise<unknown> = Promise.resolve();

	private constructor(
		private readonly server: Bun.Server<undefined>,
		private readonly namer: ScreenshotNamer,
		/** Unguessable path prefix, so no other local process can drive the view. */
		private readonly token: string,
	) {}

	/**
	 * Starts listening on an ephemeral loopback port. The view is attached
	 * later, because the URL has to exist before the page is built.
	 */
	static start = (options: ControlServerStartOptions): ControlServer => {
		const token = crypto.randomUUID();
		let instance: ControlServer | undefined;
		const server = Bun.serve({
			port: 0,
			hostname: CONTROL_HOSTNAME,
			fetch: async (request) =>
				instance === undefined
					? json({ error: "control server is not ready" }, 503)
					: await instance.handle(request),
		});
		instance = new ControlServer(server, ScreenshotNamer.from(options), token);
		return instance;
	};

	/** Base URL to inject into the page. */
	get url(): string {
		return `http://${CONTROL_HOSTNAME}:${this.server.port}/${this.token}`;
	}

	/** URL to navigate the view to, once `setPage` has the document. */
	get pageUrl(): string {
		return `${this.url}/${CONTROL_ROUTE_PAGE}`;
	}

	/** Hands over the built document that `pageUrl` serves. */
	setPage = (html: string): void => {
		this.html = html;
	};

	/** Points the channel at the leased view. Until then requests fail. */
	attach = (view: BrowserView): void => {
		this.view = view;
	};

	stop = (): void => {
		this.view = undefined;
		this.html = undefined;
		this.server.stop(true);
	};

	private handle = async (request: Request): Promise<Response> => {
		if (request.method === "OPTIONS") {
			return new Response(undefined, { status: 204, headers: CORS_HEADERS });
		}
		const { pathname } = new URL(request.url);
		if (pathname === `/${this.token}/${CONTROL_ROUTE_PAGE}`) {
			return this.page();
		}
		if (pathname !== `/${this.token}/${CONTROL_ROUTE_SCREENSHOT}`) {
			return json({ error: "not found" }, 404);
		}
		const view = this.view;
		if (view === undefined) {
			return json({ error: "no browser view is attached to this run" }, 409);
		}
		let body: unknown;
		try {
			body = await request.json();
		} catch {
			body = undefined;
		}
		try {
			return json(await this.screenshot(view, parseRequest(body)), 200);
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			return json({ error: message }, 500);
		}
	};

	private page = (): Response => {
		const html = this.html;
		if (html === undefined) {
			return json({ error: "no page document is set for this run" }, 409);
		}
		return new Response(html, {
			headers: {
				"content-type": "text/html; charset=utf-8",
				// A pooled view must never answer a later run from its cache.
				"cache-control": "no-store",
			},
		});
	};

	private screenshot = async (
		view: BrowserView,
		request: ScreenshotRequest,
	): Promise<ScreenshotResponse> => {
		const path = this.namer.next(request);
		const work = this.queue.then(() =>
			writeScreenshot({
				view,
				path,
				...(request.format === undefined ? {} : { format: request.format }),
				...(request.quality === undefined ? {} : { quality: request.quality }),
			}),
		);
		// Keep the chain alive even when this capture fails, so a later request
		// is not rejected by an error that belonged to an earlier one.
		this.queue = work.catch(() => undefined);
		return { path: await work };
	};
}
