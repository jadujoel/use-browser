/**
 * Starting a Chrome you can see.
 *
 * `Bun.WebView` cannot have a window — Bun 1.4.5 answers `headless: false`
 * with "not yet implemented" — so a visible browser means an outside Chrome
 * driven over the DevTools protocol.
 *
 * This starts one: a real Chrome process, with a DevTools port, in a window on
 * screen. The profile is a throwaway directory, so the browser that opens is
 * clean and does not touch the one the user browses with.
 */

import { ENV } from "./constants";

export interface VisibleChrome {
	/** The DevTools HTTP endpoint, e.g. `http://127.0.0.1:9222`. */
	readonly endpoint: string;
	/** Where the browser keeps its profile. */
	readonly profileDir: string;
	/**
	 * True when the profile was named by the user, so it is kept when the
	 * browser stops. A login made in one run is still there in the next.
	 */
	readonly persistent: boolean;
	/** Stop the browser and remove its profile. */
	stop(): void;
}

/** The browsers this looks for, in order of preference. */
const CANDIDATES: ReadonlyArray<{
	readonly path: string;
	readonly args: readonly string[];
}> = [
	{
		path: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
		args: [],
	},
	{
		path: "/Applications/Chromium.app/Contents/MacOS/Chromium",
		args: [],
	},
	{
		path: "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
		args: [],
	},
	{
		path: "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
		args: [],
	},
	{ path: "/usr/bin/google-chrome", args: [] },
	{ path: "/usr/bin/chromium", args: [] },
	{ path: "/usr/bin/chromium-browser", args: [] },
];

const exists = async (path: string): Promise<boolean> => {
	try {
		return await Bun.file(path).exists();
	} catch {
		return false;
	}
};

/** Finds a browser to start. `BTR_CHROME_PATH` wins over the usual places. */
export const findBrowser = async (): Promise<{
	readonly path: string;
	readonly args: readonly string[];
}> => {
	const override = process.env[ENV.CHROME_PATH];
	if (override !== undefined && override !== "") {
		if (!(await exists(override))) {
			throw new Error(
				`${ENV.CHROME_PATH} points at ${override}, which does not exist`,
			);
		}
		return { path: override, args: [] };
	}
	for (const candidate of CANDIDATES) {
		if (await exists(candidate.path)) return candidate;
	}
	throw new Error(
		"no Chrome found to start\n" +
			"  hint: install Chrome, or point " +
			`${ENV.CHROME_PATH} at a browser binary.`,
	);
};

/** Waits until the browser answers on its DevTools port. */
const waitForEndpoint = async (
	port: number,
	timeoutMs: number,
): Promise<string> => {
	const endpoint = `http://127.0.0.1:${port}`;
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		try {
			const response = await fetch(`${endpoint}/json/version`);
			if (response.ok) return endpoint;
		} catch {
			// Not up yet.
		}
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	throw new Error(
		`the browser did not answer on ${endpoint} within ${timeoutMs}ms`,
	);
};

/**
 * Starts a visible Chrome and returns its DevTools endpoint.
 *
 * @throws {Error} if no browser is found, or it does not come up in time.
 */
export const launchVisibleChrome = async (
	options: {
		readonly port?: number;
		readonly timeoutMs?: number;
		readonly profileDir?: string;
	} = {},
): Promise<VisibleChrome> => {
	const browser = await findBrowser();
	const port = options.port ?? 9222 + Math.floor(Math.random() * 500);
	const fromEnv = process.env[ENV.HEADFUL_PROFILE];
	const persistent =
		options.profileDir !== undefined ||
		(fromEnv !== undefined && fromEnv !== "");
	const profileDir =
		options.profileDir ??
		(fromEnv !== undefined && fromEnv !== ""
			? fromEnv
			: `/tmp/use-browser-chrome-${Date.now()}-${Math.floor(Math.random() * 1000)}`);
	await Bun.$`mkdir -p ${profileDir}`.quiet().nothrow();

	const proc = Bun.spawn(
		[
			browser.path,
			...browser.args,
			`--remote-debugging-port=${port}`,
			`--user-data-dir=${profileDir}`,
			"--no-first-run",
			"--no-default-browser-check",
			"--disable-search-engine-choice-screen",
			"about:blank",
		],
		{ stdout: "ignore", stderr: "ignore", stdin: "ignore" },
	);
	// The browser outlives the run when it is kept, and a live child would
	// hold the host's event loop open, so the run could never end.
	proc.unref();

	let endpoint: string;
	try {
		endpoint = await waitForEndpoint(port, options.timeoutMs ?? 15_000);
	} catch (err) {
		proc.kill();
		throw err;
	}

	return {
		endpoint,
		profileDir,
		persistent,
		stop: () => {
			proc.kill();
			// A profile the user named is kept, so a login survives the run.
			if (!persistent) {
				void Bun.$`rm -rf ${profileDir}`.quiet().nothrow();
			}
		},
	};
};
