/**
 * Capture for errors that escape the call stack of the running test.
 *
 * A `setTimeout` callback, an event listener, and a floating promise all run
 * after the code that scheduled them has returned. A throw from one of them
 * unwinds into the event loop, not into the test function, so the harness
 * never sees it. Before this capture existed a failing `expect()` inside a
 * `setTimeout` was silent: `done()` was never reached and the only report was
 * the harness timeout, which named the wrong problem.
 *
 * The browser surfaces both cases as global events — `error` for a throw,
 * `unhandledrejection` for a promise that rejects with no handler attached by
 * the end of the microtask turn. This bus turns the active one into a
 * rejection the harness can race against the test itself.
 */

export type UncaughtHandler = (error: unknown) => void;

/** Minimal slice of the global object this bus needs. */
export interface UncaughtEventTarget {
	addEventListener(type: string, listener: (event: Event) => void): void;
}

export interface UncaughtErrorBusFromOptions {
	readonly target?: UncaughtEventTarget;
}

export interface UncaughtCapture {
	/**
	 * Rejects with the first error that escapes while this capture is active.
	 * Stays pending forever when nothing escapes, so racing it is safe.
	 */
	readonly escaped: Promise<never>;
	/** Stops routing escaped errors into `escaped`. Idempotent. */
	readonly dispose: () => void;
}

const asError = (value: unknown): Error => {
	if (value instanceof Error) return value;
	return new Error(typeof value === "string" ? value : String(value));
};

const isEventTarget = (value: unknown): value is UncaughtEventTarget =>
	typeof (value as UncaughtEventTarget | undefined)?.addEventListener ===
	"function";

interface ErrorEventLike extends Event {
	readonly error?: unknown;
	readonly message?: string;
	readonly filename?: string;
	readonly lineno?: number;
}

interface PromiseRejectionEventLike extends Event {
	readonly reason?: unknown;
}

export class UncaughtErrorBus {
	private handler: UncaughtHandler | undefined = undefined;

	private constructor(private readonly target: UncaughtEventTarget) {}

	/**
	 * Builds a bus and subscribes it to the global error events. Falls back to
	 * a detached bus when the target cannot dispatch events, which keeps the
	 * harness importable outside a browser page.
	 */
	static from(options: UncaughtErrorBusFromOptions = {}): UncaughtErrorBus {
		const target = options.target ?? globalThis;
		if (!isEventTarget(target)) {
			return new UncaughtErrorBus({ addEventListener: () => undefined });
		}
		const bus = new UncaughtErrorBus(target);
		bus.subscribe();
		return bus;
	}

	/**
	 * Routes the next escaped error into the returned promise. Call `dispose`
	 * when the test finishes, so a late error is not blamed on the next test.
	 */
	capture(): UncaughtCapture {
		let settled = false;
		const escaped = new Promise<never>((_, reject) => {
			this.handler = (error: unknown): void => {
				if (settled) return;
				settled = true;
				reject(asError(error));
			};
		});
		return {
			escaped,
			dispose: () => {
				settled = true;
				this.handler = undefined;
			},
		};
	}

	private subscribe = (): void => {
		this.target.addEventListener("error", this.onError);
		this.target.addEventListener("unhandledrejection", this.onRejection);
	};

	private onError = (event: Event): void => {
		const e = event as ErrorEventLike;
		if (e.error !== undefined && e.error !== null) {
			this.deliver(e.error, event);
			return;
		}
		// Cross-origin scripts and some engines report a bare message. Rebuild an
		// Error so the location the browser knows about is not lost.
		const where =
			e.filename === undefined ? "" : ` (${e.filename}:${e.lineno ?? 0})`;
		this.deliver(new Error(`${e.message ?? "uncaught error"}${where}`), event);
	};

	private onRejection = (event: Event): void => {
		const e = event as PromiseRejectionEventLike;
		this.deliver(e.reason, event);
	};

	private deliver = (error: unknown, event: Event): void => {
		const handler = this.handler;
		if (handler === undefined) {
			// No test owns this error. Report it instead of dropping it — console
			// output reaches the host by default.
			console.error("[use-browser] uncaught error outside of a test:", error);
			return;
		}
		// The harness reports the error as a test failure, so suppress the
		// browser's own duplicate "Uncaught ..." console entry.
		event.preventDefault();
		handler(error);
	};
}
