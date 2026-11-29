alter table public.field_leads add column if not exists is_draft boolean not null default false;
