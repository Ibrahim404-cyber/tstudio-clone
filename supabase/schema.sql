-- T Studio (T-Toons & T-Motions) — Supabase PostgreSQL Schema & RLS
-- Run once in Supabase Dashboard -> SQL Editor

-- 1. Admin helper function
create or replace function public.is_tstudio_admin()
returns boolean
language sql
stable
as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) = 'ibrahimkolil8080@gmail.com';
$$;

-- 2. Users profile table
create table if not exists public.users (
  uid text primary key,
  display_name text not null default 'ব্যবহারকারী',
  email text not null,
  photo_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Stories & Motion Projects table
create table if not exists public.stories (
  id text primary key,
  owner_id text not null,
  title text not null default 'বাংলা গল্প',
  category text not null default 'moral',
  duration integer not null default 60,
  code text not null,
  channel_watermark text default '',
  subtitle_style text default 'box',
  subtitle_position text default 'bottom',
  subtitle_size integer default 40,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_stories_owner_updated on public.stories (owner_id, updated_at desc);

-- 4. Subscriptions table
create table if not exists public.subscriptions (
  user_id text primary key,
  plan_id text not null default 'free',
  billing_cycle text not null default 'monthly',
  status text not null default 'active',
  method text default 'nagad',
  request_id text,
  activated_at timestamptz,
  expires_at timestamptz,
  updated_at timestamptz not null default now()
);

-- 5. Subscription payment requests (Nagad Send Money manual TrxID)
create table if not exists public.subscription_requests (
  id text primary key,
  user_id text not null,
  user_name text not null default 'ব্যবহারকারী',
  user_email text not null,
  plan_id text not null,
  billing_cycle text not null default 'monthly',
  amount integer not null,
  method text not null default 'nagad',
  sender_number text not null,
  trx_id text not null,
  status text not null default 'pending',
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_sub_req_user on public.subscription_requests (user_id, created_at desc);
create index if not exists idx_sub_req_created on public.subscription_requests (created_at desc);

-- 6. Home Banners table
create table if not exists public.banners (
  id text primary key,
  title text not null,
  highlight text,
  subtitle text,
  badge text,
  cta_text text,
  image_data text,
  target_tab text not null default 'home',
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_banners_order on public.banners (sort_order asc);

-- 7. Notifications table
create table if not exists public.notifications (
  id text primary key,
  title text not null,
  message text not null,
  type text not null default 'info',
  target_tab text not null default 'home',
  created_by text not null default 'admin',
  created_at timestamptz not null default now()
);
create index if not exists idx_notifications_created on public.notifications (created_at desc);

-- 8. App Config singleton table
create table if not exists public.app_config (
  id text primary key default 'public',
  enabled boolean not null default false,
  announcement_text text default '',
  support_whatsapp text not null default '01838852477',
  promo_tag text default 'NEW',
  maintenance_mode boolean not null default false,
  updated_at timestamptz not null default now()
);

insert into public.app_config (id, enabled, announcement_text, support_whatsapp, promo_tag, maintenance_mode)
values ('public', false, '', '01838852477', 'NEW', false)
on conflict (id) do nothing;

-- Enable Row Level Security
alter table public.users enable row level security;
alter table public.stories enable row level security;
alter table public.subscriptions enable row level security;
alter table public.subscription_requests enable row level security;
alter table public.banners enable row level security;
alter table public.notifications enable row level security;
alter table public.app_config enable row level security;

-- RLS Policies: users
drop policy if exists "users_select_own_or_admin" on public.users;
create policy "users_select_own_or_admin" on public.users
  for select using (auth.uid()::text = uid or public.is_tstudio_admin());

drop policy if exists "users_insert_own" on public.users;
create policy "users_insert_own" on public.users
  for insert with check (auth.uid()::text = uid);

drop policy if exists "users_update_own_or_admin" on public.users;
create policy "users_update_own_or_admin" on public.users
  for update using (auth.uid()::text = uid or public.is_tstudio_admin());

-- RLS Policies: stories
drop policy if exists "stories_select_own_or_admin" on public.stories;
create policy "stories_select_own_or_admin" on public.stories
  for select using (auth.uid()::text = owner_id or public.is_tstudio_admin());

drop policy if exists "stories_insert_own" on public.stories;
create policy "stories_insert_own" on public.stories
  for insert with check (auth.uid()::text = owner_id);

drop policy if exists "stories_update_own_or_admin" on public.stories;
create policy "stories_update_own_or_admin" on public.stories
  for update using (auth.uid()::text = owner_id or public.is_tstudio_admin());

drop policy if exists "stories_delete_own_or_admin" on public.stories;
create policy "stories_delete_own_or_admin" on public.stories
  for delete using (auth.uid()::text = owner_id or public.is_tstudio_admin());

-- RLS Policies: subscriptions
drop policy if exists "subs_select_own_or_admin" on public.subscriptions;
create policy "subs_select_own_or_admin" on public.subscriptions
  for select using (auth.uid()::text = user_id or public.is_tstudio_admin());

drop policy if exists "subs_admin_all" on public.subscriptions;
create policy "subs_admin_all" on public.subscriptions
  for all using (public.is_tstudio_admin()) with check (public.is_tstudio_admin());

-- RLS Policies: subscription_requests
drop policy if exists "subreq_select_own_or_admin" on public.subscription_requests;
create policy "subreq_select_own_or_admin" on public.subscription_requests
  for select using (auth.uid()::text = user_id or public.is_tstudio_admin());

drop policy if exists "subreq_insert_own" on public.subscription_requests;
create policy "subreq_insert_own" on public.subscription_requests
  for insert with check (auth.uid()::text = user_id);

drop policy if exists "subreq_admin_update_delete" on public.subscription_requests;
create policy "subreq_admin_update_delete" on public.subscription_requests
  for update using (public.is_tstudio_admin());

drop policy if exists "subreq_admin_delete" on public.subscription_requests;
create policy "subreq_admin_delete" on public.subscription_requests
  for delete using (public.is_tstudio_admin());

-- RLS Policies: banners (public read, admin write)
drop policy if exists "banners_public_read" on public.banners;
create policy "banners_public_read" on public.banners
  for select using (true);

drop policy if exists "banners_admin_write" on public.banners;
create policy "banners_admin_write" on public.banners
  for all using (public.is_tstudio_admin()) with check (public.is_tstudio_admin());

-- RLS Policies: notifications (public read, admin write)
drop policy if exists "notifications_public_read" on public.notifications;
create policy "notifications_public_read" on public.notifications
  for select using (true);

drop policy if exists "notifications_admin_write" on public.notifications;
create policy "notifications_admin_write" on public.notifications
  for all using (public.is_tstudio_admin()) with check (public.is_tstudio_admin());

-- RLS Policies: app_config (public read, admin write)
drop policy if exists "app_config_public_read" on public.app_config;
create policy "app_config_public_read" on public.app_config
  for select using (true);

drop policy if exists "app_config_admin_write" on public.app_config;
create policy "app_config_admin_write" on public.app_config
  for all using (public.is_tstudio_admin()) with check (public.is_tstudio_admin());
