'use strict';
/* =====================================================
   الواجهة الإنجليزية (احتياط) لبوابة المنشآت
   العربي هو الأصل. لو المستخدم اختار English: نترجم النصوص الظاهرة في الصفحة
   (القاموس تحت + أنماط للنصوص اللي فيها أرقام)، والصفحة تصير من اليسار لليمين.
   تشتغل بس في الصفحات اللي عليها <html data-i18n="1">
   ===================================================== */

// مفتاح اللغة المحفوظة (نفس الاسم القديم عشان اختيار المستخدمين يبقى)
const LANG_KEY = 'landria-lang';
const LANGS = {
  ar: { name: 'العربية', dir: 'rtl' },
  en: { name: 'English', dir: 'ltr' },
  ur: { name: 'اردو',    dir: 'rtl' },
};
const UI_LANG = (() => {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    return document.documentElement.dataset.i18n === '1' && LANGS[saved] ? saved : 'ar';
  } catch { return 'ar'; }
})();
const UI_EN = UI_LANG === 'en';   // common.js يعتمد عليه، لا ينحذف
document.documentElement.lang = UI_LANG;
document.documentElement.dir = LANGS[UI_LANG].dir;

function setLang(lang) {
  try { localStorage.setItem(LANG_KEY, lang); } catch { /* */ }
  location.reload();
}

const AR_EN = {
  // ---- عام ----
  'لندريا': 'Lundria', 'لندريا · المنشآت': 'Lundria · Facilities',
  'بوابة الأعمال': 'Business portal', 'بوابة الأعمال للمنشآت': 'Business portal for facilities', 'حساب أعمال': 'Business account', 'حساب أعمال –': 'Business account –',
  'حساب الفرع': 'Branch account', 'حساب فرع': 'Branch account', 'حساب فرع –': 'Branch account –', 'الحساب الرئيسي': 'Main account',
  'مرحباً،': 'Welcome,', 'أهلًا فيكم في لندريا': 'Welcome to Lundria', 'التنقل': 'Navigation', 'خروج': 'Log out',
  'إغلاق': 'Close', 'إلغاء': 'Cancel', 'تأكيد': 'Confirm', 'رجوع': 'Back', 'تم': 'Done', 'تعديل': 'Edit', 'نسخ': 'Copy', 'عرض': 'View',
  'تفاصيل': 'Details', 'التفاصيل': 'Details', 'الإجراءات': 'Actions', 'اختياري': 'Optional', '(اختياري)': '(optional)', 'الكل': 'All',
  'جاري التحميل…': 'Loading…', 'متصل': 'Online', 'غير متصل': 'Offline', 'تم النسخ ✓': 'Copied ✓', 'آخر تحديث:': 'Last update:',
  'نشط': 'Active', 'موقوف': 'Inactive', 'تفعيل': 'Activate', 'إيقاف': 'Deactivate', 'فيه': 'There are', 'الحين': 'now', 'الرياض': 'Riyadh',
  'عبّوا الخانات المطلوبة': 'Please fill in the required fields', 'تحتاج تعديل، موضحة باللون الأحمر.': 'need fixing, marked in red.',
  'خانة وحدة': '1 field', 'خانتين': '2 fields', 'خانات': 'fields', 'خانة': 'field',
  'صور': 'Photos', 'ر.س': 'SAR',

  // ---- القائمة ----
  'الرئيسية': 'Home', 'سجل الطلبات': 'Order history', 'طلب جديد': 'New order', 'الفواتير': 'Invoices', 'معلومات المنشأة': 'Facility info',
  'إدارة الفروع': 'Branches', 'حسابات': 'Accounts', 'الفرع المعروض': 'Branch shown', 'كل الفروع': 'All branches',

  // ---- الأشهر والأيام ----
  'يناير': 'January', 'فبراير': 'February', 'مارس': 'March', 'أبريل': 'April', 'مايو': 'May', 'يونيو': 'June', 'يوليو': 'July',
  'أغسطس': 'August', 'سبتمبر': 'September', 'أكتوبر': 'October', 'نوفمبر': 'November', 'ديسمبر': 'December',
  'الأحد': 'Sunday', 'الاثنين': 'Monday', 'الثلاثاء': 'Tuesday', 'الأربعاء': 'Wednesday', 'الخميس': 'Thursday', 'الجمعة': 'Friday', 'السبت': 'Saturday',
  'أحد': 'Sun', 'اثنين': 'Mon', 'ثلاثاء': 'Tue', 'أربعاء': 'Wed', 'خميس': 'Thu', 'جمعة': 'Fri', 'سبت': 'Sat',

  // ---- الرئيسية ----
  'إجمالي الطلبات': 'Total orders', 'الجارية': 'In progress', 'الجارية:': 'In progress:', 'المكتملة': 'Completed', 'الملغية': 'Cancelled',
  'المستحق عليكم': 'Amount due', 'طلبات غير مسددة': 'Unpaid orders', 'مستعجلة جارية': 'Urgent in progress', 'أحدث الطلبات': 'Latest orders',
  'عرض جميع الطلبات ‹': 'View all orders ›', 'عرض الطلبات': 'View orders', 'إنشاء طلب غسيل جديد': 'Create a new laundry order',
  'ما عندكم طلبات بعد': 'No orders yet', 'لما يصير عندكم غسيل، اضغطوا «إنشاء طلب غسيل جديد».': 'When you have laundry, press “Create a new laundry order”.',
  'ما فيه طلبات هنا': 'No orders here', 'عندكم طلب بانتظار مندوب': 'You have an order waiting for a driver',
  'ما زال بانتظار مندوب. تبون ترسلون طلب ثاني منفصل؟': 'is still waiting for a driver. Send another separate order?',
  'أرسلوا طلب ثاني': 'Send another order', 'قبل ما تبدأون الطلب، كمّلوا بيانات المنشأة كاملة وأضيفوا فرع واحد على الأقل.': 'Before ordering, complete all facility details and add at least one branch.',
  'اكتملت بياناتكم، تقدرون تطلبون الحين ✓': 'Your details are complete. You can order now ✓',
  'كمّلوا بيانات المنشأة أول من «معلومات المنشأة»': 'Complete your facility details first in “Facility info”',

  // ---- الطلبات ----
  'الطلب': 'Order', 'الطلب #': 'Order #', 'رقم الطلب': 'Order no.', 'الطلبات': 'Orders', 'طلبات': 'orders', 'طلبه': 'Ordered by', 'طلب واحد': '1 order', 'طلبين': '2 orders', 'طلبًا': 'orders', 'ما فيه طلبات': 'No orders',
  'الحالة': 'Status', 'التاريخ': 'Date', 'تاريخ الطلب': 'Order date', 'تاريخ التسليم': 'Delivery date', 'الفرع': 'Branch', 'الفرع *': 'Branch *', 'الفروع': 'Branches',
  'المنشأة': 'Facility', 'القطع': 'Items', 'القطعة': 'Item', 'الصنف': 'Item', 'الأصناف': 'Items', 'العدد': 'Qty', 'الكمية': 'Quantity', 'المبلغ': 'Amount',
  'قطعة': 'pc', 'قطع': 'pcs', 'قطعة واحدة': '1 pc', 'قطعتين': '2 pcs', '0 قطعة': '0 pcs', 'إجمالي القطع:': 'Total items:', '· عدد القطع:': '· Items:',
  'المندوب': 'Driver', 'اتصلوا بالمندوب': 'Call the driver', 'الاستلام': 'Pickup', 'التوصيل': 'Delivery', 'الغسيل': 'Laundry', 'ملاحظات': 'Notes',
  'مستعجل': 'Urgent', '(مستعجل)': '(urgent)', 'عادي': 'Normal', 'مستعجل (خلال': 'Urgent (within', 'ساعات)': 'hours)', 'نوع الخدمة': 'Service type',
  'يرجع خلال': 'Back within', 'ساعات أو أقل · سعره أعلى': 'hours or less · higher price', 'يرجع خلال 6 ساعات أو أقل · سعره أعلى': 'Back within 6 hours or less · higher price',
  'حسب جدول المغسلة المعتاد': 'On the usual laundry schedule', 'بانتظار التسعير': 'Pending pricing', 'بانتظار التسعير:': 'Pending pricing:',
  'المبالغ تظهر بعد ما تتحدد الأسعار من لندريا.': 'Amounts appear once Lundria sets the prices.',
  'بانتظار الاستلام': 'Awaiting pickup', 'قيد التوصيل': 'In delivery', 'مكتمل': 'Completed', 'ملغي': 'Cancelled', 'طلب منتهي': 'Finished order',
  'الطلب ملغي': 'The order is cancelled', 'بانتظار مندوب يقبل الطلب': 'Waiting for a driver to accept', 'أُرسل للمناديب': 'Sent to drivers',
  'في الطريق إليكم': 'is on the way to you', 'قبل الطلب': 'Accepted', 'المندوب استلم الغسيل وهو في الطريق للمغسلة': 'The driver picked up the laundry and is heading to the laundry facility',
  'استلمه': 'Picked up', 'الغسيل في المغسلة': 'The laundry is being washed', 'المرحلة الحالية:': 'Current stage:', 'الغسيل جاهز': 'The laundry is ready',
  'بانتظار مندوب يستلمه من المغسلة ويوصله لكم': 'Waiting for a driver to collect it and deliver it to you', 'بيستلمه من المغسلة ويوصله لكم': 'will collect it and deliver it to you',
  'في الطريق إليكم بالغسيل': 'is on the way to you with the laundry', 'طلع من المغسلة': 'Left the laundry', 'طلع من المغسلة وفي الطريق إليكم': 'Left the laundry and is on the way to you',
  'تم التسليم': 'Delivered', 'وصل المغسلة': 'Arrived at the laundry', 'مراحل الطلب': 'Order progress', 'وهو في الطريق': 'and is on the way',
  'قبل طلبكم #': 'accepted your order #', 'المندوب استلم الغسيل #': 'The driver picked up the laundry #', 'تم تسليم الطلب #': 'Order delivered #',
  'ما توفرت مغسلة قريبة تستقبله حاليًا ·': 'No nearby laundry could take it right now ·',
  'إلغاء الطلب': 'Cancel order', 'تم إلغاء الطلب #': 'Order cancelled #', 'اطلبوا نفس الطلب': 'Order the same again',
  'وقت الاستلام': 'Pickup time', 'وقت الاستلام:': 'Pickup:', 'وقت الاستلام المفضل': 'Preferred pickup time', 'متى يناسبكم يجي المندوب؟': 'When should the driver come?',
  'أي وقت': 'Any time', 'الصباح (8–12)': 'Morning (8–12)', 'الظهر (12–4)': 'Afternoon (12–4)', 'المساء (4–10)': 'Evening (4–10)', 'بعد الإغلاق': 'After closing',
  'المندوب يستلم من هذا الفرع.': 'The driver collects from this branch.',
  // طلب جديد
  'طلب غسيل جديد': 'New laundry order', 'اختاروا الفرع ونوع الخدمة، واكتبوا عدد كل صنف. الطلب يوصل لمناديب لندريا وأول واحد يقبل يجيكم.': 'Pick the branch and service type, and enter the count of each item. The order goes to Lundria drivers and the first to accept comes to you.',
  'أنواع القطع والكميات': 'Item types and quantities', 'حددوا عدد القطع من كل نوع:': 'Enter the number of pieces of each type:', 'تقدرون تكتبون العدد مباشرة': 'You can type the number directly',
  'ما فيه أنواع قطع بعد.': 'No item types yet.', 'أضيفوا فرع أول من «إدارة الفروع».': 'Add a branch first in “Branches”.', 'كل فروعكم موقوفة. فعّلوا فرع من «إدارة الفروع» عشان تطلبون.': 'All your branches are inactive. Activate a branch in “Branches” to order.',
  'مثال: الغسيل عند مكتب الاستقبال، الدخول من البوابة الخلفية': 'e.g. the laundry is at reception, enter from the back gate',
  'إرسال الطلب للمندوبين': 'Send the order to drivers', 'تم إرسال الطلب #': 'Order sent #', 'للمندوبين ✓': 'to drivers ✓',
  'اكتبوا عدد القطع لنوع واحد على الأقل': 'Enter a quantity for at least one item type', 'عدد القطع لازم يكون من 1 إلى 9999': 'Quantity must be between 1 and 9999',
  // البلاغات
  'بلّغ عن نقص أو تلف': 'Report missing or damaged items', 'بلاغ عن الطلب #': 'Report on order #', 'وش المشكلة؟': 'What is the problem?',
  'وضّحوا المشكلة، وتوصل للمغسلة وفريق لندريا.': 'Describe the problem; it goes to the laundry and the Lundria team.', 'مثال: ناقص شرشفين من الطلب': 'e.g. two sheets are missing from the order',
  'اختياري، حتى 3 صور': 'Optional, up to 3 photos', 'البلاغات': 'Reports', 'نقص قطع': 'Missing items', 'تلف قطعة': 'Damaged item', 'بقع ما راحت': 'Stains not removed', 'مشكلة ثانية': 'Other problem',
  'قيد المراجعة': 'Under review', 'انحلّت': 'Resolved', 'تم الحل': 'Resolved',
  'أرسلوا البلاغ': 'Send report', 'تم إرسال البلاغ ✓': 'Report sent ✓', 'حفظ': 'Save',
  'تم حل البلاغ': 'Report resolved', 'وش الحل؟ يوصل للمنشأة مع البلاغ.': 'What was the fix? The facility will see it with the report.', 'تسجيل الحل': 'Save the fix',
  'مثال: رجّعنا الشرشفين، أو خصم على الفاتورة': 'e.g. we returned the two sheets, or a discount on the invoice', 'تم تسجيل الحل ✓': 'Fix saved ✓',
  'إرسال البلاغات مو متاح الحين. حاولوا بعد شوي، أو تواصلوا مع لندريا': 'Reports are not available right now. Try again shortly or contact Lundria',

  // ---- الفواتير ----
  'الفواتير الشهرية': 'Monthly invoices', 'فاتورة لكل شهر، فيها الطلبات اللي انسلمت لكم خلال الشهر.': 'One invoice per month, covering the orders delivered to you that month.',
  'جميع الفواتير المستحقة': 'All outstanding invoices', 'الفاتورة تطلع لما ينسلم لكم أول طلب.': 'Your invoice appears once your first order is delivered.', 'ما فيه فواتير بعد': 'No invoices yet',
  'الشهر': 'Month', 'الفترة': 'Period', 'عدد الطلبات': 'Orders', 'عدد الطلبات:': 'Orders:', 'مسددة': 'Paid', 'غير مسددة': 'Unpaid', 'الفواتير ‹': 'Invoices ›',
  'فاتورة': 'Invoice', 'فاتورة ضريبية': 'Tax invoice', 'فاتورة إلى': 'Bill to', 'من': 'From', 'البائع': 'Seller', 'رقم الفاتورة': 'Invoice no.', 'تاريخ الإصدار': 'Issue date',
  'المجموع قبل الضريبة': 'Subtotal before VAT', 'ضريبة القيمة المضافة (15%)': 'VAT (15%)', 'الإجمالي المستحق': 'Total due', 'رمز الفاتورة الضريبية': 'Tax invoice QR code',
  'طباعة / حفظ PDF': 'Print / Save PDF', 'شكرًا لتعاملكم مع لندريا': 'Thank you for choosing Lundria', 'طلبات الغسيل': 'Laundry orders',

  // ---- المنشأة والفروع ----
  'بيانات منشأتكم. ما يشوفها غيركم.': 'Your facility details. Only you can see them.', 'نوع المنشأة': 'Facility type', 'نوع المنشأة *': 'Facility type *', 'وش نوع منشأتكم؟ *': 'What type is your facility? *',
  'اختاروا نوع المنشأة': 'Choose the facility type', 'اكتبوا نوع المنشأة': 'Enter the facility type', 'مثال: مستشفى، صالون، نادي رياضي': 'e.g. hospital, salon, gym', 'وصف إضافي': 'Extra description',
  'فندق': 'Hotel', 'شقق مفروشة': 'Furnished apartments', 'مطعم': 'Restaurant', 'مستشفى / عيادة': 'Hospital / clinic', 'صالون / سبا': 'Salon / spa', 'نادي رياضي': 'Gym', 'أخرى': 'Other', 'مغسلة': 'Laundry', 'منشأة': 'Facility',
  'اسم العلامة التجارية': 'Brand name', 'العلامة التجارية': 'Brand', 'اسم السجل التجاري': 'Commercial registration name', 'كما هي في السجل التجاري.': 'As shown on the commercial registration.',
  'رقم السجل التجاري': 'CR number', 'الرقم الضريبي': 'VAT number', '10 أرقام': '10 digits', '15 رقم': '15 digits', '4 أرقام': '4 digits', '5 أرقام': '5 digits', 'اختياري، 4 أرقام': 'Optional, 4 digits',
  '. بيانات المنشأة': '. Facility details', '. بيانات التواصل': '. Contact details', '3. الفرع': '3. Branch', '4. بيانات الدخول': '4. Login details',
  'المدير المفوض': 'Authorized manager', 'الشخص المسؤول': 'Responsible person', 'المدير المفوض والشخص المسؤول عن الطلبات.': 'The authorized manager and the person responsible for orders.',
  'المسمى الوظيفي': 'Job title', 'مثال: مدير العمليات': 'e.g. Operations manager', 'الاسم': 'Name', 'الإيميل': 'Email', 'الجوال': 'Mobile', 'رقم الجوال': 'Mobile number', 'العنوان': 'Address',
  'حفظ البيانات': 'Save details', 'تم حفظ بيانات المنشأة ✓': 'Facility details saved ✓',
  'كل فرع بموقعه على الخريطة، عشان يعرف المندوب وين يروح.': 'Each branch with its location on the map, so the driver knows where to go.',
  'ما عندكم فروع بعد. أضيفوا فرع (موقعه على الخريطة) عشان يعرف المندوب وين يروح.': 'No branches yet. Add a branch (with its map location) so the driver knows where to go.',
  'إضافة فرع': 'Add branch', 'تعديل الفرع': 'Edit branch', 'حفظ الفرع': 'Save branch', 'تم حفظ الفرع ✓': 'Branch saved ✓', 'اسم الفرع': 'Branch name', 'مثال: الفرع الرئيسي': 'e.g. Main branch',
  'مدير الفرع': 'Branch manager', 'مدير الفرع:': 'Branch manager:', 'اسم مدير الفرع': 'Branch manager name', 'جوال مدير الفرع': 'Branch manager mobile', 'ما تحدد مدير الفرع': 'No branch manager set',
  'الفروع النشطة': 'Active branches', 'الفروع غير النشطة': 'Inactive branches', 'ما فيه فروع نشطة': 'No active branches', 'إيقاف الفرع': 'Deactivate branch', 'إيقاف «': 'Deactivate “',
  '»؟ ما ينحذف، بس ينزل للفروع غير النشطة: ما ينطلب منه وحساباته ما تدخل، وتقدرون ترجعون تفعّلونه.': '”? It is not deleted, only moved to inactive branches: no orders, its accounts cannot log in, and you can reactivate it.',
  'الفرع الموقوف ما ينطلب منه وما يدخل عليه حساباته. تقدرون ترجعون تفعّلونه متى ما تبون.': 'An inactive branch cannot order and its accounts cannot log in. You can reactivate it any time.',
  'تم إيقاف': 'Deactivated', 'تم تفعيل': 'Activated', 'تمت إضافة': 'Added',
  'الموقع على الخريطة *': 'Location on the map *', 'حددوا موقع الفرع على الخريطة': 'Set the branch location on the map',
  'حددوا موقع الفرع على الخريطة، وخانات العنوان تتعبى تلقائيًا. راجعوها وكمّلوا الناقص.': 'Set the branch location on the map and the address fields fill in automatically. Review them and complete anything missing.',
  'حددوا موقع الفرع على الخريطة، وخانات العنوان تتعبى تلقائيًا. عشان يعرف المندوب وين يروح.': 'Set the branch location on the map and the address fields fill in automatically, so the driver knows where to go.',
  'اضغطوا على مكان الفرع، أو اسحبوا الدبوس. العنوان يتعبى تلقائيًا': 'Tap the branch location or drag the pin. The address fills in automatically',
  'موقعي الحالي': 'My location', 'عرض على الخريطة': 'View on map', 'ما تحدد الموقع بعد': 'Location not set yet', 'ما تحدد الموقع بعد. اضغطوا على الخريطة.': 'Location not set yet. Tap the map.', 'تم تحديد الموقع (': 'Location set (',
  '· جاري تعبئة العنوان…': '· Filling in the address…', '· تعبّت خانات العنوان، راجعوها وكمّلوا الناقص': '· Address filled in; review it and complete anything missing', '· ما قدرنا نجيب العنوان، اكتبوه بأنفسكم': '· Could not get the address; please type it',
  'المتصفح ما يدعم تحديد الموقع': 'Your browser does not support location', 'ما قدرنا نحدد موقعكم. حددوه على الخريطة بأنفسكم.': 'Could not find your location. Set it on the map yourself.',
  'موقعكم الحالي برا الرياض. حددوا موقع الفرع على الخريطة.': 'Your current location is outside Riyadh. Set the branch location on the map.', 'الموقع لازم يكون داخل الرياض': 'The location must be inside Riyadh',
  'تعذّر تحميل الخريطة. تأكدوا من الإنترنت وحاولوا مرة ثانية.': 'Could not load the map. Check your internet and try again.',
  'الحي': 'District', 'حي': 'District', 'الشارع': 'Street', 'رقم المبنى': 'Building no.', 'الرمز البريدي': 'Postal code', 'الرقم الإضافي': 'Additional no.', 'المدينة': 'City', 'مبنى': 'Building', '· مبنى': '· Building',
  'تتعبى من الخريطة': 'Filled from the map', 'مثال: المدخل الخلفي، بجانب الصيدلية': 'e.g. back entrance, next to the pharmacy', 'الحي ناقص': 'District missing',
  'الطلبات تروح لأقرب فرع مغسلة لموقع المنشأة. تقدرون تضيفون فروع ثانية بعدين.': 'Orders go to the laundry branch nearest your facility. You can add more branches later.',
  'المندوب يستلم الغسيل من هذا الفرع. تقدرون تضيفون فروع ثانية بعدين.': 'The driver collects laundry from this branch. You can add more branches later.',
  // حسابات الفروع
  'حسابات الفرع': 'Branch accounts', 'إضافة حساب للفرع': 'Add a branch account', 'إضافة حساب جديد': 'Add a new account', 'إضافة الحساب': 'Add account',
  'الحسابات هذي تدخل على الفرع بس: تطلب له، وتشوف طلباته وفواتيره. ما تقدر تعدّل بيانات المنشأة أو الفروع.': 'These accounts only access the branch: they order for it and see its orders and invoices. They cannot edit facility or branch details.',
  'ما فيه حسابات لهذا الفرع بعد. اضغطوا «إضافة حساب جديد».': 'No accounts for this branch yet. Press “Add a new account”.',
  'الصلاحيات': 'Permissions', 'الصلاحيات *': 'Permissions *', 'وش يقدر يشوف ويسوي هذا الحساب': 'What this account can see and do', 'اضغطوا لتشغيل أو إيقاف الصلاحية': 'Tap to turn the permission on or off',
  'يرسل طلبات ويلغيها': 'Sends and cancels orders', 'يشوف الطلبات ويتابعها': 'Sees and follows orders', 'يشوف الفواتير والمستحق': 'Sees invoices and amounts due',
  'اختاروا صلاحية وحدة على الأقل': 'Choose at least one permission', 'لازم يبقى للحساب صلاحية وحدة على الأقل': 'The account must keep at least one permission', 'تم تعديل الصلاحيات ✓': 'Permissions updated ✓',
  'إيقاف الحساب': 'Deactivate account', 'إيقاف حساب': 'Deactivate account', 'تفعيل الحساب': 'Activate account', 'تم إيقاف حساب': 'Deactivated account', 'تم تفعيل حساب': 'Activated account',
  '؟ ما يقدر يدخل لين تفعّلونه.': '? It cannot log in until you reactivate it.', '؟ القديمة ما تشتغل بعدها.': '? The old one stops working.',
  'كلمة مرور جديدة': 'New password', 'سوّ كلمة مرور جديدة': 'Create a new password', 'كلمة المرور الجديدة لحساب': 'New password for account', 'نسوي كلمة مرور جديدة لحساب': 'Create a new password for account',
  'توليد': 'Generate', 'لاستعادة كلمة المرور': 'to recover the password',
  'اكتبوا الاسم': 'Enter the name', 'اكتبوا الإيميل': 'Enter the email', 'الإيميل غير صحيح': 'Invalid email',

  // ---- الدخول وإنشاء الحساب ----
  'دخول': 'Log in', 'اسم المستخدم': 'Username', 'كلمة المرور': 'Password', 'كلمة المرور *': 'Password *', 'تأكيد كلمة المرور': 'Confirm password',
  'إنجليزي صغير وأرقام': 'lowercase English and numbers', 'حروف إنجليزية صغيرة وأرقام، من 3 إلى 32': 'Lowercase English letters and numbers, 3 to 32',
  '8 أحرف على الأقل': 'At least 8 characters', 'إظهار كلمة المرور': 'Show password', 'إخفاء كلمة المرور': 'Hide password', 'حفظ كلمة المرور': 'Save password',
  'جاري الدخول…': 'Logging in…', 'تدخلون فيها كل مرة.': 'you will use every time.',
  'ما عندكم حساب؟': 'No account?', 'إنشاء حساب جديد': 'Create a new account', 'عندكم حساب؟ تسجيل الدخول': 'Have an account? Log in', 'إنشاء الحساب': 'Create account', 'تم إنشاء الحساب ✓': 'Account created ✓',
  'إنشاء حساب منشأة في لندريا': 'Create a facility account in Lundria', 'إنشاء حساب مغسلة في لندريا': 'Create a laundry account in Lundria',
  'عبّوا بيانات منشأتكم كاملة، وأول فرع، وبيانات الدخول. بعدها تقدرون تطلبون على طول.': 'Fill in your full facility details, the first branch and the login details. Then you can order right away.',
  'الحساب تنشئه لكم المغسلة.': 'Your account is created by the laundry.',
  'نسيت كلمة المرور؟': 'Forgot password?', 'نسيت كلمة المرور': 'Forgot password', 'اكتبوا اسم المستخدم، ونرسل رمز لإيميلكم المسجّل في الحساب.': 'Enter your username and we will send a code to the email on the account.',
  'أرسلوا الرمز': 'Send code', 'الرمز': 'Code', 'اكتبوا الرمز': 'Enter the code', 'أرسلنا رمز من 6 أرقام إلى': 'We sent a 6-digit code to', '. صالح 15 دقيقة.': '. Valid for 15 minutes.',
  'ما وصلني الرمز؟ أرسله مرة ثانية': "Didn't get the code? Send it again", 'كلمة المرور الجديدة': 'New password', 'رجوع لتسجيل الدخول': 'Back to log in',
  'تم تغيير كلمة المرور، سجّلوا دخولكم ✓': 'Password changed. Please log in ✓', 'اختاروا كلمة مرور جديدة غير المؤقتة': 'Choose a new password other than the temporary one',
  'اكتبوا اسم المستخدم': 'Enter your username', 'اكتبوا كلمة المرور': 'Enter your password',
  'اكتبوا اسم العلامة التجارية': 'Enter the brand name', 'اكتبوا اسم السجل التجاري': 'Enter the CR name', 'اكتبوا رقم السجل التجاري': 'Enter the CR number', 'اكتبوا الرقم الضريبي': 'Enter the VAT number',
  'اكتبوا المسمى الوظيفي': 'Enter the job title', 'اكتبوا رقم الجوال': 'Enter the mobile number', 'اكتبوا اسم الفرع': 'Enter the branch name', 'اكتبوا اسم مدير الفرع': "Enter the branch manager's name",
  'اكتبوا جوال مدير الفرع': "Enter the branch manager's mobile", 'اكتبوا الحي': 'Enter the district', 'اكتبوا الشارع': 'Enter the street', 'اكتبوا رقم المبنى': 'Enter the building number', 'اكتبوا الرمز البريدي': 'Enter the postal code',
  'رقم الجوال مثل 05xxxxxxxx': 'Mobile like 05xxxxxxxx', 'رقم السجل التجاري 10 أرقام': 'CR number is 10 digits', 'الرقم الضريبي 15 رقم، يبدأ وينتهي بـ 3': 'VAT number is 15 digits, starting and ending with 3',
  'رقم المبنى 4 أرقام': 'Building number is 4 digits', 'الرمز البريدي 5 أرقام': 'Postal code is 5 digits', 'الرقم الإضافي 4 أرقام': 'Additional number is 4 digits', 'الرمز 6 أرقام': 'The code is 6 digits',
  'التاريخ غير صحيح': 'Invalid date',

  // ---- الأخطاء ----
  'اسم المستخدم أو كلمة المرور غير صحيحة': 'Wrong username or password', 'اسم المستخدم مأخوذ، اختاروا اسم ثاني': 'Username taken, choose another',
  'اسم المستخدم: حروف إنجليزية صغيرة وأرقام فقط، من 3 إلى 32': 'Username: lowercase English letters and numbers only, 3 to 32',
  'كلمة المرور لازم تكون 8 أحرف على الأقل': 'Password must be at least 8 characters', 'هذا الحساب موقوف. تواصلوا مع المغسلة': 'This account is deactivated. Contact the laundry',
  'انتهت الجلسة. سجّلوا دخولكم مرة ثانية.': 'Session expired. Please log in again.', 'ما عندكم صلاحية لهذا الإجراء': "You don't have permission for this action",
  'تعذّر الاتصال بالإنترنت. حاولوا مرة ثانية': 'Could not connect to the internet. Try again', 'صار خطأ غير متوقع. حاولوا مرة ثانية': 'Something went wrong. Try again',
  'الصفحة قديمة. حدّثوا الصفحة وحاولوا مرة ثانية': 'This page is outdated. Refresh and try again', 'الطلب تغيّر من جهاز ثاني. تم تحديث البيانات': 'The order changed on another device. Data refreshed',
  'حالة الطلب تغيّرت. تم تحديث البيانات': 'The order status changed. Data refreshed', 'ما يمكن إلغاء الطلب بعد ما استلمه المندوب': 'The order cannot be cancelled after the driver picked it up',
  'ما يمكن التراجع عن هذا الطلب الحين': 'This order cannot be undone now', 'سبقك مندوب ثاني وقبل هذا الطلب': 'Another driver already accepted this order',
  'ما فيه مغسلة متاحة الحين. حاولوا بعد شوي أو تواصلوا مع لندريا': 'No laundry is available right now. Try again shortly or contact Lundria',
  'عنوان الفرع خارج مناطق التغطية حاليًا. تواصلوا مع لندريا': 'The branch address is outside our coverage for now. Contact Lundria',
  'بيانات المنشأة ناقصة أو غير صحيحة. راجعوها وحاولوا مرة ثانية': 'Facility details are missing or invalid. Review them and try again',
  'الحساب غير موجود': 'Account not found', 'ما لقينا حساب بهذا الاسم': 'No account with this username', 'الرمز غير صحيح': 'Wrong code', 'الرمز انتهت صلاحيته. اطلبوا رمز جديد': 'The code expired. Request a new one',
  'أرسلنا رمز قبل شوي. انتظروا دقيقة وحاولوا مرة ثانية': 'We just sent a code. Wait a minute and try again', 'ما قدرنا نرسل الإيميل. حاولوا بعد شوي': 'Could not send the email. Try again shortly',
  'ما فيه إيميل مسجّل لهذا الحساب. اطلبوا من مسؤول الحساب يغيّر كلمة المرور': 'No email on this account. Ask the account admin to change the password',
  'إرسال الإيميلات ما تفعّل بعد. تواصلوا مع لندريا لتغيير كلمة المرور': 'Email is not enabled yet. Contact Lundria to change your password',
  'نوع الحساب غير صحيح': 'Invalid account type', 'نوع غير صحيح': 'Invalid type', 'حالة غير صحيحة': 'Invalid status', 'ما تقدرون توقفون حسابكم': "You can't deactivate your own account", 'ما تقدرون تحذفون حسابكم': "You can't delete your own account",
  'فريق لندريا': 'Lundria team', 'مندوب': 'Driver',

  // ---- أنواع القطع الشائعة ----
  'مفارش أسرّة': 'Bed sheets', 'أغطية مخدات': 'Pillow covers', 'مناشف': 'Towels', 'مناشف كبيرة': 'Large towels', 'مناشف صغيرة': 'Small towels', 'مناشف حمام': 'Bath towels',
  'روب حمام': 'Bathrobe', 'مناديل قماشية': 'Cloth napkins', 'أغطية كراسي': 'Chair covers', 'ملابس موظفين': 'Staff uniforms', 'شراشف': 'Sheets', 'أرواب حمام': 'Bathrobes',
  // تغيير كلمة المرور المؤقتة (أول دخول)
  'غيّر كلمة المرور': 'Change your password', 'أعيدوا كتابتها': 'Type it again',
  'كلمتين المرور مو متطابقات': "The passwords don't match", 'تم تغيير كلمة المرور ✓': 'Password changed ✓',
  'يظهر آخر': 'showing the last', 'طلب منتهي': 'finished orders', 'بطانيات': 'Blankets', 'ستائر': 'Curtains', 'مفارش طاولات': 'Tablecloths', 'مناديل قماش': 'Cloth napkins', 'زي موظفين': 'Staff uniforms', 'دواسات': 'Bath mats', 'مخدات': 'Pillows', 'لحاف': 'Duvet', 'لحافات': 'Duvets',
  // ---- المغسلة: إدارة الفروع والأقسام والموظفين ----
  'طريقة التشغيل، وفروعكم على الخريطة، وموظفين كل فرع وأقسامهم.': 'How you operate, your branches on the map, and each branch\'s staff and departments.',
  'بيانات منشأتكم. ما يشوفها أحد غيركم.': 'Your business details. Only you can see them.',
  'إعدادات التشغيل': 'Operating settings',
  'كيف تشتغل مغسلتكم؟ الطلبات اللي في المغسلة تبقى في مكانها لو غيّرتوا.': 'How does your laundry work? Orders already in the laundry stay where they are if you change this.',
  'تشغيل مبسط (شاشة موحدة)': 'Simple (one screen)',
  'تشغيل متعدد الأقسام': 'Multi-department',
  'كل قسم له عمود وموظفينه، والطلب ينتقل من قسم للثاني.': 'Each department has its own column and staff, and the order moves from one to the next.',
  'مراحل التشغيل المفعلة': 'Active stages',
  'المراحل المفعلة:': 'Active stages:',
  'دايمًا مفعّلة': 'Always on',
  'حفظ الإعدادات': 'Save settings',
  'حفظ إعدادات التشغيل': 'Save operating settings',
  'تم حفظ إعدادات التشغيل ✓': 'Operating settings saved ✓',
  'فعّلوا الكوي أو فحص الجودة أو التغليف': 'Turn on ironing, quality check or packing',
  'الفرز': 'Sorting',
  'الغسيل والتجفيف': 'Washing & drying',
  'الكوي': 'Ironing',
  'فحص الجودة': 'Quality check',
  'التغليف': 'Packing',
  'التسليم': 'Handover',
  'التسليم للمندوب': 'Handover to driver',
  'الإدارة': 'Management',
  'حوّلوه للفرز': 'Send to sorting',
  'حوّلوه للغسيل': 'Send to washing',
  'حوّلوه للكوي': 'Send to ironing',
  'حوّلوه لفحص الجودة': 'Send to quality check',
  'حوّلوه للتغليف': 'Send to packing',
  'ما فيه طلبات في هذا القسم': 'No orders in this department',
  'ما فيه طلبات جاهزة للتسليم': 'No orders ready for handover',
  'استلمه المندوب': 'Picked up by driver',
  'ما عندكم صلاحية على أي قسم. تواصلوا مع مسؤول المغسلة.': 'You don\'t have access to any department. Contact your laundry manager.',
  'موظفين الفرع': 'Branch staff',
  'إضافة موظف': 'Add staff member',
  'إضافة موظف للفرع': 'Add a staff member to the branch',
  'إضافة الموظف': 'Add staff member',
  'الموظف يدخل من نفس الصفحة، ويشوف طلبات الفرع بس، وعلى الأقسام اللي عنده صلاحيتها. ما يقدر يعدّل بيانات المغسلة أو الفروع.': 'Staff log in on this same page and see only their branch\'s orders, in the departments they have access to. They can\'t edit the laundry or branch details.',
  'ما فيه موظفين في هذا الفرع بعد. اضغطوا «إضافة موظف».': 'No staff in this branch yet. Press "Add staff member".',
  'الوظيفة': 'Job',
  'تعبّي الصلاحيات، وتقدرون تعدّلونها': 'fills in the permissions; you can change them',
  'الأقسام اللي يشوفها ويحرّك طلباتها': 'departments they see and move orders in',
  'اختياري، لاستعادة كلمة المرور': 'optional, for password recovery',
  'المدير': 'Manager',
  'المشرف': 'Supervisor',
  'الموظف الشامل': 'All-round staff',
  'موظف الاستلام': 'Receiving staff',
  'موظف الفرز': 'Sorting staff',
  'موظف الغسيل': 'Washing staff',
  'موظف الكوي': 'Ironing staff',
  'موظف الكوي والتغليف': 'Ironing & packing staff',
  'موظف الجودة': 'Quality staff',
  'موظف التغليف': 'Packing staff',
  'موظف التسليم': 'Handover staff',
  'مخصص': 'Custom',
  'تم تعديل الوظيفة ✓': 'Job updated ✓',
  'كلمة مرور حسابكم اللي تدخلون فيه هذي الصفحة.': 'The password for the account you use on this page.',
  'موظفين المغسلة': 'Laundry staff',
  // ---- لوحة لندريا: المناديب ----
  'مناديب لندريا: كل مندوب يتبع مغسلة، ويستلم ويوصّل طلباتها من تطبيق المناديب': 'Lundria drivers: each driver belongs to a laundry and picks up and delivers its orders from the driver app',
  'المناديب': 'Drivers',
  'إضافة مندوب': 'Add driver',
  'إضافة المندوب': 'Add driver',
  'تمت إضافة المندوب ✓': 'Driver added ✓',
  'عندهم مشاوير الحين': 'On a trip now',
  'مغاسل فيها مناديب': 'Laundries with drivers',
  'مشاوير مفتوحة': 'Open trips',
  'المغسلة': 'Laundry',
  'المغسلة *': 'Laundry *',
  'اختاروا المغسلة': 'Choose the laundry',
  'كل المغاسل': 'All laundries',
  'كل الحالات': 'All statuses',
  'النشطين': 'Active',
  'الموقوفين': 'Suspended',
  'ما فيه مناديب بعد': 'No drivers yet',
  'المندوب يدخل بهالبيانات في تطبيق المناديب، ويشوف طلبات المغسلة اللي تختارونها بس.': 'The driver logs in to the driver app with these details and sees only the chosen laundry\'s orders.',
  'عدّلوا بياناته، أو انقلوه لمغسلة ثانية (لو ما عنده مشوار مفتوح).': 'Edit their details, or move them to another laundry (if they have no open trip).',
  'من تطبيق المناديب': 'From the driver app',
  'أرسلوها للمندوب (واتساب مثلًا). كلمة المرور ما تنعرض مرة ثانية.': 'Send it to the driver (WhatsApp, for example). The password won\'t be shown again.',
};

// نصوص فيها أرقام أو بيانات
const EN_PATTERNS = [
  [/^الطلب #(\d+)$/, (m, a) => `Order #${a}`],
  [/^أهلاً (.+?)، دخلتوا بكلمة مرور مؤقتة.*$/, (m, a) => `Hi ${a}, you logged in with a temporary password. Please choose your own new password before you continue.`],
  [/^زيادة (.+)$/, (m, a) => `Increase ${tr(a)}`],
  [/^إنقاص (.+)$/, (m, a) => `Decrease ${tr(a)}`],
  [/^عدد (.+)$/, (m, a) => `Quantity of ${tr(a)}`],
  [/^تحديد (.+)$/, (m, a) => `Select ${tr(a)}`],
  [/^([\d,]+) (?:قطع|قطعة)$/, (m, a) => `${a} ${a === '1' ? 'pc' : 'pcs'}`],
  [/^(حساب أعمال|حساب فرع) – (.+)$/, (m, a, b) => `${AR_EN[a]} – ${tr(b)}`],
  [/^طلبات (\S+)$/, (m, a) => `${tr(a)} orders`],
  [/^(\S+) (\d{4})$/, (m, a, b) => `${tr(a)} ${b}`],
  [/^(.+?) \*$/, (m, a) => `${tr(a)} *`],
  [/^الجارية: (.+)$/, (m, a) => `In progress: ${tr(a)}`],
];
// أسماء القطع (كلمة وحدة) تنترجم حتى لو جات داخل قائمة: «مفارش، مناشف»
const EN_ITEMS = new Set(['مناشف', 'بطانيات', 'ستائر', 'مخدات', 'لحاف', 'لحافات', 'دواسات', 'شراشف']);

const AR_RX = /[\u0600-\u06FF]/;
const DICT     = UI_LANG === 'ur' ? AR_UR : AR_EN;
const PATTERNS = UI_LANG === 'ur' ? UR_PATTERNS : EN_PATTERNS;
const INLINE   = UI_LANG === 'ur' ? UR_INLINE : [];
const DONE = new Set();      // نصوص ترجمناها خلاص
const MISSING = new Set();   // نصوص ما لقينا لها ترجمة

let PHRASE_RX = null;
function phraseRegex() {
  if (PHRASE_RX) return PHRASE_RX;
  const keys = Object.keys(DICT).filter(k => (/\s/.test(k.trim()) && k.length > 3) || EN_ITEMS.has(k))
    .sort((a, b) => b.length - a.length)
    .map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const L = '\\u0621-\\u064A\\u0671-\\u06D3';   // حروف العربي + الأوردو
  PHRASE_RX = new RegExp(`(?<![${L}])(?:${keys.join('|')})(?![${L}])`, 'g');
  return PHRASE_RX;
}

function translate(s) {
  const t = s.replace(/\s+/g, ' ').trim();
  if (DICT[t] != null) return s.replace(s.trim(), () => DICT[t]);
  for (const [rx, fn] of PATTERNS) if (rx.test(t)) return t.replace(rx, fn);
  let out = s.replace(phraseRegex(), m => DICT[m]);
  for (const [rx, to] of INLINE) out = out.replace(rx, to);
  if (UI_EN) out = out.replace(/([A-Za-z)])،\s*/g, '$1, ').replace(/\s{2,}/g, ' ');
  return out;
}

function tr(s) {
  if (UI_LANG === 'ar' || !s || !AR_RX.test(s) || DONE.has(s)) return s;
  const out = translate(s);
  if (out === s || (UI_EN && AR_RX.test(out))) MISSING.add(s.replace(/\s+/g, ' ').trim());
  if (out !== s) DONE.add(out);
  return out;
}

const TR_ATTRS = ['placeholder', 'title', 'aria-label'];
function trNode(n) {
  if (n.nodeType === 3) {
    if (n.parentElement?.closest('script,style,textarea,[translate="no"]')) return;
    const v = tr(n.nodeValue);
    if (v !== n.nodeValue) n.nodeValue = v;
    return;
  }
  if (n.nodeType !== 1 || n.closest('[translate="no"]')) return;
  for (const a of TR_ATTRS) {
    const v = n.getAttribute(a);
    if (v && AR_RX.test(v)) { const t = tr(v); if (t !== v) n.setAttribute(a, t); }
  }
  if (n.tagName === 'SCRIPT' || n.tagName === 'STYLE' || n.tagName === 'TEXTAREA') return;
  const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let c = w.nextNode(); c; c = w.nextNode()) {
    if (c.nodeType === 1) {
      for (const a of TR_ATTRS) { const v = c.getAttribute(a); if (v && AR_RX.test(v)) { const t = tr(v); if (t !== v) c.setAttribute(a, t); } }
    } else trNode(c);
  }
}

// زر تبديل اللغة (في رأس الصفحة، وفي صفحة الدخول)
function langButton() {
  const sel = document.createElement('select');
  sel.className = 'lang-btn';
  sel.setAttribute('translate', 'no');
  sel.setAttribute('aria-label', 'Language');
  for (const [code, l] of Object.entries(LANGS)) sel.add(new Option(l.name, code, false, code === UI_LANG));
  sel.onchange = () => setLang(sel.value);
  return sel;
}
function placeLangButtons() {
  // المنشأة، الإدارة، المغسلة، رابط التعبئة
  const spot = ['.h-tools', '.a-tools', '.sidebar-foot', '.invite-head']
    .map(q => document.querySelector(q)).find(Boolean);
  if (spot && !spot.querySelector('.lang-btn')) spot.prepend(langButton());
  const auth = document.querySelector('.auth-card, .auth');
  if (auth && !auth.querySelector('.lang-btn')) { const b = langButton(); b.classList.add('lang-float'); auth.prepend(b); }
}

if (document.documentElement.dataset.i18n === '1') {
  const start = () => {
    placeLangButtons();
    if (UI_LANG !== 'ar') { trNode(document.body); document.title = tr(document.title); }
    new MutationObserver(muts => {
      placeLangButtons();
    if (UI_LANG === 'ar') return;
      for (const m of muts) {
        if (m.type === 'characterData') trNode(m.target);
        else if (m.type === 'attributes') trNode(m.target);
        else m.addedNodes.forEach(trNode);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: TR_ATTRS });
  };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
}
