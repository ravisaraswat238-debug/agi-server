// api/index.js
import app from "../src/app.js"; // your Express app (no app.listen here)

// Vercel's @vercel/node can use an Express app directly:
export default function handler(req, res) {
  return app(req, res);
}

// (optional) lock the Node runtime version
export const config = { runtime: "nodejs20.x" };
