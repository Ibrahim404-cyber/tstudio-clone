// language: JavaScript (ESM), file: public/assets/supabase-backend.js, runtime: Browser
// Zero-dependency Supabase GoTrue Auth + PostgREST adapter for T Studio
// Runtime config is loaded from /api/config (env vars on Vercel / local .env) — no keys hardcoded in git.
const SESSION_KEY = "tstudio_sb_session_v1";

let configPromise = null;
function getConfig() {
  if (!configPromise) {
    configPromise = fetch("/api/config", { cache: "no-store" })
      .then(async (r) => {
        const ct = r.headers.get("content-type") || "";
        const text = await r.text();
        if (!r.ok || !ct.includes("application/json")) {
          let detail = text.slice(0, 160);
          try {
            const j = JSON.parse(text);
            detail = j.error || detail;
          } catch {}
          throw new Error(`Config error (${r.status}): ${detail || "Check SUPABASE_URL & SUPABASE_PUBLISHABLE_KEY"}`);
        }
        const cfg = JSON.parse(text);
        const url = String(cfg?.supabaseUrl || "").trim().replace(/^=+\s*/, "").replace(/\/+$/, "");
        const key = String(cfg?.supabaseKey || "").trim().replace(/^=+\s*/, "");
        if (!url || !key) {
          throw new Error("Missing SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY in /api/config");
        }
        return { url, key };
      })
      .catch((err) => {
        configPromise = null;
        throw err;
      });
  }
  return configPromise;
}

const authListeners = new Set();
const topicBus = new Map();
let currentSession = null;
let currentUser = null;
let authReady = false;

function makeTs(iso) {
  if (!iso) return null;
  const ms = typeof iso === "number" ? iso : Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return {
    toMillis: () => ms,
    toDate: () => new Date(ms),
    seconds: Math.floor(ms / 1000),
    iso: new Date(ms).toISOString(),
  };
}

function genId(prefix) {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 128);
}

function mapSupabaseUser(u) {
  if (!u || !u.id) return null;
  const meta = u.user_metadata || {};
  const email = u.email || "";
  return {
    uid: u.id,
    email,
    displayName: meta.full_name || meta.name || (email ? email.split("@")[0] : "ব্যবহারকারী"),
    photoURL: meta.avatar_url || meta.picture || null,
    emailVerified: true,
    isAnonymous: false,
    tenantId: null,
    providerData: [{ providerId: u.app_metadata?.provider || "password", email }],
  };
}

function saveSession(sess) {
  currentSession = sess || null;
  currentUser = sess?.user ? mapSupabaseUser(sess.user) : null;
  try {
    if (sess) localStorage.setItem(SESSION_KEY, JSON.stringify(sess));
    else localStorage.removeItem(SESSION_KEY);
  } catch {}
  notifyAuth();
}

function notifyAuth() {
  for (const cb of authListeners) {
    try {
      cb(currentUser);
    } catch (e) {
      console.warn("Auth listener error:", e);
    }
  }
}

function emitTopic(topic) {
  const set = topicBus.get(topic);
  if (!set) return;
  for (const fn of set) {
    try {
      fn();
    } catch {}
  }
}

function subscribeTopic(topic, fetcher, onData, onError, intervalMs = 15000) {
  let stopped = false;
  const run = async () => {
    if (stopped) return;
    try {
      const data = await fetcher();
      if (!stopped) onData(data);
    } catch (err) {
      if (!stopped && onError) onError(err);
    }
  };
  if (!topicBus.has(topic)) topicBus.set(topic, new Set());
  topicBus.get(topic).add(run);
  run();
  const timer = setInterval(run, intervalMs);
  return () => {
    stopped = true;
    clearInterval(timer);
    topicBus.get(topic)?.delete(run);
  };
}

async function ensureFreshToken() {
  if (!currentSession?.access_token) return null;
  const exp = currentSession.expires_at ? currentSession.expires_at * 1000 : 0;
  if (exp && Date.now() < exp - 60000) {
    return currentSession.access_token;
  }
  if (!currentSession.refresh_token) return currentSession.access_token;
  try {
    const { url, key } = await getConfig();
    const res = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: {
        apikey: key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ refresh_token: currentSession.refresh_token }),
    });
    if (!res.ok) {
      if (res.status === 400 || res.status === 401) saveSession(null);
      return null;
    }
    const data = await res.json();
    const next = {
      access_token: data.access_token,
      refresh_token: data.refresh_token || currentSession.refresh_token,
      expires_at: data.expires_at || Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
      user: data.user || currentSession.user,
    };
    saveSession(next);
    return next.access_token;
  } catch {
    return currentSession.access_token;
  }
}

async function restFetch(path, { method = "GET", body, headers = {}, prefer } = {}) {
  const { url, key } = await getConfig();
  const token = await ensureFreshToken();
  const hdrs = {
    apikey: key,
    Authorization: `Bearer ${token || key}`,
    ...headers,
  };
  if (body !== undefined) hdrs["Content-Type"] = "application/json";
  if (prefer) hdrs.Prefer = prefer;
  const res = await fetch(`${url}/rest/v1/${path}`, {
    method,
    headers: hdrs,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) {
    let msg = text;
    try {
      const j = JSON.parse(text);
      msg = j.message || j.error_description || j.hint || text;
    } catch {}
    const err = new Error(msg || `Supabase REST ${res.status}`);
    err.status = res.status;
    throw err;
  }
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function authFetch(path, { method = "POST", body, token } = {}) {
  const { url, key } = await getConfig();
  const hdrs = {
    apikey: key,
    "Content-Type": "application/json",
  };
  if (token) hdrs.Authorization = `Bearer ${token}`;
  const res = await fetch(`${url}/auth/v1/${path}`, {
    method,
    headers: hdrs,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {}
  if (!res.ok) {
    const raw = data.msg || data.error_description || data.message || data.error || `Auth error (${res.status})`;
    const err = new Error(raw);
    err.code = mapAuthErrorCode(raw);
    throw err;
  }
  return data;
}

function mapAuthErrorCode(msg) {
  const m = String(msg || "").toLowerCase();
  if (m.includes("invalid login credentials")) return "auth/invalid-credential";
  if (m.includes("already registered") || m.includes("already exists")) return "auth/email-already-in-use";
  if (m.includes("password")) return "auth/weak-password";
  if (m.includes("rate limit") || m.includes("too many")) return "auth/too-many-requests";
  if (m.includes("email not confirmed")) return "auth/email-not-confirmed";
  if (m.includes("provider is not enabled")) return "auth/operation-not-allowed";
  return "auth/unknown";
}

async function initAuth() {
  if (authReady) return;
  authReady = true;
  // Handle OAuth redirect hash (#access_token=...)
  if (typeof window !== "undefined" && window.location.hash.includes("access_token=")) {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const access_token = params.get("access_token");
    const refresh_token = params.get("refresh_token");
    const expires_in = Number(params.get("expires_in") || 3600);
    if (access_token) {
      try {
        const user = await authFetch("user", { method: "GET", token: access_token });
        saveSession({
          access_token,
          refresh_token,
          expires_at: Math.floor(Date.now() / 1000) + expires_in,
          user,
        });
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
        return;
      } catch {}
    }
  }
  // Restore persisted session
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.access_token) {
        currentSession = parsed;
        currentUser = mapSupabaseUser(parsed.user);
        notifyAuth();
        // Refresh user object in background (picks up email_confirmed_at updates)
        const tok = await ensureFreshToken();
        if (tok) {
          try {
            const freshUser = await authFetch("user", { method: "GET", token: tok });
            if (freshUser?.id) {
              saveSession({ ...currentSession, user: freshUser });
            }
          } catch {}
        }
        return;
      }
    }
  } catch {}
  notifyAuth();
}

// Row mappers (snake_case Postgres <-> camelCase T Studio UI)
function mapStory(r) {
  return {
    id: r.id,
    ownerId: r.owner_id,
    title: r.title,
    category: r.category,
    duration: r.duration,
    code: r.code,
    channelWatermark: r.channel_watermark || "",
    subtitleStyle: r.subtitle_style || "box",
    subtitlePosition: r.subtitle_position || "bottom",
    subtitleSize: r.subtitle_size || 40,
    createdAt: makeTs(r.created_at),
    updatedAt: makeTs(r.updated_at),
  };
}

function mapSubRequest(r) {
  return {
    id: r.id,
    userId: r.user_id,
    userName: r.user_name,
    userEmail: r.user_email,
    planId: r.plan_id,
    billingCycle: r.billing_cycle,
    amount: r.amount,
    method: r.method || "nagad",
    senderNumber: r.sender_number,
    trxId: r.trx_id,
    status: r.status,
    adminNote: r.admin_note || "",
    createdAt: makeTs(r.created_at),
    updatedAt: makeTs(r.updated_at),
  };
}

function mapBanner(r) {
  return {
    id: r.id,
    title: r.title,
    highlight: r.highlight || "",
    subtitle: r.subtitle || "",
    badge: r.badge || "",
    ctaText: r.cta_text || "",
    imageData: r.image_data || "",
    targetTab: r.target_tab || "home",
    isActive: Boolean(r.is_active),
    order: r.sort_order ?? 0,
    createdAt: makeTs(r.created_at),
    updatedAt: makeTs(r.updated_at),
  };
}

function mapNotification(r) {
  return {
    id: r.id,
    title: r.title,
    message: r.message,
    type: r.type || "info",
    targetTab: r.target_tab || "home",
    createdBy: r.created_by || "admin",
    createdAt: makeTs(r.created_at),
  };
}

function mapAppConfig(r) {
  if (!r) return null;
  return {
    enabled: Boolean(r.enabled),
    announcementText: r.announcement_text || "",
    supportWhatsapp: r.support_whatsapp || "01838852477",
    promoTag: r.promo_tag || "NEW",
    maintenanceMode: Boolean(r.maintenance_mode),
    updatedAt: makeTs(r.updated_at),
  };
}

const VALID_CATEGORIES = new Set(["moral", "family", "village", "school", "hospital", "emotional", "mystery", "comedy"]);

const SB = {
  get currentUser() {
    return currentUser;
  },

  onAuthStateChanged(cb) {
    authListeners.add(cb);
    if (authReady) {
      try {
        cb(currentUser);
      } catch {}
    } else {
      initAuth();
    }
    return () => {
      authListeners.delete(cb);
    };
  },

  async signInWithEmail(email, password) {
    const data = await authFetch("token?grant_type=password", {
      method: "POST",
      body: { email, password },
    });
    const sess = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: data.expires_at || Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
      user: data.user,
    };
    saveSession(sess);
    return { user: currentUser };
  },

  async signUpWithEmail(email, password, displayName) {
    const data = await authFetch("signup", {
      method: "POST",
      body: {
        email,
        password,
        data: displayName ? { full_name: displayName } : {},
      },
    });
    const rawUser = data.user || data;
    if (data.access_token) {
      saveSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        expires_at: data.expires_at || Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
        user: rawUser,
      });
      return { user: currentUser };
    }
    // Email confirmation required — return mapped unverified user
    return { user: mapSupabaseUser(rawUser) };
  },

  async updateProfile(user, { displayName }) {
    const tok = await ensureFreshToken();
    if (!tok || !displayName) return;
    try {
      const updated = await authFetch("user", {
        method: "PUT",
        token: tok,
        body: { data: { full_name: displayName } },
      });
      if (updated?.id && currentSession) {
        saveSession({ ...currentSession, user: updated });
      }
    } catch {}
  },

  async resendVerification(user) {
    const email = user?.email || currentUser?.email;
    if (!email) return;
    await authFetch("resend", {
      method: "POST",
      body: { type: "signup", email },
    });
  },

  async resetPassword(email) {
    await authFetch("recover", {
      method: "POST",
      body: { email },
    });
  },

  async signInWithGoogle() {
    const { url, key } = await getConfig();
    // Check if Google OAuth is enabled on this Supabase project first
    const settings = await fetch(`${url}/auth/v1/settings`, {
      headers: { apikey: key },
    }).then((r) => r.json()).catch(() => ({}));
    if (!settings?.external?.google) {
      const err = new Error("Supabase প্রোজেক্টে Google OAuth এখনো চালু নেই। ইমেইল ও পাসওয়ার্ড দিয়ে লগইন/সাইন আপ করুন অথবা Supabase Dashboard-এ Google Provider চালু করুন।");
      err.code = "auth/operation-not-allowed";
      throw err;
    }
    const redirectTo = encodeURIComponent(window.location.origin + window.location.pathname);
    window.location.href = `${url}/auth/v1/authorize?provider=google&redirect_to=${redirectTo}`;
    return new Promise(() => {});
  },

  async signOut() {
    const tok = currentSession?.access_token;
    if (tok) {
      await authFetch("logout", { method: "POST", token: tok }).catch(() => {});
    }
    saveSession(null);
  },

  // --- Users ---
  async upsertUserProfile(user, customName) {
    if (!user?.uid || !user?.email) return;
    const displayName = (customName || user.displayName || user.email.split("@")[0] || "ব্যবহারকারী").trim().slice(0, 80);
    const now = new Date().toISOString();
    await restFetch("users", {
      method: "POST",
      prefer: "resolution=merge-duplicates",
      body: {
        uid: user.uid,
        display_name: displayName,
        email: user.email.slice(0, 160),
        photo_url: user.photoURL ? user.photoURL.slice(0, 500) : null,
        updated_at: now,
      },
    });
  },

  async listAllUsers() {
    try {
      const rows = await restFetch("users?select=*&order=created_at.desc&limit=100");
      return (rows || []).map((r) => ({
        uid: r.uid,
        displayName: r.display_name || "ব্যবহারকারী",
        email: r.email || "",
        createdAt: makeTs(r.created_at),
      }));
    } catch (e) {
      console.warn("Admin users fetch failed:", e);
      return [];
    }
  },

  // --- Stories & Motion Projects ---
  async listStories(ownerId) {
    const rows = await restFetch(`stories?owner_id=eq.${encodeURIComponent(ownerId)}&order=updated_at.desc&limit=40`);
    return (rows || []).map(mapStory);
  },

  async saveStory(e) {
    const title = (e.title || "বাংলা গল্প").trim().slice(0, 120);
    const code = (e.code || "").slice(0, 200000);
    if (!code.trim()) throw new Error("সেভ করার জন্য গল্পের কোড থাকা আবশ্যক।");
    const duration = Math.max(1, Math.min(600, Math.round(e.duration || 60)));
    const subtitleSize = Math.max(24, Math.min(64, Math.round(e.subtitleSize || 40)));
    const category = e.category && VALID_CATEGORIES.has(e.category) ? e.category : "moral";
    const watermark = (e.channelWatermark || "").trim().slice(0, 40);
    const now = new Date().toISOString();

    if (e.id) {
      await restFetch(`stories?id=eq.${encodeURIComponent(e.id)}`, {
        method: "PATCH",
        body: {
          title,
          category,
          duration,
          code,
          channel_watermark: watermark,
          subtitle_style: e.subtitleStyle || "box",
          subtitle_position: e.subtitlePosition || "bottom",
          subtitle_size: subtitleSize,
          updated_at: now,
        },
      });
      return e.id;
    } else {
      const id = genId("story");
      await restFetch("stories", {
        method: "POST",
        body: {
          id,
          owner_id: e.ownerId,
          title,
          category,
          duration,
          code,
          channel_watermark: watermark,
          subtitle_style: e.subtitleStyle || "box",
          subtitle_position: e.subtitlePosition || "bottom",
          subtitle_size: subtitleSize,
          created_at: now,
          updated_at: now,
        },
      });
      return id;
    }
  },

  async deleteStory(id) {
    await restFetch(`stories?id=eq.${encodeURIComponent(id)}`, { method: "DELETE" });
  },

  // --- Subscriptions & Requests ---
  async createSubscriptionRequest(e) {
    const sender = (e.senderNumber || "").trim().replace(/[^0-9+\-\s]/g, "").slice(0, 20);
    const trxId = (e.trxId || "").trim().slice(0, 64);
    if (sender.length < 7) throw new Error("সঠিক নগদ সেন্ডার নম্বর দিন (কমপক্ষে ৭ ডিজিট)।");
    if (trxId.length < 4) throw new Error("সঠিক Transaction ID (TrxID) লিখুন।");
    if (!e.user?.email) throw new Error("অনুগ্রহ করে ইমেইলযুক্ত অ্যাকাউন্ট দিয়ে লগইন করুন।");
    const id = genId("req");
    const userName = (e.user.displayName || e.user.email.split("@")[0] || "ব্যবহারকারী").trim().slice(0, 80);
    const now = new Date().toISOString();
    await restFetch("subscription_requests", {
      method: "POST",
      body: {
        id,
        user_id: e.user.uid,
        user_name: userName,
        user_email: e.user.email.slice(0, 160),
        plan_id: e.planId,
        billing_cycle: e.billingCycle || "monthly",
        amount: Math.max(1, Math.min(100000, Math.round(e.amount))),
        method: "nagad",
        sender_number: sender,
        trx_id: trxId,
        status: "pending",
        created_at: now,
        updated_at: now,
      },
    });
    emitTopic("sub_requests");
    return id;
  },

  async approveSubscriptionRequest(req, note = "পেমেন্ট যাচাই ও অনুমোদিত") {
    const ms = req.billingCycle === "yearly" ? 31536000000 : 2592000000;
    const now = new Date();
    const exp = new Date(now.getTime() + ms);
    await restFetch(`subscription_requests?id=eq.${encodeURIComponent(req.id)}`, {
      method: "PATCH",
      body: {
        status: "approved",
        admin_note: note.trim().slice(0, 240),
        updated_at: now.toISOString(),
      },
    });
    await restFetch("subscriptions", {
      method: "POST",
      prefer: "resolution=merge-duplicates",
      body: {
        user_id: req.userId,
        plan_id: req.planId,
        billing_cycle: req.billingCycle || "monthly",
        status: "active",
        method: req.method || "nagad",
        request_id: req.id,
        activated_at: now.toISOString(),
        expires_at: exp.toISOString(),
        updated_at: now.toISOString(),
      },
    });
    emitTopic("sub_requests");
    emitTopic("subscriptions");
  },

  async rejectSubscriptionRequest(req, note = "পেমেন্ট বাতিল করা হয়েছে") {
    const now = new Date().toISOString();
    await restFetch(`subscription_requests?id=eq.${encodeURIComponent(req.id)}`, {
      method: "PATCH",
      body: {
        status: "rejected",
        admin_note: note.trim().slice(0, 240),
        updated_at: now,
      },
    });
    if (req.status === "approved") {
      await restFetch("subscriptions", {
        method: "POST",
        prefer: "resolution=merge-duplicates",
        body: {
          user_id: req.userId,
          plan_id: "free",
          billing_cycle: req.billingCycle || "monthly",
          status: "cancelled",
          request_id: req.id,
          activated_at: null,
          expires_at: null,
          updated_at: now,
        },
      });
    }
    emitTopic("sub_requests");
    emitTopic("subscriptions");
  },

  async deleteSubscriptionRequest(id) {
    await restFetch(`subscription_requests?id=eq.${encodeURIComponent(id)}`, { method: "DELETE" });
    emitTopic("sub_requests");
  },

  subscribeAllSubRequests(onData, onError) {
    return subscribeTopic(
      "sub_requests",
      async () => {
        const rows = await restFetch("subscription_requests?select=*&order=created_at.desc&limit=100");
        return (rows || []).map(mapSubRequest);
      },
      onData,
      onError,
      15000
    );
  },

  subscribeUserSubscription(uid, onData) {
    return subscribeTopic(
      "subscriptions",
      async () => {
        const rows = await restFetch(`subscriptions?user_id=eq.${encodeURIComponent(uid)}&limit=1`);
        const r = rows && rows[0];
        if (!r) return { planId: "free", billingCycle: "monthly", activatedAt: null, expiresAt: null };
        const expMs = r.expires_at ? Date.parse(r.expires_at) : null;
        const expired = expMs !== null && expMs < Date.now();
        return {
          planId: r.status === "active" && !expired && (r.plan_id === "pro" || r.plan_id === "ultra") ? r.plan_id : "free",
          billingCycle: r.billing_cycle === "yearly" ? "yearly" : "monthly",
          activatedAt: r.activated_at ? Date.parse(r.activated_at) : null,
          expiresAt: expMs,
        };
      },
      onData,
      () => onData({ planId: "free", billingCycle: "monthly", activatedAt: null, expiresAt: null }),
      20000
    );
  },

  subscribeUserSubRequests(uid, onData) {
    return subscribeTopic(
      "sub_requests",
      async () => {
        const rows = await restFetch(`subscription_requests?user_id=eq.${encodeURIComponent(uid)}&order=created_at.desc&limit=20`);
        return (rows || []).map(mapSubRequest);
      },
      onData,
      () => onData([]),
      20000
    );
  },

  // --- Banners ---
  subscribeBanners(onData, onError) {
    return subscribeTopic(
      "banners",
      async () => {
        const rows = await restFetch("banners?select=*&order=sort_order.asc&limit=12");
        return (rows || []).map(mapBanner);
      },
      onData,
      (e) => {
        if (onError) onError(e);
        else console.warn("Banner subscription failed:", e);
      },
      30000
    );
  },

  async createBanner(e) {
    const id = genId("bnr");
    const now = new Date().toISOString();
    await restFetch("banners", {
      method: "POST",
      body: {
        id,
        title: e.title.trim().slice(0, 80),
        highlight: e.highlight?.trim()?.slice(0, 60) || null,
        subtitle: e.subtitle?.trim()?.slice(0, 180) || null,
        badge: e.badge?.trim()?.slice(0, 36) || null,
        cta_text: e.ctaText?.trim()?.slice(0, 40) || null,
        image_data: e.imageData?.trim()?.slice(0, 350000) || null,
        target_tab: e.targetTab || "home",
        is_active: Boolean(e.isActive),
        sort_order: Math.max(0, Math.min(999, Math.round(e.order || 0))),
        created_at: now,
        updated_at: now,
      },
    });
    emitTopic("banners");
    return id;
  },

  async updateBanner(existing, patch) {
    const now = new Date().toISOString();
    await restFetch(`banners?id=eq.${encodeURIComponent(existing.id)}`, {
      method: "PATCH",
      body: {
        title: (patch.title ?? existing.title).trim().slice(0, 80),
        highlight: ((patch.highlight === undefined ? existing.highlight : patch.highlight) || "").trim().slice(0, 60) || null,
        subtitle: ((patch.subtitle === undefined ? existing.subtitle : patch.subtitle) || "").trim().slice(0, 180) || null,
        badge: ((patch.badge === undefined ? existing.badge : patch.badge) || "").trim().slice(0, 36) || null,
        cta_text: ((patch.ctaText === undefined ? existing.ctaText : patch.ctaText) || "").trim().slice(0, 40) || null,
        image_data: ((patch.imageData === undefined ? existing.imageData : patch.imageData) || "").trim().slice(0, 350000) || null,
        target_tab: patch.targetTab ?? existing.targetTab,
        is_active: Boolean(patch.isActive ?? existing.isActive),
        sort_order: Math.max(0, Math.min(999, Math.round(patch.order ?? existing.order ?? 0))),
        updated_at: now,
      },
    });
    emitTopic("banners");
  },

  async deleteBanner(id) {
    await restFetch(`banners?id=eq.${encodeURIComponent(id)}`, { method: "DELETE" });
    emitTopic("banners");
  },

  // --- Notifications ---
  subscribeNotifications(onData, onError) {
    return subscribeTopic(
      "notifications",
      async () => {
        const rows = await restFetch("notifications?select=*&order=created_at.desc&limit=25");
        return (rows || []).map(mapNotification);
      },
      onData,
      (e) => {
        if (onError) onError(e);
        else console.warn("Notifications subscription failed:", e);
      },
      30000
    );
  },

  async createNotification(e) {
    const id = genId("ntf");
    const now = new Date().toISOString();
    await restFetch("notifications", {
      method: "POST",
      body: {
        id,
        title: e.title.trim().slice(0, 100),
        message: e.message.trim().slice(0, 500),
        type: e.type || "info",
        target_tab: e.targetTab || "home",
        created_by: (e.createdBy || "admin").trim().slice(0, 160),
        created_at: now,
      },
    });
    emitTopic("notifications");
    return id;
  },

  async deleteNotification(id) {
    await restFetch(`notifications?id=eq.${encodeURIComponent(id)}`, { method: "DELETE" });
    emitTopic("notifications");
  },

  // --- App Config ---
  subscribeAppConfig(onData) {
    return subscribeTopic(
      "app_config",
      async () => {
        const rows = await restFetch("app_config?id=eq.public&limit=1");
        return mapAppConfig(rows && rows[0]);
      },
      onData,
      (e) => console.warn("AppConfig subscription failed:", e),
      30000
    );
  },

  async saveAppConfig(e) {
    const now = new Date().toISOString();
    await restFetch("app_config", {
      method: "POST",
      prefer: "resolution=merge-duplicates",
      body: {
        id: "public",
        enabled: Boolean(e.enabled),
        announcement_text: e.announcementText?.trim()?.slice(0, 220) || "",
        support_whatsapp: e.supportWhatsapp?.trim()?.slice(0, 40) || "01838852477",
        promo_tag: e.promoTag?.trim()?.slice(0, 40) || "NEW",
        maintenance_mode: Boolean(e.maintenanceMode),
        updated_at: now,
      },
    });
    emitTopic("app_config");
  },
};

window.__TSTUDIO_SB__ = SB;
initAuth();
export default SB;
