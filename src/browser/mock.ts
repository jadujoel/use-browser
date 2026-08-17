/**
 * `mock()` / `jest.fn()` / `vi.fn()` for browser tests, plus `spyOn`.
 *
 * The recorded state mirrors Jest's `mock` property (calls, contexts,
 * instances, results, invocation order) because the mock matchers and Bun's
 * own type declarations both read that shape.
 */

export type AnyFn = (...args: never[]) => unknown;

export type MockResultType = "return" | "throw" | "incomplete";

export interface MockResult {
	readonly type: MockResultType;
	readonly value: unknown;
}

export interface MockState {
	readonly calls: unknown[][];
	readonly instances: unknown[];
	readonly contexts: unknown[];
	readonly invocationCallOrder: number[];
	lastCall: unknown[] | undefined;
	readonly results: MockResult[];
}

export interface MockFn {
	(...args: unknown[]): unknown;
	readonly _isMockFunction: true;
	_protoImpl: AnyFn | undefined;
	readonly mock: MockState;
	getMockImplementation(): AnyFn | undefined;
	getMockName(): string;
	mockName(name: string): MockFn;
	mockClear(): MockFn;
	mockReset(): MockFn;
	mockRestore(): void;
	mockImplementation(fn: AnyFn): MockFn;
	mockImplementationOnce(fn: AnyFn): MockFn;
	withImplementation(fn: AnyFn, callback: () => unknown): unknown;
	mockReturnThis(): MockFn;
	mockReturnValue(value: unknown): MockFn;
	mockReturnValueOnce(value: unknown): MockFn;
	mockResolvedValue(value: unknown): MockFn;
	mockResolvedValueOnce(value: unknown): MockFn;
	mockRejectedValue(value: unknown): MockFn;
	mockRejectedValueOnce(value: unknown): MockFn;
	[Symbol.dispose](): void;
}

export const isMockFunction = (value: unknown): value is MockFn =>
	typeof value === "function" &&
	(value as { _isMockFunction?: unknown })._isMockFunction === true;

/** Every mock created in the page, so `clearAllMocks` can reach them. */
const registry = new Set<MockFn>();

/** Restore callbacks installed by `spyOn`. */
const restorers = new Set<() => void>();

let invocationOrder = 0;

/** A mock keeps the call signature of the function it replaces. */
export type Mock<T extends AnyFn> = T & MockFn;

const emptyState = (): MockState => ({
	calls: [],
	instances: [],
	contexts: [],
	invocationCallOrder: [],
	lastCall: undefined,
	results: [],
});

const clearState = (state: MockState): void => {
	state.calls.length = 0;
	state.instances.length = 0;
	state.contexts.length = 0;
	state.invocationCallOrder.length = 0;
	state.results.length = 0;
	state.lastCall = undefined;
};

export interface CreateMockOptions {
	readonly implementation?: AnyFn;
	readonly name?: string;
	readonly restore?: () => void;
}

export const createMock = (options: CreateMockOptions = {}): MockFn => {
	const state = emptyState();
	const onceQueue: AnyFn[] = [];
	let implementation: AnyFn | undefined = options.implementation;
	let name = options.name ?? "";

	const invoke = function (this: unknown, ...args: unknown[]): unknown {
		invocationOrder += 1;
		state.calls.push(args);
		state.lastCall = args;
		state.contexts.push(this);
		state.instances.push(this);
		state.invocationCallOrder.push(invocationOrder);
		const index = state.results.length;
		state.results.push({ type: "incomplete", value: undefined });

		const impl = onceQueue.shift() ?? implementation;
		if (impl === undefined) {
			state.results[index] = { type: "return", value: undefined };
			return undefined;
		}
		try {
			const value = Reflect.apply(impl, this, args);
			state.results[index] = { type: "return", value };
			return value;
		} catch (err) {
			state.results[index] = { type: "throw", value: err };
			throw err;
		}
	};

	const fn = invoke as unknown as MockFn;

	Object.defineProperty(fn, "_isMockFunction", {
		value: true,
		enumerable: false,
	});
	Object.defineProperty(fn, "mock", {
		get: (): MockState => state,
		enumerable: false,
	});
	fn._protoImpl = undefined;

	fn.getMockImplementation = (): AnyFn | undefined => implementation;
	fn.getMockName = (): string => (name === "" ? "jest.fn()" : name);
	fn.mockName = (value: string): MockFn => {
		name = value;
		return fn;
	};
	fn.mockClear = (): MockFn => {
		clearState(state);
		return fn;
	};
	fn.mockReset = (): MockFn => {
		clearState(state);
		onceQueue.length = 0;
		implementation = undefined;
		return fn;
	};
	fn.mockRestore = (): void => {
		fn.mockReset();
		options.restore?.();
	};
	fn.mockImplementation = (impl: AnyFn): MockFn => {
		implementation = impl;
		return fn;
	};
	fn.mockImplementationOnce = (impl: AnyFn): MockFn => {
		onceQueue.push(impl);
		return fn;
	};
	fn.withImplementation = (impl: AnyFn, callback: () => unknown): unknown => {
		const previous = implementation;
		implementation = impl;
		const restore = (): void => {
			implementation = previous;
		};
		let result: unknown;
		try {
			result = callback();
		} catch (err) {
			restore();
			throw err;
		}
		if (result instanceof Promise) {
			return result.then(
				(v) => {
					restore();
					return v;
				},
				(err: unknown) => {
					restore();
					throw err;
				},
			);
		}
		restore();
		return undefined;
	};
	fn.mockReturnThis = (): MockFn =>
		fn.mockImplementation(function (this: unknown): unknown {
			return this;
		} as AnyFn);
	fn.mockReturnValue = (value: unknown): MockFn =>
		fn.mockImplementation((() => value) as AnyFn);
	fn.mockReturnValueOnce = (value: unknown): MockFn =>
		fn.mockImplementationOnce((() => value) as AnyFn);
	fn.mockResolvedValue = (value: unknown): MockFn =>
		fn.mockImplementation((() => Promise.resolve(value)) as AnyFn);
	fn.mockResolvedValueOnce = (value: unknown): MockFn =>
		fn.mockImplementationOnce((() => Promise.resolve(value)) as AnyFn);
	fn.mockRejectedValue = (value: unknown): MockFn =>
		fn.mockImplementation((() => Promise.reject(value)) as AnyFn);
	fn.mockRejectedValueOnce = (value: unknown): MockFn =>
		fn.mockImplementationOnce((() => Promise.reject(value)) as AnyFn);
	fn[Symbol.dispose] = (): void => {
		fn.mockRestore();
	};

	registry.add(fn);
	return fn;
};

/** `mock(fn)` — the callable exported from the `bun:test` shim. */
export const mock = <T extends AnyFn>(implementation?: T): Mock<T> =>
	(implementation === undefined
		? createMock()
		: createMock({
				implementation,
				name: implementation.name,
			})) as Mock<T>;

/** Clears recorded calls on every mock created in this page. */
export const clearAllMocks = (): void => {
	for (const fn of registry) fn.mockClear();
};

/** Resets implementations as well as recorded calls. */
export const resetAllMocks = (): void => {
	for (const fn of registry) fn.mockReset();
};

/** Restores every `spyOn` target to its original value. */
export const restoreAllMocks = (): void => {
	for (const restore of restorers) restore();
	restorers.clear();
};

/**
 * Replaces `object[key]` with a mock that calls through to the original, and
 * remembers how to put the original back.
 *
 * @throws {Error} when the property does not exist or is not a function.
 */
export const spyOn = (object: object, key: PropertyKey): MockFn => {
	const target = object as Record<PropertyKey, unknown>;
	const original = target[key];
	if (typeof original !== "function") {
		throw new Error(
			`spyOn(obj, ${String(key)}) requires a function property, got ${typeof original}`,
		);
	}
	const descriptor = Object.getOwnPropertyDescriptor(object, key);
	const restore = (): void => {
		if (descriptor === undefined) {
			delete target[key];
			return;
		}
		Object.defineProperty(object, key, descriptor);
	};
	const spy = createMock({
		implementation: original as AnyFn,
		name: String(key),
		restore,
	});
	spy._protoImpl = original as AnyFn;
	target[key] = spy;
	restorers.add(restore);
	return spy;
};

/**
 * Module mocking. The browser bundle is built ahead of time, so a module's
 * exports cannot be swapped after the fact.
 *
 * @throws {Error} always, with a message naming the limitation.
 */
export const mockModule = (id: string): never => {
	throw new Error(
		`mock.module(${JSON.stringify(id)}) is not supported by use-browser: the ` +
			"page bundle is built before it runs, so module exports cannot be " +
			"replaced at run time. Inject the dependency into the code under test, " +
			"or use spyOn() on the imported object.",
	);
};
