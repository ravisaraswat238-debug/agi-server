// ESM is fine because your package.json has "type": "module"
import { app } from '../src/app.js';

// Vercel Node runtime looks for a *default export* that is
// an Express/Connect handler or (req,res) function.
export default app;
