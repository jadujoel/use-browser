"use browser";

/**
 * Run mode: `bun example/frames.ts`.
 *
 * The script keeps itself alive across animation frames, which run long after
 * module evaluation settles, then ends the run with `exit()`.
 */

import { exit, keepAlive } from "use-browser/script";

keepAlive();

const bar = document.createElement("div");
bar.style.height = "24px";
bar.style.background = "rebeccapurple";
document.body.append(bar);

const TARGET_FRAMES = 30;
let frames = 0;
let firstTimestamp: number | undefined;

const onFrame = (timestamp: number): void => {
	firstTimestamp ??= timestamp;
	frames++;
	bar.style.width = `${frames * 10}px`;
	if (frames < TARGET_FRAMES) {
		requestAnimationFrame(onFrame);
		return;
	}
	const elapsed = Math.round(timestamp - firstTimestamp);
	console.log(`${frames} frames in ${elapsed}ms`);
	console.log("bar width:", getComputedStyle(bar).width);
	exit();
};

console.log("starting the frame loop");
requestAnimationFrame(onFrame);
