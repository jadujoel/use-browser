import { expect, jest, mock, spyOn, test, vi } from "bun:test";

test("call matchers read the mock record", () => {
	const fn = mock((x: number) => x * 2);
	fn(1);
	fn(2);
	expect(fn).toHaveBeenCalled();
	expect(fn).toBeCalled();
	expect(fn).toHaveBeenCalledTimes(2);
	expect(fn).toHaveBeenCalledWith(1);
	expect(fn).toHaveBeenLastCalledWith(2);
	expect(fn).toHaveBeenNthCalledWith(1, 1);
	expect(fn).not.toHaveBeenCalledWith(99);
});

test("called-once and return matchers", () => {
	const fn = mock(() => 5);
	fn();
	// `toHaveBeenCalledOnce` exists in Bun's runtime but not in its declarations.
	const loose = expect as unknown as (v: unknown) => {
		toHaveBeenCalledOnce(): void;
	};
	loose(fn).toHaveBeenCalledOnce();
	expect(fn).toHaveReturned();
	expect(fn).toHaveReturnedTimes(1);
	expect(fn).toHaveReturnedWith(5);
	expect(fn).toHaveLastReturnedWith(5);
	expect(fn).toHaveNthReturnedWith(1, 5);
});

test("call matchers accept asymmetric arguments", () => {
	const fn = mock((value: { id: number }) => value);
	fn({ id: 3 });
	expect(fn).toHaveBeenCalledWith(expect.objectContaining({ id: 3 }));
});

test("mock implementation controls", () => {
	const fn = mock(() => 1);
	expect(fn()).toBe(1);
	fn.mockReturnValueOnce(9);
	expect(fn()).toBe(9);
	expect(fn()).toBe(1);
	fn.mockImplementation(() => 2);
	expect(fn()).toBe(2);
	fn.mockClear();
	expect(fn.mock.calls.length).toBe(0);
	fn.mockReset();
	expect(fn()).toBeUndefined();
});

test("spyOn replaces and restores a method", () => {
	const target = {
		greet(name: string): string {
			return `hi ${name}`;
		},
	};
	const spy = spyOn(target, "greet");
	expect(target.greet("ada")).toBe("hi ada");
	expect(spy).toHaveBeenCalledWith("ada");
	spy.mockRestore();
	expect(target.greet("ada")).toBe("hi ada");
});

test("jest.fn and vi.fn create mocks", () => {
	const a = jest.fn(() => 1);
	const b = vi.fn(() => 2);
	a();
	b();
	expect(a).toHaveBeenCalled();
	expect(b).toHaveBeenCalled();
});

test("fake timers advance without waiting", () => {
	jest.useFakeTimers();
	let fired = 0;
	setTimeout(() => {
		fired += 1;
	}, 1000);
	expect(jest.getTimerCount()).toBe(1);
	expect(fired).toBe(0);
	jest.advanceTimersByTime(1000);
	expect(fired).toBe(1);
	jest.useRealTimers();
	expect(jest.isFakeTimers()).toBeFalse();
});

test("fake timers run intervals and pending work", () => {
	jest.useFakeTimers();
	let ticks = 0;
	const id = setInterval(() => {
		ticks += 1;
	}, 100);
	jest.advanceTimersByTime(350);
	expect(ticks).toBe(3);
	clearInterval(id);
	setTimeout(() => {
		ticks += 10;
	}, 5);
	jest.runAllTimers();
	expect(ticks).toBe(13);
	jest.useRealTimers();
});

test("setSystemTime moves Date", () => {
	jest.setSystemTime(new Date("2020-01-01T00:00:00.000Z"));
	expect(new Date().toISOString()).toBe("2020-01-01T00:00:00.000Z");
	expect(Date.now()).toBe(1577836800000);
	jest.setSystemTime();
});

test("the real timer still resolves after fake timers are removed", async () => {
	await new Promise<void>((resolve) => {
		setTimeout(resolve, 1);
	});
	expect(true).toBeTrue();
});
