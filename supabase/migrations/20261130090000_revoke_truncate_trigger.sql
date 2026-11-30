-- صلاحيات ما تحتاجها الواجهات أبدًا (TRUNCATE يتجاوز RLS)
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
