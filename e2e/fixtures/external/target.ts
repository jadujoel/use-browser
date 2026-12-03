"use browser";

/**
 * External-target mode: the target URL comes from `BTR_TARGET_URL`, which the
 * test sets to a local server it starts. The script then runs inside that
 * page, so everything it reads comes from the served document.
 */

const heading = document.querySelector("h1")?.textContent ?? "";

console.log("title:", document.title);
console.log("heading:", heading);
console.log("origin:", location.origin);
console.log("paragraphs:", document.querySelectorAll("p").length);
