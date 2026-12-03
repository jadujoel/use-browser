"use browser";

function pickResult(): string {
	throw new Error("boom from the target script");
}

console.log("about to fail");
pickResult();
