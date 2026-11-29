alter table public.field_leads add column if not exists details jsonb not null default '{}'::jsonb;
