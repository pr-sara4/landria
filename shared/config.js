// إعدادات الاتصال بقاعدة البيانات (Supabase)
// المفتاح هنا "publishable" — مصمم يكون عام في المتصفح، والحماية من صلاحيات قاعدة البيانات (RLS)
window.LAUNDRIA_CONFIG = {
  url: 'https://zktdfjklyemsddarjsxl.supabase.co',
  key: 'sb_publishable_Qm8KGWjqlQvph8yh_-w7JQ_0ZeGEZY6',
  // روابط التسجيل اللي ترسلها لوحة الإدارة للمغاسل والمنشآت (روابط خاصة، تنحط لما تجهز).
  // فاضي = زر «رابط التسجيل» ما يطلع. صفحة التسجيل تفتح على طول لو الرابط فيه ?signup
  signupLinks: { laundry: 'https://partner.lundria.com/laundry/?signup', facility: 'https://business.lundria.com/facility/?signup' },
  // عنوان كل بوابة (كل واحدة على دومينها)
  portals: {
    laundry: 'https://partner.lundria.com/laundry/',
    facility: 'https://business.lundria.com/facility/',
    staff: 'https://survey.lundria.com/researcher/',
  },
};
