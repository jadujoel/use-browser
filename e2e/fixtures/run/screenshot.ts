"use browser";

import { screenshot } from "use-browser/script";

document.body.innerHTML = `<h1>script mode</h1>`;
const path = await screenshot("script-shot");
console.log(`script path: ${path}`);
