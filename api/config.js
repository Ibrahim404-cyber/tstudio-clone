// language: JavaScript (ESM), file: api/config.js, runtime: Vercel Serverless Function (Node.js)
// Serves runtime Supabase public config from Vercel Environment Variables (no keys committed in git)
function cleanEnv(val) {
  return String(val || "")
    .trim()
    .replace(/^=+\s*/, "")
    .replace(/^["']|["']$/g, "")
    .trim();
}

export default function handler(req, res) {
  let supabaseUrl = cleanEnv(process.env.SUPABASE_URL).replace(/\/+$/, "");
  if (supabaseUrl && !/^https?:\/\//i.test(supabaseUrl)) {
    supabaseUrl = `https://${supabaseUrl}`;
  }
  const supabaseKey = cleanEnv(process.env.SUPABASE_PUBLISHABLE_KEY);

  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (!supabaseUrl || !supabaseKey) {
    res.status(500).json({
      error: "Missing SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY in Vercel Environment Variables",
    });
    return;
  }
  res.status(200).json({ supabaseUrl, supabaseKey });
}
