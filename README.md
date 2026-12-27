# 🎬 T Studio — T-Toons Cartoon & T-Motions Studio

> **On-demand 2D cartoon stories & motion-graphics videos, built for Bangla creators.**

A full-featured, production-deployed clone of **T Studio (tstudio.cyou)** — two studios under one roof:

- **🎨 T-Toons** — 2D cartoon story studio with script, scene, subtitle & watermark controls
- **✨ T-Motions** — motion-graphics video studio with the same project pipeline

Powered by **Supabase** (Auth + PostgreSQL + Row-Level Security) with a **Vercel** serverless edge — zero Node server in production, one static SPA.

### 🟢 Live Demo

**https://animation-studio-beige.vercel.app/**

---

## ✨ Features

| Area | What it does |
|---|---|
| 🔐 **Auth** | Email/password signup & login, instant signup (no confirmation email), session persistence via Supabase Auth |
| 🧑‍🎨 **Studio workspace** | Create, edit, duplicate, rename & delete **T-Toons** story projects (script, moral category, duration) and **T-Motions** graphics projects |
| 🎚️ **Full editor controls** | Channel watermark, subtitle style (box / plain), subtitle position (top / bottom), subtitle size slider |
| 💳 **Subscription billing** | Plan purchase via **Nagad** or **BKash** Send Money — manual TrxID submission, admin verification, auto expiry — designed for Bangladesh |
| 👑 **Admin panel** | Single-admin gate (email-locked). Verify pending payments, manage plans, banners, notifications & app config |
| 📢 **Home page CMS** | Live banners + notifications driven straight from the database |
| 📱 **Mobile-first PWA** | Web app manifest, favicon set, apple-touch icon, offline-ready static assets |
| 🔒 **Secret-free client** | No Supabase keys in the browser — runtime config served from `/api/config` |

---

## 🧱 Tech Stack

| Layer | Choice |
|---|---|
| **Frontend** | Plain HTML / CSS / JS (no build step) + hand-written Supabase client |
| **Backend** | Supabase — Auth, PostgreSQL, Row-Level Security |
| **Edge config** | Vercel serverless function `api/config.js` |
| **Hosting** | Vercel (static output + rewrites + immutable asset caching) |
| **Runtime (local)** | Node.js ≥ 20, zero dependencies, `node server.js` |

```
┌──────────────┐        ┌──────────────────┐        ┌─────────────────┐
│   Browser    │ ─────▶ │  Vercel (SPA)    │ ─────▶ │  /api/config    │
│ (static SPA) │        │  public/ + SPA   │        │  (serverless)   │
└──────────────┘        │  rewrite fallback│        └────────┬────────┘
        │               └──────────────────┘                 │
        │                        ▲                           ▼
        │                        │                    ┌─────────────┐
        └────────────────────────┴───────────────────▶ │  Supabase   │
                                                       │ Auth + PG   │
                                                       │ + RLS       │
                                                       └─────────────┘
```

The client never holds secrets. It asks `/api/config` for the publishable Supabase config, then talks to Supabase directly with the **publishable key** — RLS policies are the real gatekeeper.

---

## 🗄️ Data Model (Supabase PostgreSQL)

| Table | Purpose |
|---|---|
| `users` | Profile per auth UID — display name, email, photo |
| `stories` | All T-Toons & T-Motions projects — title, category, duration, subtitle & watermark settings, code |
| `subscriptions` | Active plan per user — plan, cycle, status, payment method, activation & expiry |
| `subscription_requests` | Manual Nagad/BKash TrxID payment requests awaiting admin verification |
| `banners` | Home page banners (DB-driven CMS) |
| `notifications` | App-wide notifications (DB-driven CMS) |
| `app_config` | Key/value app settings |

Row-Level Security keeps every row scoped to its owner — only a hard-coded admin email sees the global tables.

---

## 🔑 Environment Variables

| Variable | Where | Required |
|---|---|---|
| `SUPABASE_URL` | `.env` (local) / Vercel Env | ✅ |
| `SUPABASE_PUBLISHABLE_KEY` | `.env` (local) / Vercel Env | ✅ |

> **Security note:** No Supabase URLs or keys are committed to this repository. `api/config.js` reads from environment variables only.

---

## 🚀 Getting Started

### 1 · Local development

```bash
# Prereq: Node.js >= 20
cp .env.example .env       # fill in SUPABASE_URL + SUPABASE_PUBLISHABLE_KEY
pnpm start                 # or: node server.js
```

Open **http://127.0.0.1:4173** — local static serving + SPA fallback + `/api/config` on one zero-dependency server.

### 2 · Supabase setup

1. Create a project at [supabase.com](https://supabase.com)
2. Open **SQL Editor** → run [`supabase/schema.sql`](supabase/schema.sql) (creates all tables + RLS policies + admin function)
3. Under **Authentication → Providers → Email**: turn **"Confirm email" OFF** for instant signup without verification links
4. Copy your **Project URL** and **Publishable key** from **Project Settings → API**

### 3 · Vercel deployment

1. Import this repository into [Vercel](https://vercel.com)
2. **Project Settings → Environment Variables**: add `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`
3. Deploy — [`vercel.json`](vercel.json) already routes `/api/config` to the serverless function, serves `public/`, rewrites every non-asset route to `index.html` (SPA fallback) and sets immutable caching on `/assets/*`

---

## 📁 Project Structure

```
tstudio-clone/
├── api/
│   └── config.js              # Vercel serverless — serves SUPA_ config from env
├── public/
│   ├── index.html             # Single-page app
│   ├── site.webmanifest       # PWA manifest
│   ├── favicon* / apple-touch-icon.png / icon-512x512.png / og-image.jpg
│   └── assets/
│       ├── supabase-backend.js     # Hand-written Supabase auth + DB client
│       ├── index-pK_ZJygE.js       # App bundle
│       ├── index-CdIy_LWM.css      # Styles
│       └── aistudio/               # Brand + payment-gateway logos (Nagad, BKash)
├── supabase/
│   └── schema.sql             # Full PostgreSQL schema + RLS + admin gate
├── server.js                  # Local zero-dep server (static + SPA + /api/config)
├── vercel.json                # Vercel routing, rewrite & cache config
├── package.json
├── .env.example               # Environment template (committed)
└── .gitignore
```

---

## 👑 Admin Access

The admin gate lives in SQL: `public.is_tstudio_admin()` checks the signed-in email against a single hard-coded address (configured in `supabase/schema.sql`). Admin routes — payment verification, plan/plan-manager, banners, notifications, app config — render only for that account.

**To become the admin:** create an account with the email set in `schema.sql`, then sign in.

---

## 🛡️ Security Model

- **Client-side:** only the *publishable* Supabase key exists — it is safe for browsers by design
- **Server-side:** RLS enforces `auth.uid()` ownership on `users`, `stories`, `subscriptions` and `subscription_requests`
- **Admin tables:** `banners`, `notifications`, `app_config` are gated by the `is_tstudio_admin()` email check
- **Config surface:** the single serverless endpoint exposes config only, never secrets

---

## 🧪 Local Test

```bash
pnpm start
curl http://127.0.0.1:4173/api/config   # -> {"supabaseUrl": "...", "supabaseKey": "..."}
```

---

## 📜 License

This is a **learning / portfolio re-implementation** of the T Studio web app concept. All branding, logos and content remain property of their respective owners. Not affiliated with or endorsed by T Studio.

Built with ❤️ by [Ibrahim404-cyber](https://github.com/Ibrahim404-cyber)
