/**
 * A browser view backed by a Chrome that is already running.
 *
 * `Bun.WebView` is headless and cannot be given a window — Bun 1.4.5 answers
 * `headless: false` with "not yet implemented". A Chrome started with
 * `--remote-debugging-port` can be driven over the DevTools protocol
 * instead, and that Chrome has a window on screen.
 *
 * So this view speaks CDP. It opens a new tab in the running Chrome, drives it
 * with the same handful of calls the host needs, and forwards the page's
 * console output to the host process.
 *
 * The upside over the headless view is not only the window: CDP can send input
 * events, so a page receives trusted events — the kind it cannot forge, and
 * the kind some sites insist on.
 */

import type { BrowserView, CaptureOptions } from "./view";

export interface CdpViewOptions {
	/**
	 * Where the Chrome is listening: `http://127.0.0.1:9222` for a DevTools
	 * HTTP endpoint, or a `ws://` DevTools URL directly.
	 */
	readonly endpoint: string;
	/** The URL the tab opens on. Defaults to `about:blank`. */
	readonly url?: string;
	/** Called for every console call the page makes. */
	readonly onConsole?: (type: string, ...args: unknown[]) => void;
	/** Close the tab when the view is closed. Defaults to false. */
	readonly closeTab?: boolean;
}

interface PendingCommand {
	readonly resolve: (value: unknown) => void;
	readonly reject: (error: Error) => void;
}

interface RemoteObject {
	readonly type?: string;
	readonly subtype?: string;
	readonly value?: unknown;
	readonly description?: string;
	readonly objectId?: string;
}

const resolveWebSocketUrl = async (endpoint: string): Promise<string> => {
	if (endpoint.startsWith("ws://") || endpoint.startsWith("wss://")) {
		return endpoint;
	}
	const base = endpoint.replace(/\/+$/, "");
	let response: Response;
	try {
		response = await fetch(`${base}/json/version`);
	} catch (err) {
		throw new Error(
			`cannot reach the browser at ${base}\n` +
				`  cause: ${err instanceof Error ? err.message : String(err)}\n` +
				"  hint: start Chrome with --remote-debugging-port=<port> and try again.",
		);
	}
	if (!response.ok) {
		throw new Error(
			`the browser at ${base} answered ${response.status}\n` +
				"  hint: the DevTools endpoint must be reachable, not the browser itself.",
		);
	}
	const info = (await response.json()) as {
		readonly webSocketDebuggerUrl?: string;
	};
	if (info.webSocketDebuggerUrl === undefined) {
		throw new Error(`the browser at ${base} exposes no DevTools WebSocket URL`);
	}
	return info.webSocketDebuggerUrl;
};

export class CdpView implements BrowserView {
	private readonly pending = new Map<number, PendingCommand>();
	private listeners: Array<(message: Record<string, unknown>) => void> = [];
	private sessionId: string | undefined;
	private targetId: string | undefined;
	private closed = false;

	private constructor(
		private readonly ws: WebSocket,
		private readonly options: CdpViewOptions,
	) {
		ws.addEventListener("message", (event) => {
			this.receive(JSON.parse(String(event.data)));
		});
	}

	/**
	 * Connects to the browser and opens a tab on `url`.
	 *
	 * @throws {Error} if the browser cannot be reached or the tab cannot open.
	 */
	static open = async (options: CdpViewOptions): Promise<CdpView> => {
		const wsUrl = await resolveWebSocketUrl(options.endpoint);
		const ws = new WebSocket(wsUrl);
		await new Promise<void>((resolve, reject) => {
			ws.addEventListener("open", () => resolve(), { once: true });
			ws.addEventListener(
				"error",
				() =>
					reject(new Error(`cannot open a DevTools connection to ${wsUrl}`)),
				{ once: true },
			);
		});
		const view = new CdpView(ws, options);
		await view.attach(options.url ?? "about:blank");
		return view;
	};

	navigate = async (url: string): Promise<void> => {
		const loaded = this.waitFor("Page.loadEventFired", 20_000);
		await this.send("Page.navigate", { url });
		// Some pages never fire the event. The caller waits for the URL to
		// settle anyway, so a missing event is not fatal.
		await loaded.catch(() => undefined);
	};

	evaluate = async (expression: string): Promise<unknown> => {
		const result = (await this.send("Runtime.evaluate", {
			expression,
			awaitPromise: true,
			returnByValue: true,
			userGesture: true,
		})) as {
			readonly result?: { readonly value?: unknown };
			readonly exceptionDetails?: {
				readonly text?: string;
				readonly exception?: { readonly description?: string };
			};
		};
		const details = result.exceptionDetails;
		if (details !== undefined) {
			throw new Error(
				details.exception?.description ?? details.text ?? "evaluate failed",
			);
		}
		return result.result?.value;
	};

	capturePng = async (options?: CaptureOptions): Promise<Uint8Array> => {
		const result = (await this.send("Page.captureScreenshot", {
			format: options?.format ?? "png",
			...(options?.quality === undefined ? {} : { quality: options.quality }),
		})) as { readonly data?: string };
		if (result.data === undefined) {
			throw new Error("the browser returned no image data");
		}
		return new Uint8Array(Buffer.from(result.data, "base64"));
	};

	cdp = async (
		method: string,
		params?: Record<string, unknown>,
	): Promise<unknown> => await this.send(method, params);

	close = (): void => {
		if (this.closed) return;
		this.closed = true;
		if (this.options.closeTab === true && this.targetId !== undefined) {
			const targetId = this.targetId;
			void this.send("Target.closeTarget", { targetId }).catch(() => undefined);
		}
		this.ws.close();
	};

	/** The tab this view drives, for a message that names it. */
	get tabId(): string | undefined {
		return this.targetId;
	}

	private attach = async (url: string): Promise<void> => {
		const created = (await this.send("Target.createTarget", {
			url: "about:blank",
		})) as { readonly targetId?: string };
		if (created.targetId === undefined) {
			throw new Error("the browser opened no tab");
		}
		this.targetId = created.targetId;
		const attached = (await this.send("Target.attachToTarget", {
			targetId: this.targetId,
			flatten: true,
		})) as { readonly sessionId?: string };
		if (attached.sessionId === undefined) {
			throw new Error("the browser attached to no session");
		}
		this.sessionId = attached.sessionId;
		await this.send("Page.enable");
		await this.send("Runtime.enable");
		await this.send("Page.setLifecycleEventsEnabled", { enabled: true });
		if (url !== "about:blank") await this.navigate(url);
	};

	private send = (
		method: string,
		params?: Record<string, unknown>,
	): Promise<unknown> => {
		if (this.closed) {
			return Promise.reject(new Error("the browser view is closed"));
		}
		const id = ++this.nextId;
		return new Promise((resolve, reject) => {
			this.pending.set(id, { resolve, reject });
			this.ws.send(
				JSON.stringify({
					id,
					method,
					...(params === undefined ? {} : { params }),
					...(this.sessionId === undefined
						? {}
						: { sessionId: this.sessionId }),
				}),
			);
		});
	};

	private nextId = 0;

	private receive = (message: Record<string, unknown>): void => {
		const id = message.id;
		if (typeof id === "number") {
			const command = this.pending.get(id);
			if (command === undefined) return;
			this.pending.delete(id);
			const error = message.error as { readonly message?: string } | undefined;
			if (error !== undefined) {
				command.reject(
					new Error(error.message ?? "the browser refused the command"),
				);
				return;
			}
			command.resolve(message.result);
			return;
		}
		const method = message.method;
		if (typeof method === "string") {
			this.onEvent(
				method,
				message.params as Record<string, unknown> | undefined,
			);
		}
		for (const listener of this.listeners) listener(message);
	};

	private onEvent = (
		method: string,
		params: Record<string, unknown> | undefined,
	): void => {
		const onConsole = this.options.onConsole;
		if (onConsole === undefined || params === undefined) return;
		if (method === "Runtime.consoleAPICalled") {
			const type = (params.type as string | undefined) ?? "log";
			const args = (params.args as RemoteObject[] | undefined) ?? [];
			// Resolving an object needs a round trip, so the values arrive a
			// moment after the event.
			void Promise.all(args.map((arg) => this.resolveRemote(arg))).then(
				(values) => onConsole(type, ...values),
			);
			return;
		}
		if (method === "Runtime.exceptionThrown") {
			const details = params.exceptionDetails as
				| { readonly text?: string; readonly exception?: RemoteObject }
				| undefined;
			const description =
				details?.exception?.description ?? details?.text ?? "uncaught error";
			onConsole("error", description);
		}
	};

	/** Turns a remote object into a value the host can print. */
	private resolveRemote = async (arg: RemoteObject): Promise<unknown> => {
		if (arg === undefined || arg === null) return undefined;
		if ("value" in arg) return arg.value;
		if (arg.type === "object" && arg.objectId !== undefined) {
			try {
				const properties = (await this.send("Runtime.getProperties", {
					objectId: arg.objectId,
					ownProperties: true,
				})) as {
					readonly result?: Array<{
						readonly name: string;
						readonly enumerable?: boolean;
						readonly value?: RemoteObject;
					}>;
				};
				const out: Record<string, unknown> = {};
				for (const property of properties.result ?? []) {
					if (property.enumerable === false) continue;
					const value = property.value;
					out[property.name] =
						value !== undefined && "value" in value
							? value.value
							: (value?.description ?? value?.type);
				}
				return out;
			} catch {
				return arg.description ?? arg.type;
			}
		}
		return arg.description ?? arg.type;
	};

	/** Resolves when the browser reports this event. */
	private waitFor = (method: string, timeout: number): Promise<void> => {
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				off();
				reject(new Error(`timed out waiting for ${method}`));
			}, timeout);
			const off = (): void => {
				this.listeners = this.listeners.filter(
					(listener) => listener !== onEvent,
				);
			};
			const onEvent = (message: Record<string, unknown>): void => {
				if (message.method !== method) return;
				clearTimeout(timer);
				off();
				resolve();
			};
			this.listeners.push(onEvent);
		});
	};
}
