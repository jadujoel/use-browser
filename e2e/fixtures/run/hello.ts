"use browser";

const ctx = new AudioContext({ sampleRate: 48_000 });
document.title = "hello-script";

console.log("hello from the browser");
console.log("sampleRate:", ctx.sampleRate);
console.log("title:", document.title);
