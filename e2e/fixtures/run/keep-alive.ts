"use browser";

import { exit, keepAlive } from "use-browser/script";

keepAlive();

const ctx = new AudioContext({ sampleRate: 44_100 });
console.log("module evaluated");

setTimeout(() => {
	console.log("timer fired, state:", ctx.state);
	exit();
}, 100);
