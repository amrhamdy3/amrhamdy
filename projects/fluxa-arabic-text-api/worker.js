// ============================================================================
//  FluxA Arabic Text API  -  single-file Cloudflare Worker (no dependencies)
//  Endpoints: /health  /normalize  /dialect  /tashkeel  /analyze
//  Auth: header  X-Api-Key: <ARABIC_API_KEY secret>
//  Deploy: see RUNBOOK (Arabic) - wrangler deploy, free plan is enough to start.
// ============================================================================

const MAX_CHARS = 5000;
const TASHKEEL_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const TATWEEL_RE = /\u0640+/g;

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "content-type, x-api-key",
  "access-control-allow-methods": "GET, POST, OPTIONS",
};

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...CORS },
  });
}

// ---------------------------------------------------------------- normalize
function normalize(text, opt = {}) {
  const counts = {};
  const bump = (k, n) => { if (n) counts[k] = (counts[k] || 0) + n; };
  let t = String(text);

  const before = (t.match(TASHKEEL_RE) || []).length;
  t = t.replace(TASHKEEL_RE, "");
  bump("tashkeel_removed", before);

  const tat = (t.match(TATWEEL_RE) || []).length;
  t = t.replace(TATWEEL_RE, "");
  bump("tatweel_removed", tat);

  const map = [];
  if (opt.alef !== false) map.push([/[\u0622\u0623\u0625\u0671]/g, "\u0627", "alef_unified"]);
  if (opt.ya !== false) map.push([/\u0649/g, "\u064A", "alef_maksura_to_ya"]);
  if (opt.taMarbuta) map.push([/\u0629/g, "\u0647", "ta_marbuta_to_ha"]);
  if (opt.hamza) map.push([/\u0624/g, "\u0648", "hamza_waw"], [/\u0626/g, "\u064A", "hamza_ya"]);
  for (const [re, to, name] of map) {
    const n = (t.match(re) || []).length;
    t = t.replace(re, to);
    bump(name, n);
  }

  const digits = (t.match(/[\u0660-\u0669\u06F0-\u06F9]/g) || []).length;
  t = t.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  t = t.replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0));
  bump("digits_to_ascii", digits);

  if (opt.punctuation !== false) {
    t = t.replace(/\u060C/g, ",").replace(/\u061B/g, ";").replace(/\u061F/g, "?");
  }

  const ws = (t.match(/[ \t\u00A0]+/g) || []).length;
  t = t.replace(/[ \t\u00A0]+/g, " ").replace(/ ?\n ?/g, "\n").trim();
  bump("whitespace_collapsed", ws);

  return { text: t, counts };
}

// ------------------------------------------------------------------ dialect
const CUES = {
  egyptian: ["عايز","عاوز","عايزة","مش","ايه","إيه","ازاي","إزاي","ليه","دلوقتي","كده","خالص","بتاع","حاجة","جامد","اوي","أوي","بقى","عشان","علشان","فين","امتى","إمتى","خلاص","يلا","مفيش","شوية","برضه","كمان","معلش","طب","ده","دي","دول","احنا","إحنا","هيعمل","بيقول","بتقول","هقول","هروح","عايزين","بتاعنا","حضرتك","يا باشا","بص","خد","هات","مافيش"],
  gulf: ["وش","شلون","ابي","أبي","ابغى","أبغى","الحين","هالحين","كذا","مو","ماكو","شنو","زين","يبه","تبي","وايد","حيل","دحين","ايش","إيش","عساك","شخبارك","ترى","بس","عاد","علشانك","مره","ياخي","خوش"],
  levantine: ["شو","هيك","كتير","منيح","هلق","ليش","كيفك","عم","رح","بدي","عنجد","هاد","هاي","هدول","شوي","منشان","تاني","منيحه","بحبك","شو ما","لك شو","خلينا","بلكي"],
  maghrebi: ["واش","بزاف","دابا","كيفاش","علاش","مزيان","بغيت","خويا","ديال","راه","شحال","توحشت","غادي","كاين","ماشي","دوك","غير"],
  iraqi: ["هسه","اريد","أريد","اكو","أكو","چان","چنت","هية","شكو","هواي","باچر","عيني","شداتسوي"],
  msa: ["لم","لن","قد","الذي","التي","الذين","إن","أن","حيث","بينما","لذلك","عليه","إليها","هذا","هذه","هؤلاء","كان","يكون","سوف","ليس","لكن","كما","عندما","أيضا","أيضاً","تم","يتم","وفقا","وفقاً"],
};

function tokenize(text) {
  return String(text).toLowerCase().match(/[\u0621-\u064Aa-z0-9\u0660-\u0669\u06F0-\u06F9]+/g) || [];
}

function detectDialect(text, opt = {}) {
  const tokens = tokenize(text);
  if (!tokens.length) return { dialect: "unknown", confidence: 0, scores: {}, matches: [], tokens: 0 };

  const latin = (String(text).match(/[a-zA-Z]/g) || []).length;
  const arabic = (String(text).match(/[\u0621-\u064A]/g) || []).length;
  const arabizi = latin > 0 && arabic === 0 && /[3579]/.test(text);

  const set = {};
  for (const [k, list] of Object.entries(CUES)) set[k] = new Set(list);
  const scores = Object.fromEntries(Object.keys(CUES).map((k) => [k, 0]));
  const matches = [];

  for (const tok of tokens) {
    for (const [k, s] of Object.entries(set)) {
      if (s.has(tok)) {
        const w = k === "msa" ? 0.6 : 1;
        scores[k] += w;
        if (matches.length < 40) matches.push({ token: tok, dialect: k });
      }
    }
  }

  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const total = ranked.reduce((s, [, v]) => s + v, 0);
  const top = ranked[0];
  const coverage = tokens.length ? total / tokens.length : 0;
  let confidence = total ? Math.round((top[1] / total) * 100) / 100 : 0;
  if (coverage < 0.08) confidence = Math.min(confidence, 0.35);

  let dialect = top[1] > 0 ? top[0] : "msa";
  if (arabizi) dialect = "arabizi";
  else if (latin && !arabic) dialect = "latin";
  else if (top[1] === 0) dialect = "unknown";

  return {
    dialect,
    confidence,
    scores: Object.fromEntries(ranked),
    matches,
    tokens: tokens.length,
    cue_coverage: Math.round(coverage * 100) / 100,
  };
}

// ----------------------------------------------------------------- tashkeel
// Lexicon: undiacritized -> diacritized (most common reading). Partial by
// design: words it knows get full vowels, unknown words are returned as-is
// and flagged, so the caller always knows the coverage.
const LEX_RAW = `
من:مِنْ في:فِي على:عَلَى إلى:إِلَى عن:عَنْ مع:مَعَ هذا:هَذَا هذه:هَذِهِ ذلك:ذَلِكَ
التي:الَّتِي الذي:الَّذِي الذين:الَّذِينَ ما:مَا لا:لَا لم:لَمْ لن:لَنْ قد:قَدْ كل:كُلُّ
بعض:بَعْضُ بين:بَيْنَ بعد:بَعْدَ قبل:قَبْلَ عند:عِنْدَ حتى:حَتَّى أو:أَوْ ثم:ثُمَّ لكن:لَكِنَّ
إن:إِنَّ أن:أَنَّ كان:كَانَ يكون:يَكُونُ هو:هُوَ هي:هِيَ هم:هُمْ نحن:نَحْنُ أنا:أَنَا أنت:أَنْتَ
له:لَهُ لها:لَهَا منه:مِنْهُ فيه:فِيهِ عليه:عَلَيْهِ عليها:عَلَيْهَا إليه:إِلَيْهِ كما:كَمَا
أيضا:أَيْضًا جدا:جِدًّا فقط:فَقَطْ دائما:دَائِمًا أحيانا:أَحْيَانًا اليوم:الْيَوْمَ أمس:أَمْسِ
غدا:غَدًا الآن:الْآنَ هنا:هُنَا هناك:هُنَاكَ كيف:كَيْفَ لماذا:لِمَاذَا متى:مَتَى أين:أَيْنَ
ماذا:مَاذَا هل:هَلْ نعم:نَعَمْ سوف:سَوْفَ تم:تَمَّ يتم:يَتِمُّ يمكن:يُمْكِنُ يجب:يَجِبُ
كتاب:كِتَابٌ الكتاب:الْكِتَابُ مدرسة:مَدْرَسَةٌ المدرسة:الْمَدْرَسَةُ بيت:بَيْتٌ البيت:الْبَيْتُ
مدينة:مَدِينَةٌ البلد:الْبَلَدُ مصر:مِصْرُ عربي:عَرَبِيٌّ العربية:الْعَرَبِيَّةُ لغة:لُغَةٌ
اللغة:اللُّغَةُ نص:نَصٌّ النص:النَّصُّ كلمة:كَلِمَةٌ الكلمة:الْكَلِمَةُ جملة:جُمْلَةٌ
بيانات:بَيَانَاتٌ خدمة:خِدْمَةٌ الخدمة:الْخِدْمَةُ سعر:سِعْرٌ السعر:السِّعْرُ سوق:سُوقٌ
شركة:شَرِكَةٌ عمل:عَمَلٌ العمل:الْعَمَلُ وقت:وَقْتٌ الوقت:الْوَقْتُ يوم:يَوْمٌ شهر:شَهْرٌ
سنة:سَنَةٌ عام:عَامٌ رجل:رَجُلٌ امرأة:اِمْرَأَةٌ ولد:وَلَدٌ طفل:طِفْلٌ ناس:نَاسٌ الناس:النَّاسُ
طالب:طَالِبٌ الطالب:الطَّالِبُ معلم:مُعَلِّمٌ المعلم:الْمُعَلِّمُ مدرس:مُدَرِّسٌ طبيب:طَبِيبٌ
مهندس:مُهَنْدِسٌ برنامج:بَرْنَامَجٌ هاتف:هَاتِفٌ شبكة:شَبَكَةٌ موقع:مَوْقِعٌ صفحة:صَفْحَةٌ
معلومة:مَعْلُومَةٌ معلومات:مَعْلُومَاتٌ سؤال:سُؤَالٌ جواب:جَوَابٌ مشكلة:مُشْكِلَةٌ
فكرة:فِكْرَةٌ خطة:خُطَّةٌ مشروع:مَشْرُوعٌ تقرير:تَقْرِيرٌ ملف:مِلَفٌّ بيان:بَيَانٌ
أداة:أَدَاةٌ نتيجة:نَتِيجَةٌ النتيجة:النَّتِيجَةُ طريقة:طَرِيقَةٌ طريق:طَرِيقٌ مدير:مُدِيرٌ
اجتماع:اِجْتِمَاعٌ الاجتماع:الِاجْتِمَاعُ راتب:رَاتِبٌ مال:مَالٌ بنك:بَنْكٌ حساب:حِسَابٌ
شراء:شِرَاءٌ بيع:بَيْعٌ تجارة:تِجَارَةٌ قانون:قَانُونٌ حكومة:حُكُومَةٌ وزارة:وِزَارَةٌ
مكتب:مَكْتَبٌ غرفة:غُرْفَةٌ سيارة:سَيَّارَةٌ طعام:طَعَامٌ ماء:مَاءٌ قهوة:قَهْوَةٌ شاي:شَايٌ
خبز:خُبْزٌ صباح:صَبَاحٌ مساء:مَسَاءٌ ليل:لَيْلٌ نهار:نَهَارٌ ساعة:سَاعَةٌ دقيقة:دَقِيقَةٌ
أسبوع:أُسْبُوعٌ شهرين:شَهْرَيْنِ سنة:سَنَةٌ
قال:قَالَ يقول:يَقُولُ ذهب:ذَهَبَ يذهب:يَذْهَبُ جاء:جَاءَ أكل:أَكَلَ شرب:شَرِبَ كتب:كَتَبَ
يكتب:يَكْتُبُ قرأ:قَرَأَ يقرأ:يَقْرَأُ درس:دَرَسَ يدرس:يَدْرُسُ يفعل:يَفْعَلُ فعل:فَعَلَ
يعمل:يَعْمَلُ يريد:يُرِيدُ أريد:أُرِيدُ نريد:نُرِيدُ يستطيع:يَسْتَطِيعُ أستطيع:أَسْتَطِيعُ
يحب:يُحِبُّ أحب:أُحِبُّ يعرف:يَعْرِفُ أعرف:أَعْرِفُ يفهم:يَفْهَمُ أفهم:أَفْهَمُ
أرى:أَرَى يرى:يَرَى نرى:نَرَى ذهبت:ذَهَبْتُ ذهبنا:ذَهَبْنَا قالت:قَالَتْ كانت:كَانَتْ
كانوا:كَانُوا تكون:تَكُونُ نكون:نَكُونُ أصبح:أَصْبَحَ بدأ:بَدَأَ يبدأ:يَبْدَأُ انتهى:اِنْتَهَى
وصل:وَصَلَ يصل:يَصِلُ رجع:رَجَعَ أرسل:أَرْسَلَ يرسل:يُرْسِلُ استخدم:اِسْتَخْدَمَ
يستخدم:يَسْتَخْدِمُ ساعد:سَاعَدَ يساعد:يُسَاعِدُ اكتب:اُكْتُبْ اقرأ:اِقْرَأْ اختبر:اِخْتَبَرَ
جديد:جَدِيدٌ قديم:قَدِيمٌ كبير:كَبِيرٌ صغير:صَغِيرٌ جميل:جَمِيلٌ سهل:سَهْلٌ صعب:صَعْبٌ
مهم:مُهِمٌّ سريع:سَرِيعٌ بطيء:بَطِيءٌ جيد:جَيِّدٌ سيئ:سَيِّئٌ أفضل:أَفْضَل أفضل:أَفْضَلُ
أكثر:أَكْثَر أقل:أَقَلّ كثير:كَثِيرٌ قليل:قَلِيلٌ مختلف:مُخْتَلِفٌ واضح:وَاضِحٌ
مجاني:مَجَّانِيٌّ مدفوع:مَدْفُوعٌ عالمي:عَالَمِيٌّ محلي:مَحَلِّيٌّ يومي:يَوْمِيٌّ
شهري:شَهْرِيٌّ سنوي:سَنَوِيٌّ أول:أَوَّل آخر:آخِر التالي:التَّالِي السابق:السَّابِق
واحد:وَاحِد اثنان:اِثْنَان ثلاثة:ثَلَاثَة عشرة:عَشَرَة مئة:مِئَة ألف:أَلْف
`;

const LEX = (() => {
  const m = new Map();
  for (const pair of LEX_RAW.trim().split(/\s+/)) {
    const i = pair.indexOf(":");
    if (i > 0) m.set(pair.slice(0, i), pair.slice(i + 1));
  }
  return m;
})();

const LEX_EXTRA = `أعلن:أَعْلَنَ أعلنت:أَعْلَنَتْ أكد:أَكَّدَ أكدت:أَكَّدَتْ صرح:صَرَّحَ أوضح:أَوْضَحَ كشف:كَشَفَ
نشر:نَشَرَ نشرت:نَشَرَتْ ينشر:يَنْشُرُ ارتفع:اِرْتَفَعَ انخفض:اِنْخَفَضَ زاد:زَادَ قل:قَلَّ
امتحان:اِمْتِحَانٌ امتحانات:اِمْتِحَانَاتٌ فصل:فَصْلٌ صف:صَفٌّ صفوف:صُفُوفٌ تعليم:تَعْلِيمٌ جامعة:جَامِعَةٌ
طلاب:طُلَّابٌ نتائج:نَتَائِجُ درجة:دَرَجَةٌ درجات:دَرَجَاتٌ منهج:مَنْهَجٌ مناهج:مَنَاهِجُ جدول:جَدْوَلٌ
جداول:جَدَاوِلُ موعد:مَوْعِدٌ مواعيد:مَوَاعِيدُ دراسي:دِرَاسِيٌّ ثاني:ثَانِي ثالث:ثَالِث بداية:بِدَايَةٌ نهاية:نِهَايَةٌ
دولار:دُولَار جنيه:جُنَيْه أسعار:أَسْعَارٌ ارتفاع:اِرْتِفَاعٌ انخفاض:اِنْخِفَاضٌ مركزي:مَرْكَزِيٌّ
بورصة:بُورْصَةٌ تداول:تَدَاوُلٌ سلعة:سِلْعَةٌ منتج:مُنْتَجٌ ميزانية:مِيزَانِيَّةٌ ضرائب:ضَرَائِبُ
دعم:دَعْمٌ معاش:مَعَاشٌ أجر:أَجْرٌ خبر:خَبَرٌ أخبار:أَخْبَارٌ مصدر:مَصْدَرٌ مصادر:مَصَادِرُ
مسؤول:مَسْؤُولٌ رئيس:رَئِيسٌ وزير:وَزِيرٌ قرار:قَرَارٌ محكمة:مَحْكَمَةٌ شرطة:شُرْطَةٌ جيش:جَيْشٌ
هدف:هَدَفٌ فرصة:فُرْصَةٌ تجربة:تَجْرِبَةٌ إرفاق:إِرْفَاق ملحق:مُلْحَق استلم:اِسْتَلَمَ
استلام:اِسْتِلَام شحن:شَحْن توصيل:تَوْصِيل طلب:طَلَبٌ عميل:عَمِيلٌ عملاء:عُمَلَاءُ فاتورة:فَاتُورَةٌ
سداد:سَدَاد رصيد:رَصِيدٌ تحويل:تَحْوِيل لهجة:لَهْجَةٌ لهجات:لَهَجَاتٌ حرف:حَرْفٌ حروف:حُرُوفٌ
تشكيل:تَشْكِيل حركة:حَرَكَةٌ حركات:حَرَكَاتٌ بحث:بَحْثٌ مستخدم:مُسْتَخْدِمٌ تطبيق:تَطْبِيقٌ
تطبيقات:تَطْبِيقَاتٌ واجهة:وَاجِهَةٌ خادم:خَادِمٌ مجال:مَجَالٌ قطاع:قِطَاعٌ نمو:نُمُوّ
استثمار:اِسْتِثْمَارٌ ربح:رِبْحٌ أرباح:أَرْبَاحٌ خسارة:خَسَارَةٌ عقد:عَقْدٌ اتفاق:اِتِّفَاقٌ
شرط:شَرْطٌ شروط:شُرُوطٌ قرية:قَرْيَةٌ شارع:شَارِعٌ مبنى:مَبْنَى صحة:صِحَّةٌ مرض:مَرَضٌ دواء:دَوَاءٌ
مستشفى:مُسْتَشْفَى ظهر:ظُهْر عصر:عَصْر خلال:خِلَال
دهب:دَهَب تربية:تَرْبِيَةٌ رسمي:رَسْمِيٌّ جميع:جَمِيعٌ تحافظ:تُحَافِظ بتشتري:بِتَشْتَرِي عشان:عَشَان كمان:كَمَان بكرة:بُكْرَة النهاردة:النَّهَارْدَة فلوس:فُلُوس عايز:عَايِز عاوز:عَاوِز مش:مِش
إيه:إِيه ازاي:إِزَاي إزاي:إِزَاي دلوقتي:دِلْوَقْتِي خالص:خَالِص حاجة:حَاجَة بتاع:بِتَاع قوي:قَوِي
شوية:شُوَيَّة معلش:مَعْلِيش خلاص:خَلَاص طب:طَب يلا:يَلَّا ده:دَه دي:دِي دول:دُول احنا:إِحْنَا إحنا:إِحْنَا عايزين:عَايِزِين
`;
for (const pair of LEX_EXTRA.trim().split(/\s+/)) {
  const i = pair.indexOf(":");
  if (i > 0 && !LEX.has(pair.slice(0, i))) LEX.set(pair.slice(0, i), pair.slice(i + 1));
}

const SUN = new Set("تثدذرزسشصضطظلن".split(""));
const PREFIXES = [
  ["وال", "وَالْ"], ["بال", "بِالْ"], ["كال", "كَإِلْ"], ["فال", "فَالْ"], ["لل", "لِلْ"], ["ال", "الْ"],
  ["و", "وَ"], ["ف", "فَ"], ["ب", "بِ"], ["ك", "كَ"], ["ل", "لِ"],
];

function splitEnd(w) {
  let shadda = "";
  let x = w;
  if (x.endsWith("\u0651")) { shadda = "\u0651"; x = x.slice(0, -1); }
  const v = x.slice(-1);
  if (v && /[\u064B-\u0652]/.test(v)) return { base: x.slice(0, -1), vowel: v, shadda };
  return { base: x, vowel: "", shadda };
}

function setVowel(w, vowel) {
  const e = splitEnd(w);
  return e.base + vowel + e.shadda;
}

function stripTanween(w) {
  const map = { "\u064C": "\u064F", "\u064B": "\u064E", "\u064D": "\u0650" };
  const e = splitEnd(w);
  return map[e.vowel] ? setVowel(w, map[e.vowel]) : w;
}

function toGenitive(w) {
  const e = splitEnd(w);
  if (e.vowel === "\u064C") return setVowel(w, "\u064D");
  if (e.vowel === "\u064B" || e.vowel === "\u064F") return setVowel(w, "\u0650");
  return w;
}

function diacritizeWord(w) {
  const bare = w.replace(TASHKEEL_RE, "");
  if (LEX.has(bare)) return { out: LEX.get(bare), conf: 0.85, src: "lexicon" };

  for (const [pre, preT] of PREFIXES) {
    if (bare.length > pre.length + 1 && bare.startsWith(pre)) {
      const stem = bare.slice(pre.length);
      let hit = LEX.get(stem);
      if (!hit && pre === "لل") hit = LEX.get("ال" + stem);
      if (!hit && (pre === "وال" || pre === "بال" || pre === "فال")) hit = LEX.get("ال" + stem);
      if (hit) {
        if (pre.endsWith("ال") && !hit.startsWith("ال")) {
          // definite: no tanween, and sun letters take a shadda
          let body = stripTanween(hit);
          if (SUN.has(stem[0])) body = stem[0] + "\u0651" + body.slice(1);
          return { out: preT.replace(/\u0652$/, "") + body, conf: 0.75, src: "prefix" };
        }
        return { out: preT + stripTanween(hit), conf: 0.75, src: "prefix" };
      }
    }
  }
  return { out: w, conf: 0, src: "unknown" };
}

const DIPTOTES = new Set(["مصر","مكة","بغداد","دمشق","لندن","أحمد","عمر","عثمان","مريم","إبراهيم","يوسف","فرنسا","ألمانيا","سوريا","بيروت"]);

function applyCase(prevBare, word, bare) {
  const GEN = new Set(["في","من","عن","إلى","على","مع","بين","عند","بعد","قبل","حتى","خلال","ضد","حول","دون","لدى"]);
  const ACC = new Set(["إن","أن","لكن","كأن","لعل","ليت"]);
  if (!prevBare) return word;
  const gen = GEN.has(prevBare), acc = ACC.has(prevBare);
  if (!gen && !acc) return word;
  if (gen) {
    if (DIPTOTES.has(bare) && splitEnd(word).vowel === "\u064F") return setVowel(word, "\u064E");
    return toGenitive(word);
  }
  const e = splitEnd(word);
  if (e.vowel === "\u064C") return setVowel(word, "\u064B");
  if (e.vowel === "\u064F") return setVowel(word, "\u064E");
  return word;
}

function tashkeel(text, opt = {}) {
  const max = opt.maxWords || 400;
  const rawWords = String(text).split(/\s+/).filter(Boolean).slice(0, max);
  const items = rawWords.map((w) => {
    const core = w.replace(/^[^\u0621-\u064A]+|[^\u0621-\u064A]+$/g, "");
    if (!core) return { w, core: "", out: w, conf: 0, src: "none", bare: "" };
    const bare = core.replace(TASHKEEL_RE, "");
    const r = diacritizeWord(core);
    return { w, core, out: r.out, conf: r.conf, src: r.src, bare };
  });

  const detail = [];
  let known = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.conf > 0 && opt.caseRules !== false) {
      const prev = i > 0 ? items[i - 1].bare : "";
      it.out = applyCase(prev, it.out, it.bare);
      if (it.forceGen) it.out = toGenitive(it.out);
      if (it.src === "prefix" && /^[\u0644\u0628\u0643]\u0650/.test(it.out) && /[\u064B\u064C\u064F]/.test(splitEnd(it.out).vowel)) it.out = toGenitive(it.out);
      const next = items[i + 1];
      if (next && next.bare.startsWith("\u0627\u0644") && /[\u064B\u064C\u064D]/.test(splitEnd(it.out).vowel)) {
        it.out = stripTanween(it.out);
        next.forceGen = true; // second term of an idafa is genitive
      }
    }
    if (it.conf > 0) known++;
    detail.push({ word: it.core, diacritized: it.out, confidence: it.conf, source: it.src });
  }

  const coverage = items.length ? known / items.length : 0;
  return {
    text: items.map((it) => (it.core ? it.w.replace(it.core, it.out) : it.w)).join(" "),
    coverage: Math.round(coverage * 100) / 100,
    words_total: items.length,
    words_diacritized: known,
    case_rules: opt.caseRules !== false,
    note: coverage < 1
      ? "partial: words with confidence 0 were left unchanged; case endings are heuristic, not full i'rab"
      : "all words diacritized; case endings are heuristic, not full i'rab",
    detail: opt.detail ? detail : undefined,
  };
}

// ------------------------------------------------------------------ routing
const VERSION = "1.0.0";
const ENDPOINTS = ["/health", "/normalize", "/dialect", "/tashkeel", "/analyze"];

async function readText(req, url) {
  if (req.method === "GET") return url.searchParams.get("text") || "";
  const ct = req.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    const body = await req.json();
    return typeof body?.text === "string" ? body.text : "";
  }
  if (ct.includes("application/x-www-form-urlencoded")) {
    const f = await req.formData();
    return String(f.get("text") || "");
  }
  return await req.text();
}

function secureEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    if (path === "/health") {
      return json({ ok: true, service: "arabic-text-api", version: VERSION, endpoints: ENDPOINTS, time: new Date().toISOString() });
    }
    if (path === "/" && req.method === "GET") {
      return json({
        ok: true,
        service: "arabic-text-api",
        version: VERSION,
        endpoints: {
          "/normalize": "POST {text, options?} - clean Arabic text for search/indexing",
          "/dialect": "POST {text} - Egyptian / Gulf / Levantine / Maghrebi / Iraqi / MSA",
          "/tashkeel": "POST {text, detail?} - partial diacritization with per-word confidence",
          "/analyze": "POST {text} - all three in one call",
        },
        docs: "send text as JSON body or as ?text= on GET",
      });
    }

    const secret = env.ARABIC_API_KEY;
    if (!secret) return json({ ok: false, error: "server_misconfigured", hint: "set ARABIC_API_KEY secret" }, 500);
    if (!secureEqual(req.headers.get("x-api-key") || "", secret)) {
      return json({ ok: false, error: "unauthorized", hint: "send X-Api-Key header" }, 401);
    }

    if (!ENDPOINTS.includes(path) || path === "/health") {
      return json({ ok: false, error: "not_found", endpoints: ENDPOINTS }, 404);
    }

    let text = "";
    try {
      text = (await readText(req, url)).trim();
    } catch {
      return json({ ok: false, error: "bad_body", hint: "send JSON {\"text\": \"...\"}" }, 400);
    }
    if (!text) return json({ ok: false, error: "empty_text" }, 400);
    if (text.length > MAX_CHARS) {
      return json({ ok: false, error: "text_too_long", max_chars: MAX_CHARS, received: text.length }, 413);
    }

    try {
      if (path === "/normalize") return json({ ok: true, ...normalize(text, {}) });
      if (path === "/dialect") return json({ ok: true, ...detectDialect(text) });
      if (path === "/tashkeel") return json({ ok: true, ...tashkeel(text, { detail: url.searchParams.get("detail") === "1" }) });
      if (path === "/analyze") {
        return json({
          ok: true,
          normalized: normalize(text).text,
          dialect: detectDialect(text),
          tashkeel: tashkeel(text),
          chars: text.length,
        });
      }
    } catch (err) {
      return json({ ok: false, error: "internal", detail: String(err && err.message || err) }, 500);
    }
    return json({ ok: false, error: "not_found" }, 404);
  },
};
