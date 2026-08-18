// No `"use browser"` directive: this script runs on the host as usual, even
// with the run preload loaded.
console.log("host globals present:", typeof Bun !== "undefined");
console.log("no window here:", typeof globalThis.window === "undefined");
