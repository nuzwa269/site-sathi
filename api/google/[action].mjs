/** Vercel runs this file for /api/google/login, /callback, /token and /logout. */
import { handle } from '../../server/google.mjs';
export default { fetch: (request) => handle(request) };
