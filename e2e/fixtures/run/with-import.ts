"use browser";

import { greeting } from "./greeting";

const el = document.createElement("h1");
el.textContent = greeting("browser");
document.body.append(el);

console.log("rendered:", document.querySelector("h1")?.textContent);
