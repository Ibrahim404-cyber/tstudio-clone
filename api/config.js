// language: JavaScript (ESM), file: api/config.js, runtime: Vercel Serverless Function (Node.js)
// Serves runtime Supabase public config from Vercel Environment Variables (no keys committed in git)
export default function handler(req, res) {
  const supabaseUrl = process.env.SUPABASE_URL || "";
  const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY || "";
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (!supabaseUrl || !supabaseKey) {
    res.status(500).json({ error: "Missing SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY env vars" });
    return;
  }
  res.status(200).json({ supabaseUrl, supabaseKey });
}
