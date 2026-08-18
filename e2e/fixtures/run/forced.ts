// No directive: `bun e2e/fixtures/run/forced.ts --useBrowser` puts it in the
// browser from the command line instead.
console.log("window is here:", typeof window !== "undefined");
console.log("navigator:", typeof navigator.userAgent === "string");
