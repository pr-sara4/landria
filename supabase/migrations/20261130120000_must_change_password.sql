-- الموظف الجديد (أو اللي انعطى كلمة مرور جديدة من الإدارة) لازم يغيّر كلمة مروره أول ما يدخل
alter table public.profiles add column if not exists must_change_password boolean not null default false;
