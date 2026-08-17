/**
 * Fake timers for browser tests, backing `jest.useFakeTimers()` and friends.
 *
 * The harness schedules its own test timeouts, and the uncaught-error bus
 * relies on real task scheduling. Both use the natives captured here at module
 * load, before any patch, so `useFakeTimers()` cannot freeze the test runner
 * itself.
 */

type TimerHandler = (...args: unknown[]) => void;

interface NativeTimers {
	readonly setTimeout: (
		handler: TimerHandler,
		timeout?: number,
		...args: unknown[]
	) => number;
	readonly clearTimeout: (id: number | undefined) => void;
	readonly setInterval: (
		handler: TimerHandler,
		timeout?: number,
		...args: unknown[]
	) => number;
	readonly clearInterval: (id: number | undefined) => void;
	readonly DateCtor: DateConstructor;
	readonly dateNow: () => number;
}

const globalObject = globalThis as unknown as Record<string, unknown>;

/** Captured before any patch. Never reassigned. */
export const nativeTimers: NativeTimers = {
	setTimeout: globalThis.setTimeout.bind(
		globalThis,
	) as NativeTimers["setTimeout"],
	clearTimeout: globalThis.clearTimeout.bind(
		globalThis,
	) as NativeTimers["clearTimeout"],
	setInterval: globalThis.setInterval.bind(
		globalThis,
	) as NativeTimers["setInterval"],
	clearInterval: globalThis.clearInterval.bind(
		globalThis,
	) as NativeTimers["clearInterval"],
	DateCtor: globalThis.Date,
	dateNow: globalThis.Date.now.bind(globalThis.Date),
};

interface ScheduledTask {
	readonly id: number;
	time: number;
	readonly handler: TimerHandler;
	readonly args: readonly unknown[];
	readonly intervalMs: number | undefined;
}

/** Virtual clock shared by the patched timer functions and the patched `Date`. */
class Clock {
	private constructor(
		private currentTime: number,
		private nextId: number = 1,
		private readonly tasks: Map<number, ScheduledTask> = new Map(),
	) {}

	static startingAt(time: number): Clock {
		return new Clock(time);
	}

	get time(): number {
		return this.currentTime;
	}

	setTime(time: number): void {
		this.currentTime = time;
	}

	schedule(
		handler: TimerHandler,
		delayMs: number,
		args: readonly unknown[],
		intervalMs: number | undefined,
	): number {
		const id = this.nextId++;
		this.tasks.set(id, {
			id,
			time: this.currentTime + Math.max(0, delayMs),
			handler,
			args,
			intervalMs,
		});
		return id;
	}

	cancel(id: number | undefined): void {
		if (id === undefined) return;
		this.tasks.delete(id);
	}

	count(): number {
		return this.tasks.size;
	}

	clear(): void {
		this.tasks.clear();
	}

	private due(untilTime: number): ScheduledTask | undefined {
		let earliest: ScheduledTask | undefined;
		for (const task of this.tasks.values()) {
			if (task.time > untilTime) continue;
			if (earliest === undefined || task.time < earliest.time) earliest = task;
		}
		return earliest;
	}

	private fire(task: ScheduledTask): void {
		this.currentTime = Math.max(this.currentTime, task.time);
		if (task.intervalMs === undefined) {
			this.tasks.delete(task.id);
		} else {
			task.time = this.currentTime + Math.max(1, task.intervalMs);
		}
		task.handler(...task.args);
	}

	/** Runs everything due at or before `time`, then parks the clock there. */
	advanceTo(time: number): void {
		let guard = 0;
		for (;;) {
			const task = this.due(time);
			if (task === undefined) break;
			if (++guard > 100_000) {
				throw new Error(
					"fake timers: advanced through 100000 tasks — an interval is likely rescheduling itself forever",
				);
			}
			this.fire(task);
		}
		this.currentTime = Math.max(this.currentTime, time);
	}

	/** Runs the next due task regardless of how far away it is. */
	runNext(): void {
		let earliest: ScheduledTask | undefined;
		for (const task of this.tasks.values()) {
			if (earliest === undefined || task.time < earliest.time) earliest = task;
		}
		if (earliest === undefined) return;
		this.fire(earliest);
	}

	/** Runs tasks until none remain, including ones scheduled while running. */
	runAll(): void {
		let guard = 0;
		while (this.tasks.size > 0) {
			if (++guard > 100_000) {
				throw new Error(
					"fake timers: ran 100000 tasks without draining — an interval is likely rescheduling itself forever",
				);
			}
			this.runNext();
		}
	}

	/** Runs only the tasks already pending, ignoring ones they schedule. */
	runPending(): void {
		const pending = [...this.tasks.values()].sort((a, b) => a.time - b.time);
		for (const task of pending) {
			if (!this.tasks.has(task.id)) continue;
			this.fire(task);
		}
	}
}

let clock: Clock | undefined;
let systemTimeOffset: number | undefined;

const currentTime = (): number => {
	if (clock !== undefined) return clock.time;
	if (systemTimeOffset !== undefined) return systemTimeOffset;
	return nativeTimers.dateNow();
};

/**
 * `Date` that reads the virtual clock. Subclassing keeps `instanceof Date`,
 * `Date.parse`, and every prototype method working unchanged.
 */
const buildFakeDate = (): DateConstructor => {
	class FakeDate extends nativeTimers.DateCtor {
		constructor(...args: unknown[]) {
			if (args.length === 0) {
				super(currentTime());
				return;
			}
			super(...(args as [number]));
		}

		static override now(): number {
			return currentTime();
		}
	}
	return FakeDate as DateConstructor;
};

const installDate = (): void => {
	globalObject.Date = buildFakeDate();
};

const restoreDate = (): void => {
	globalObject.Date = nativeTimers.DateCtor;
};

const installTimers = (active: Clock): void => {
	globalObject.setTimeout = (
		handler: TimerHandler,
		timeout?: number,
		...args: unknown[]
	): number => active.schedule(handler, timeout ?? 0, args, undefined);
	globalObject.setInterval = (
		handler: TimerHandler,
		timeout?: number,
		...args: unknown[]
	): number => active.schedule(handler, timeout ?? 0, args, timeout ?? 0);
	globalObject.clearTimeout = (id?: number): void => {
		active.cancel(id);
	};
	globalObject.clearInterval = (id?: number): void => {
		active.cancel(id);
	};
};

const restoreTimers = (): void => {
	globalObject.setTimeout = nativeTimers.setTimeout;
	globalObject.setInterval = nativeTimers.setInterval;
	globalObject.clearTimeout = nativeTimers.clearTimeout;
	globalObject.clearInterval = nativeTimers.clearInterval;
};

export interface UseFakeTimersOptions {
	readonly now?: number | Date;
}

const toMillis = (now: number | Date | undefined): number =>
	now === undefined ? currentTime() : now instanceof Date ? now.getTime() : now;

/**
 * The fake-timer control surface. `jest` and `vi` both delegate here.
 */
export const fakeTimers = {
	install: (options: UseFakeTimersOptions = {}): void => {
		const active = Clock.startingAt(toMillis(options.now));
		clock = active;
		installTimers(active);
		installDate();
	},
	uninstall: (): void => {
		clock = undefined;
		restoreTimers();
		if (systemTimeOffset === undefined) restoreDate();
	},
	isActive: (): boolean => clock !== undefined,
	advanceByTime: (ms: number): void => {
		clock?.advanceTo(clock.time + ms);
	},
	advanceToNextTimer: (): void => {
		clock?.runNext();
	},
	runAll: (): void => {
		clock?.runAll();
	},
	runPending: (): void => {
		clock?.runPending();
	},
	clearAll: (): void => {
		clock?.clear();
	},
	count: (): number => clock?.count() ?? 0,
	now: (): number => currentTime(),
	/** Moves the clock `Date` reports, with or without fake timers installed. */
	setSystemTime: (now?: number | Date): void => {
		if (now === undefined) {
			systemTimeOffset = undefined;
			if (clock === undefined) restoreDate();
			return;
		}
		systemTimeOffset = toMillis(now);
		clock?.setTime(systemTimeOffset);
		installDate();
	},
	/** Restores globals after a test file finishes. */
	reset: (): void => {
		clock = undefined;
		systemTimeOffset = undefined;
		restoreTimers();
		restoreDate();
	},
};
