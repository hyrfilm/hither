import { serve } from "./server.mjs";
const { url } = await serve(Number(process.env.PORT ?? 4173));
console.log("Open " + url + " in your browser. Press Ctrl-C to stop.");
