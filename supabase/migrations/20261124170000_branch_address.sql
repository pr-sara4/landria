-- =====================================================
-- عنوان الفرع بالتفصيل (العنوان الوطني) + الفروع داخل الرياض بس
-- address يبقى نص مجمّع للعرض وللطلبات
-- =====================================================
alter table public.branches
  add column city          text not null default 'الرياض',
  add column district      text check (length(district) <= 80),
  add column street        text check (length(street) <= 120),
  add column building_no   text check (building_no ~ '^\d{4}$'),
  add column postal_code   text check (postal_code ~ '^\d{5}$'),
  add column additional_no text check (additional_no ~ '^\d{4}$'),
  add column address_note  text check (length(address_note) <= 200);

-- حدود الرياض تقريبًا
alter table public.branches add constraint branches_in_riyadh
  check (lat between 24.30 and 25.20 and lng between 46.20 and 47.30) not valid;  -- الفروع القديمة ما تنفحص
