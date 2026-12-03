// اللغات: عربي، إنجليزي، أردو. تنحفظ على الجهاز، واتجاه الصفحة يتبعها.
// تغيير اللغة يعيد تشغيل التطبيق عشان كل الشاشات تاخذ الاتجاه الجديد.
import 'expo-sqlite/localStorage/install';
import { Alert, DevSettings, I18nManager } from 'react-native';
import { reloadAppAsync } from 'expo';

export type Lang = 'ar' | 'en' | 'ur';
const KEY = 'landria-lang';

function stored(): Lang {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'ar' || v === 'en' || v === 'ur') return v;
  } catch {}
  return 'ar';
}

export const LANG: Lang = stored();
export const IS_RTL = LANG !== 'en';   // العربي والأردو من اليمين
export const LANGS: { key: Lang; label: string }[] = [
  { key: 'ar', label: 'العربية' },
  { key: 'en', label: 'English' },
  { key: 'ur', label: 'اردو' },
];

export async function setLang(l: Lang) {
  if (l === LANG) return;
  try { localStorage.setItem(KEY, l); } catch {}
  try { I18nManager.allowRTL(true); I18nManager.forceRTL(l !== 'en'); } catch {}
  // إعادة التشغيل عشان اللغة والاتجاه ينطبقون.
  // في Expo Go (وضع التطوير) DevSettings.reload هو الأكيد، وفي النسخة النهائية reloadAppAsync
  try {
    if (__DEV__) DevSettings.reload();
    else await reloadAppAsync();
  } catch {
    try { await reloadAppAsync(); } catch {}
  }
  // لو ما أعاد التشغيل لأي سبب، نقول له يسكّر التطبيق ويفتحه (بالثلاث لغات)
  setTimeout(() => {
    Alert.alert('↻', 'سكّر التطبيق وافتحه عشان تتغير اللغة.\nClose and reopen the app to change the language.\nزبان بدلنے کے لیے ایپ بند کر کے دوبارہ کھولیں۔');
  }, 2500);
}

type Entry = { ar: string; en: string; ur: string };
const S = {
  // عام
  cancel: { ar: 'إلغاء', en: 'Cancel', ur: 'منسوخ' },
  confirm: { ar: 'تأكيد', en: 'Confirm', ur: 'تصدیق' },
  close: { ar: 'إغلاق', en: 'Close', ur: 'بند کریں' },
  done: { ar: 'تم', en: 'Done', ur: 'ہو گیا' },
  laundry: { ar: 'المغسلة', en: 'Laundry', ur: 'لانڈری' },
  language: { ar: 'اللغة', en: 'Language', ur: 'زبان' },
  chooseLanguage: { ar: 'اختر اللغة', en: 'Choose language', ur: 'زبان منتخب کریں' },

  // الدخول
  appTag: { ar: 'تطبيق المناديب', en: 'Driver app', ur: 'ڈرائیور ایپ' },
  signIn: { ar: 'تسجيل الدخول', en: 'Sign in', ur: 'سائن اِن' },
  signInSub: { ar: 'ادخل بالحساب اللي أعطتك إياه المغسلة', en: 'Use the account your laundry gave you', ur: 'لانڈری کا دیا ہوا اکاؤنٹ استعمال کریں' },
  username: { ar: 'اسم المستخدم', en: 'Username', ur: 'یوزر نیم' },
  password: { ar: 'كلمة المرور', en: 'Password', ur: 'پاس ورڈ' },
  loginBtn: { ar: 'دخول', en: 'Sign in', ur: 'داخل ہوں' },
  forgot: { ar: 'نسيت كلمة المرور؟ اطلب من المغسلة كلمة جديدة.', en: 'Forgot your password? Ask your laundry for a new one.', ur: 'پاس ورڈ بھول گئے؟ لانڈری سے نیا پاس ورڈ مانگیں۔' },
  fillLogin: { ar: 'اكتب اسم المستخدم وكلمة المرور', en: 'Enter your username and password', ur: 'یوزر نیم اور پاس ورڈ لکھیں' },
  showPassword: { ar: 'إظهار كلمة المرور', en: 'Show password', ur: 'پاس ورڈ دکھائیں' },
  hidePassword: { ar: 'إخفاء كلمة المرور', en: 'Hide password', ur: 'پاس ورڈ چھپائیں' },
  badUsername: { ar: 'اسم المستخدم حروف إنجليزية صغيرة وأرقام', en: 'Username is lowercase English letters and numbers', ur: 'یوزر نیم چھوٹے انگریزی حروف اور نمبر ہوتا ہے' },
  onlyDrivers: { ar: 'هذا التطبيق للمناديب بس. العملاء يطلبون من تطبيق لاندريا.', en: 'This app is for drivers only. Laundries and hotels use the website.', ur: 'یہ ایپ صرف ڈرائیوروں کے لیے ہے۔ صارفین لاندریا ایپ استعمال کریں۔' },
  suspended: { ar: 'حسابك موقوف. تواصل مع المغسلة.', en: 'Your account is suspended. Contact your laundry.', ur: 'آپ کا اکاؤنٹ معطل ہے۔ لانڈری سے رابطہ کریں۔' },

  // الرئيسية
  hello: { ar: 'أهلاً {name}', en: 'Hi {name}', ur: 'خوش آمدید {name}' },
  online: { ar: 'متصل', en: 'Online', ur: 'آن لائن' },
  offline: { ar: 'غير متصل', en: 'Offline', ur: 'آف لائن' },
  tabNew: { ar: 'جديدة', en: 'New', ur: 'نئے' },
  tabActive: { ar: 'قيد التوصيل', en: 'In progress', ur: 'جاری' },
  hintNew: { ar: 'طلبات تنتظر مندوب. اقبل الطلب عشان يصير لك.', en: 'Orders waiting for a driver. Accept one to make it yours.', ur: 'یہ آرڈر ڈرائیور کے منتظر ہیں۔ قبول کریں تو آرڈر آپ کا ہو جائے گا۔' },
  hintActive: { ar: 'كمّل خطوات كل طلب بالترتيب.', en: 'Finish each order’s steps in order.', ur: 'ہر آرڈر کے مراحل ترتیب سے مکمل کریں۔' },
  emptyNew: { ar: 'ما فيه طلبات جديدة الحين', en: 'No new orders right now', ur: 'ابھی کوئی نیا آرڈر نہیں' },
  emptyNewHint: { ar: 'أول ما يجي طلب بيطلع هنا ويوصلك تنبيه.', en: 'New orders show up here and you’ll get an alert.', ur: 'نیا آرڈر یہاں نظر آئے گا اور آپ کو اطلاع ملے گی۔' },
  emptyActive: { ar: 'ما عندك طلبات قيد التوصيل', en: 'You have no orders in progress', ur: 'آپ کے پاس کوئی جاری آرڈر نہیں' },
  emptyActiveHint: { ar: 'اقبل طلب من «جديدة».', en: 'Accept an order from “New”.', ur: '“نئے” سے کوئی آرڈر قبول کریں۔' },
  offEmpty: { ar: 'أنت غير متصل', en: 'You’re offline', ur: 'آپ آف لائن ہیں' },
  offEmptyHint: { ar: 'شغّل «متصل» من فوق عشان توصلك الطلبات الجديدة.', en: 'Switch to “Online” at the top to get new orders.', ur: 'نئے آرڈر لینے کے لیے اوپر “آن لائن” کریں۔' },
  noNetwork: { ar: 'ما فيه شبكة. اللي تسويه ينحفظ ويترسل لما ترجع الشبكة.', en: 'No connection. What you do is saved and sent when you’re back online.', ur: 'انٹرنیٹ نہیں۔ آپ کا کام محفوظ ہے اور نیٹ آنے پر بھیج دیا جائے گا۔' },
  acceptFail: { ar: 'ما قدرنا نقبل الطلب', en: 'Couldn’t accept the order', ur: 'آرڈر قبول نہیں ہو سکا' },
  statusFail: { ar: 'ما تغيّرت حالتك', en: 'Couldn’t change your status', ur: 'آپ کا اسٹیٹس تبدیل نہیں ہو سکا' },
  newOrderTitle: { ar: 'طلب جديد 🔔', en: 'New order 🔔', ur: 'نیا آرڈر 🔔' },
  newOrderBody: { ar: '{place} — افتح التطبيق واقبله', en: '{place} — open the app to accept it', ur: '{place} — قبول کرنے کے لیے ایپ کھولیں' },

  // البطاقة
  pickup: { ar: 'استلام', en: 'Pickup', ur: 'پک اپ' },
  drop: { ar: 'تسليم', en: 'Drop-off', ur: 'ڈراپ آف' },
  urgent: { ar: 'عاجل', en: 'Urgent', ur: 'فوری' },
  location: { ar: 'الموقع', en: 'Location', ur: 'لوکیشن' },
  call: { ar: 'اتصال', en: 'Call', ur: 'کال' },
  accept: { ar: 'قبول', en: 'Accept', ur: 'قبول کریں' },
  finishPickupQ: { ar: 'استلمت الطلبية؟', en: 'Picked up the order?', ur: 'آرڈر وصول کر لیا؟' },
  stepPhoto: { ar: 'صوّر الطلبية', en: 'Photograph the order', ur: 'آرڈر کی تصویر لیں' },
  finishPickup: { ar: 'تم الاستلام', en: 'Picked up', ur: 'وصول ہو گیا' },
  finishDrop: { ar: 'تم التسليم', en: 'Delivered', ur: 'حوالے کر دیا' },
  finishLocked: { ar: 'صوّر الطلبية أول عشان تأكد التسليم', en: 'Take a photo of the order first to confirm delivery', ur: 'ڈیلیوری کی تصدیق کے لیے پہلے آرڈر کی تصویر لیں' },
  pending: { ar: 'بانتظار الإرسال', en: 'Waiting to send', ur: 'بھیجنے کا انتظار' },
  pendingHint: { ar: 'انحفظ على الجوال، ويترسل تلقائيًا لما ترجع الشبكة.', en: 'Saved on the phone. It’s sent automatically when you’re back online.', ur: 'فون پر محفوظ ہے۔ نیٹ آتے ہی خود بخود بھیج دیا جائے گا۔' },
  scanProgress: { ar: '{a} من {b}', en: '{a} of {b}', ur: '{b} میں سے {a}' },
  release: { ar: 'إلغاء قبولي للطلب', en: 'Cancel my acceptance', ur: 'میری قبولیت منسوخ کریں' },
  releaseQ: { ar: 'تلغي قبولك؟', en: 'Cancel your acceptance?', ur: 'قبولیت منسوخ کریں؟' },
  releaseBody: { ar: 'الطلب يرجع للجديدة ويقدر ياخذه مندوب ثاني.', en: 'The order goes back to New and another driver can take it.', ur: 'آرڈر واپس “نئے” میں چلا جائے گا اور دوسرا ڈرائیور لے سکے گا۔' },
  actionFail: { ar: 'ما تمت العملية', en: 'That didn’t work', ur: 'کام مکمل نہیں ہوا' },
  sendFail: { ar: 'ما انرسل', en: 'Couldn’t send', ur: 'نہیں بھیجا جا سکا' },
  readySince: { ar: 'جاهز {ago}', en: 'Ready {ago}', ur: 'تیار {ago}' },
  mapFail: { ar: 'ما قدرنا نفتح الخرائط', en: 'Couldn’t open maps', ur: 'نقشہ نہیں کھل سکا' },

  // مواعيد الاستلام
  win_any: { ar: 'أي وقت', en: 'Any time', ur: 'کسی بھی وقت' },
  win_morning: { ar: 'الصباح 8–12', en: 'Morning 8–12', ur: 'صبح 8–12' },
  win_noon: { ar: 'الظهر 12–4', en: 'Noon 12–4', ur: 'دوپہر 12–4' },
  win_evening: { ar: 'المساء 4–10', en: 'Evening 4–10', ur: 'شام 4–10' },
  win_after_close: { ar: 'بعد الإغلاق', en: 'After closing', ur: 'بند ہونے کے بعد' },

  // المسح
  scanTitle: { ar: 'امسح باركود الأكياس', en: 'Scan bag barcodes', ur: 'بیگز کا بارکوڈ اسکین کریں' },
  scanHint: { ar: 'وجّه الكاميرا على باركود الكيس', en: 'Point the camera at the bag barcode', ur: 'کیمرہ بیگ کے بارکوڈ پر رکھیں' },
  scanWrong: { ar: 'هذا الباركود مو لهذا الطلب', en: 'This barcode isn’t for this order', ur: 'یہ بارکوڈ اس آرڈر کا نہیں' },
  scanWrongBody: { ar: 'تأكد إنك ماسك أكياس طلب #{id}.', en: 'Make sure these are the bags for order #{id}.', ur: 'یقینی بنائیں کہ یہ آرڈر #{id} کے بیگز ہیں۔' },
  scanNotOurs: { ar: 'هذا مو باركود من لاندريا', en: 'Not a Lundria barcode', ur: 'یہ لانڈریا کا بارکوڈ نہیں' },
  scanOk: { ar: 'تم المسح ✓', en: 'Scanned ✓', ur: 'اسکین ہو گیا ✓' },
  scanManual: { ar: 'ما اشتغل المسح؟ اكتب رقم الطلب', en: 'Scan not working? Type the order number', ur: 'اسکین نہیں ہو رہا؟ آرڈر نمبر لکھیں' },
  orderNumber: { ar: 'رقم الطلب', en: 'Order number', ur: 'آرڈر نمبر' },
  typeNumber: { ar: 'اكتب رقم الطلب', en: 'Type the order number', ur: 'آرڈر نمبر لکھیں' },
  numberMismatch: { ar: 'الرقم ما يطابق الطلب', en: 'That number doesn’t match this order', ur: 'نمبر اس آرڈر سے نہیں ملتا' },
  torchOn: { ar: 'تشغيل الكشاف', en: 'Turn on flashlight', ur: 'ٹارچ آن کریں' },
  torchOff: { ar: 'إطفاء الكشاف', en: 'Turn off flashlight', ur: 'ٹارچ بند کریں' },
  camAllowTitle: { ar: 'اسمح باستخدام الكاميرا', en: 'Allow camera access', ur: 'کیمرے کی اجازت دیں' },
  camAllowBody: { ar: 'نستخدم الكاميرا بس لتصوير الطلبية وقت التسليم.', en: 'We only use the camera to photograph the order at drop-off.', ur: 'کیمرہ صرف ڈیلیوری کے وقت آرڈر کی تصویر کے لیے ہے۔' },
  camAllowBtn: { ar: 'السماح بالكاميرا', en: 'Allow camera', ur: 'کیمرے کی اجازت دیں' },
  camBlockedTitle: { ar: 'الكاميرا مقفلة', en: 'Camera is blocked', ur: 'کیمرہ بند ہے' },
  camBlockedBody: { ar: 'فعّل الكاميرا للتطبيق من الإعدادات.', en: 'Turn on camera access for the app in Settings.', ur: 'سیٹنگز سے ایپ کے لیے کیمرہ آن کریں۔' },
  openSettings: { ar: 'فتح الإعدادات', en: 'Open Settings', ur: 'سیٹنگز کھولیں' },

  // التصوير
  photoTitle: { ar: 'صوّر الطلبية', en: 'Photograph the order', ur: 'آرڈر کی تصویر لیں' },
  photoHint: { ar: 'خلّ الطلبية كاملة تبان في الصورة', en: 'Make sure the whole order is in the photo', ur: 'پورا آرڈر تصویر میں نظر آئے' },
  takePhoto: { ar: 'التقاط الصورة', en: 'Take photo', ur: 'تصویر لیں' },
  retake: { ar: 'إعادة', en: 'Retake', ur: 'دوبارہ' },
  usePhoto: { ar: 'استخدام الصورة', en: 'Use photo', ur: 'یہ تصویر استعمال کریں' },
  photoFail: { ar: 'ما قدرنا نحفظ الصورة', en: 'Couldn’t save the photo', ur: 'تصویر محفوظ نہیں ہو سکی' },

  // تفاصيل الطلب
  orderTitle: { ar: 'طلب #{id}', en: 'Order #{id}', ur: 'آرڈر #{id}' },
  orderDetails: { ar: 'تفاصيل الطلب', en: 'Order details', ur: 'آرڈر کی تفصیل' },
  orderGone: { ar: 'الطلب ما عاد متاح', en: 'This order is no longer available', ur: 'یہ آرڈر اب دستیاب نہیں' },
  orderGoneHint: { ar: 'ممكن قبله مندوب ثاني أو انلغى.', en: 'Another driver may have taken it, or it was cancelled.', ur: 'شاید کسی اور ڈرائیور نے لے لیا یا منسوخ ہو گیا۔' },
  backToOrders: { ar: 'رجوع للطلبات', en: 'Back to orders', ur: 'آرڈرز پر واپس' },
  items: { ar: 'الغسيل', en: 'Items', ur: 'کپڑے' },
  totalPieces: { ar: 'إجمالي القطع', en: 'Total pieces', ur: 'کل پیس' },
  orderNote: { ar: 'ملاحظة الطلب', en: 'Order note', ur: 'آرڈر نوٹ' },
  timeline: { ar: 'المواعيد', en: 'Timeline', ur: 'اوقات' },
  t_requested: { ar: 'وقت الطلب', en: 'Requested', ur: 'آرڈر کا وقت' },
  t_window: { ar: 'وقت الاستلام المفضل', en: 'Preferred pickup', ur: 'پسندیدہ پک اپ' },
  t_pickupAccepted: { ar: 'قبول الاستلام', en: 'Pickup accepted', ur: 'پک اپ قبول' },
  t_collected: { ar: 'استلام الطلب من العميل', en: 'Picked up from customer', ur: 'صارف سے وصول' },
  t_returnAccepted: { ar: 'قبول التوصيل', en: 'Delivery accepted', ur: 'ڈیلیوری قبول' },
  t_delivered: { ar: 'تسليم الطلب للعميل', en: 'Delivered to customer', ur: 'صارف کو حوالے' },
  today: { ar: 'اليوم', en: 'Today', ur: 'آج' },
  am: { ar: 'ص', en: 'AM', ur: 'صبح' },
  pm: { ar: 'م', en: 'PM', ur: 'شام' },
  now: { ar: 'الحين', en: 'just now', ur: 'ابھی' },

  // حسابي
  account: { ar: 'حسابي', en: 'My account', ur: 'میرا اکاؤنٹ' },
  roleDriver: { ar: 'مندوب توصيل', en: 'Delivery driver', ur: 'ڈیلیوری ڈرائیور' },
  myInfo: { ar: 'معلوماتي', en: 'My info', ur: 'میری معلومات' },
  phone: { ar: 'رقم الجوال', en: 'Phone', ur: 'موبائل نمبر' },
  editInfoNote: { ar: 'لتعديل بياناتك تواصل مع المغسلة.', en: 'To change your details, contact your laundry.', ur: 'معلومات بدلنے کے لیے لانڈری سے رابطہ کریں۔' },
  security: { ar: 'الأمان', en: 'Security', ur: 'سیکیورٹی' },
  changePassword: { ar: 'تغيير كلمة المرور', en: 'Change password', ur: 'پاس ورڈ تبدیل کریں' },
  logout: { ar: 'تسجيل الخروج', en: 'Sign out', ur: 'سائن آؤٹ' },
  logoutQ: { ar: 'تسجيل الخروج؟', en: 'Sign out?', ur: 'سائن آؤٹ کریں؟' },
  logoutBody: { ar: 'بتحتاج تدخل اسم المستخدم وكلمة المرور مرة ثانية.', en: 'You’ll need your username and password to sign in again.', ur: 'دوبارہ داخل ہونے کے لیے یوزر نیم اور پاس ورڈ چاہیے ہوگا۔' },
  version: { ar: 'لاندريا للمناديب · الإصدار {v}', en: 'Lundria Driver · version {v}', ur: 'لانڈریا ڈرائیور · ورژن {v}' },

  // تغيير كلمة المرور
  currentPassword: { ar: 'كلمة المرور الحالية', en: 'Current password', ur: 'موجودہ پاس ورڈ' },
  newPassword: { ar: 'كلمة المرور الجديدة', en: 'New password', ur: 'نیا پاس ورڈ' },
  confirmPassword: { ar: 'تأكيد كلمة المرور الجديدة', en: 'Confirm new password', ur: 'نئے پاس ورڈ کی تصدیق' },
  passwordRule: { ar: '{n} أحرف أو أكثر، والأفضل فيها حروف وأرقام.', en: '{n}+ characters, ideally letters and numbers.', ur: 'کم از کم {n} حروف، بہتر ہے حروف اور نمبر دونوں ہوں۔' },
  passwordMismatch: { ar: 'ما تطابق كلمة المرور الجديدة', en: 'Doesn’t match the new password', ur: 'نئے پاس ورڈ سے نہیں ملتا' },
  savePassword: { ar: 'حفظ كلمة المرور', en: 'Save password', ur: 'پاس ورڈ محفوظ کریں' },
  fillAll: { ar: 'عبّ كل الحقول', en: 'Fill in all fields', ur: 'تمام خانے بھریں' },
  passwordShort: { ar: 'كلمة المرور الجديدة لازم تكون {n} أحرف أو أكثر', en: 'The new password must be at least {n} characters', ur: 'نیا پاس ورڈ کم از کم {n} حروف کا ہو' },
  passwordChanged: { ar: 'تم تغيير كلمة المرور ✓', en: 'Password changed ✓', ur: 'پاس ورڈ تبدیل ہو گیا ✓' },
  passwordChangedBody: { ar: 'استخدم كلمة المرور الجديدة في الدخول الجاي.', en: 'Use your new password next time you sign in.', ur: 'اگلی بار نیا پاس ورڈ استعمال کریں۔' },
  wrongCurrent: { ar: 'كلمة المرور الحالية غلط', en: 'Current password is wrong', ur: 'موجودہ پاس ورڈ غلط ہے' },
  samePassword: { ar: 'كلمة المرور الجديدة نفس الحالية. اختر وحدة ثانية.', en: 'The new password is the same as the current one.', ur: 'نیا پاس ورڈ موجودہ جیسا ہے۔ کوئی اور چنیں۔' },
  weakPassword: { ar: 'كلمة المرور ضعيفة. خلّها أطول وفيها حروف وأرقام.', en: 'Password is too weak. Make it longer, with letters and numbers.', ur: 'پاس ورڈ کمزور ہے۔ لمبا کریں اور حروف و نمبر شامل کریں۔' },
  sessionEnded: { ar: 'انتهت الجلسة. سجّل دخول من جديد.', en: 'Your session ended. Please sign in again.', ur: 'سیشن ختم ہو گیا۔ دوبارہ سائن اِن کریں۔' },

  // أخطاء الخادم
  e_login: { ar: 'اسم المستخدم أو كلمة المرور غير صحيحة', en: 'Wrong username or password', ur: 'یوزر نیم یا پاس ورڈ غلط ہے' },
  e_taken: { ar: 'سبقك مندوب ثاني وقبل هذا الطلب', en: 'Another driver already took this order', ur: 'یہ آرڈر کوئی اور ڈرائیور لے چکا ہے' },
  e_state: { ar: 'حالة الطلب تغيّرت. حدّثنا البيانات', en: 'The order changed. We refreshed it', ur: 'آرڈر کی حالت بدل گئی۔ معلومات تازہ کر دی گئی' },
  e_release: { ar: 'ما تقدر تلغي قبولك للطلب الحين', en: 'You can’t cancel your acceptance now', ur: 'آپ ابھی قبولیت منسوخ نہیں کر سکتے' },
  e_items: { ar: 'عدد القطع لازم يكون من 1 إلى 9999', en: 'Item count must be 1 to 9999', ur: 'پیس کی تعداد 1 سے 9999 ہو' },
  e_notAllowed: { ar: 'ما عندك صلاحية لهذا الإجراء', en: 'You’re not allowed to do this', ur: 'آپ کو اس کی اجازت نہیں' },
  e_notAvailable: { ar: 'أنت غير متصل. شغّل «متصل» عشان تقبل طلبات', en: 'You’re offline. Switch to Online to accept orders', ur: 'آپ آف لائن ہیں۔ آرڈر لینے کے لیے آن لائن کریں' },
  e_network: { ar: 'ما فيه اتصال بالنت. حاول مرة ثانية', en: 'No internet connection. Try again', ur: 'انٹرنیٹ کنکشن نہیں۔ دوبارہ کوشش کریں' },
  e_unknown: { ar: 'صار خطأ غير متوقع. حاول مرة ثانية', en: 'Something went wrong. Try again', ur: 'کچھ غلط ہو گیا۔ دوبارہ کوشش کریں' },
} satisfies Record<string, Entry>;

export type StrKey = keyof typeof S;

/** النص باللغة الحالية، مع تعويض {name} وغيره */
export function t(key: StrKey, vars?: Record<string, string | number>): string {
  let s = S[key][LANG];
  if (vars) for (const k in vars) s = s.split(`{${k}}`).join(String(vars[k]));
  return s;
}

// ── الأعداد: «كيس، كيسين، 3 أكياس، 11 كيس» وما يقابلها ─────────────────
type Forms = { ar: [string, string, string, string]; en: [string, string]; ur: [string, string] };
const COUNT = {
  bag: { ar: ['كيس', 'كيسين', 'أكياس', 'كيس'], en: ['bag', 'bags'], ur: ['بیگ', 'بیگ'] },
  order: { ar: ['طلب', 'طلبين', 'طلبات', 'طلب'], en: ['order', 'orders'], ur: ['آرڈر', 'آرڈر'] },
  minute: { ar: ['دقيقة', 'دقيقتين', 'دقائق', 'دقيقة'], en: ['minute', 'minutes'], ur: ['منٹ', 'منٹ'] },
  hour: { ar: ['ساعة', 'ساعتين', 'ساعات', 'ساعة'], en: ['hour', 'hours'], ur: ['گھنٹہ', 'گھنٹے'] },
  day: { ar: ['يوم', 'يومين', 'أيام', 'يوم'], en: ['day', 'days'], ur: ['دن', 'دن'] },
} satisfies Record<string, Forms>;

export function count(kind: keyof typeof COUNT, n: number): string {
  const f = COUNT[kind];
  if (LANG === 'ar') {
    const [one, two, few, many] = f.ar;
    if (n === 1) return kind === 'order' || kind === 'bag' ? `${one} واحد` : one;   // «كيس واحد»، «قبل دقيقة»
    if (n === 2) return two;
    return `${n} ${n <= 10 ? few : many}`;
  }
  const [one, other] = LANG === 'en' ? f.en : f.ur;
  return `${n} ${n === 1 ? one : other}`;
}

/** «اليوم: 6 طلبات مكتملة» */
export function todayDone(n: number): string {
  if (LANG === 'en') return `Today: ${count('order', n)} completed`;
  if (LANG === 'ur') return `آج: ${n} آرڈر مکمل`;
  if (n === 0) return 'اليوم: ما فيه طلبات مكتملة';
  return `اليوم: ${count('order', n)} ${n === 1 || n > 10 ? 'مكتمل' : n === 2 ? 'مكتملين' : 'مكتملة'}`;
}

/** «قبل 5 دقائق» */
export function ago(n: number, unit: 'minute' | 'hour' | 'day'): string {
  const c = count(unit, n);
  if (LANG === 'en') return `${c} ago`;
  if (LANG === 'ur') return `${c} پہلے`;
  return `قبل ${c}`;
}
