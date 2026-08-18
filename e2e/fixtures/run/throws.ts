"use browser";

const boom = (): never => {
	throw new Error("script blew up");
};

console.log("before the throw");
boom();
