// Vercel serverless function. vercel.json rewrites every /api/* request here.
// The server is compiled to server/dist by the build command before functions are
// bundled, so this file only re-exports the compiled handler.
export { default } from "../server/dist/server/src/serverless.js";
