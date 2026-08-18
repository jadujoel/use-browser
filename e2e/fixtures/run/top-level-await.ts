"use browser";

const wait = (ms: number): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, ms));

console.log("before await");
await wait(50);
console.log("after await");
