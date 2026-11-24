-- صلاحيات الجداول (على مستوى الجدول، فوق سياسات RLS)
-- 1) فريق لاندريا يعدّل إعدادات المستعجل: السياسة موجودة بس صلاحية UPDATE كانت ناقصة
grant update on public.app_settings to authenticated;

-- 2) جداول الرصد الميداني: الرصد يُضاف ويُعدّل ويُقرأ، وسجل المتابعات ما ينعدل ولا ينحذف
revoke all on public.field_leads, public.lead_events from anon;
revoke delete, truncate, references, trigger on public.field_leads from authenticated;
revoke update, delete, truncate, references, trigger on public.lead_events from authenticated;
