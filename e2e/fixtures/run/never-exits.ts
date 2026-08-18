"use browser";

import { keepAlive } from "use-browser/script";

// Holds the run open and never calls exit(), so only BTR_RUN_TIMEOUT_MS can
// end it.
keepAlive();

console.log("holding the run open");
setInterval(() => undefined, 1_000);
