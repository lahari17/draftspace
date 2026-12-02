// Vercel Function entry: the whole Express API as one function on Fluid compute.
//
// vercel.json rewrites every /api/* request here while keeping the original URL, so Express routes
// exactly as it does locally. The import is the compiled server (built by `npm run build` before
// Vercel bundles this function), so Vercel does not recompile the server's TypeScript.
// Local development and the compiled server (`npm run start:prod`) use server/src/index.ts, which
// calls app.listen().
import { createApp } from '../server/dist/app.js';

export default createApp();
