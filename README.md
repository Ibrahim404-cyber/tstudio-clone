# T Studio — T-Toons Cartoon & T-Motions Graphics Studio

Full-featured Bangla 2D Cartoon Animation Studio (**T-Toons**) & Motion Graphics Studio (**T-Motions**), backed by **Supabase** (Auth + PostgreSQL + RLS) and ready for **Vercel** deployment.

## Security & Environment Variables

No Supabase URLs or keys are committed to git. Runtime config is served from `/api/config` (`api/config.js` on Vercel, `server.js` locally from `.env`).

### Local Development
1. Copy `.env.example` to `.env` and fill in your Supabase credentials:
   ```env
   SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_KEY
   ```
2. Start the local server:
   ```bash
   pnpm start
   ```
   Opens at `http://127.0.0.1:4173`.

### Vercel Deployment
1. Import this private repository into Vercel.
2. Add these Environment Variables under **Project Settings → Environment Variables**:
   - `SUPABASE_URL`
   - `SUPABASE_PUBLISHABLE_KEY`
3. Deploy — `vercel.json` routes `/api/config` to `api/config.js` and serves `public/` with SPA fallback.

### Supabase Setup
1. Run `supabase/schema.sql` in Supabase Dashboard → **SQL Editor**.
2. In **Authentication → Providers → Email**, turn **Confirm email** OFF if you want instant signup without verification links.
