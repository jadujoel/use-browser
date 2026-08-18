"use browser";

import { keepAlive } from "use-browser/script";

keepAlive();

console.log("module evaluated");

setTimeout(() => {
	throw new Error("late failure inside a timer");
}, 50);
