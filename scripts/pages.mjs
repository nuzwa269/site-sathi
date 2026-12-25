/**
 * The public pages beside the app: what it is (/about), what happens with data (/privacy), and the terms (/terms). English and Urdu on one page each.
 * Google asks for the first two, on a domain of the app's owner, before it shows the app's name to customers.
 *
 * Every sentence about data describes what the code does. Change the code and the page together: src/sync, server/google.mjs, src/licence.
 * Who runs the app is not known to the code: `seller` and `contact` in site-info.json. While they are empty the pages say so.
 */
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const link = (to, text) => `<a href="${to}">${text}</a>`;
const ACCESS = 'https://myaccount.google.com/connections', POLICY = 'https://developers.google.com/terms/api-services-user-data-policy';
const li = (...x) => ({ li: x });

const css = `@font-face{font-family:'Noto Sans';font-weight:400;font-display:swap;src:url('/fonts/NotoSans_400Regular.ttf')}
@font-face{font-family:'Noto Sans';font-weight:700;font-display:swap;src:url('/fonts/NotoSans_700Bold.ttf')}
@font-face{font-family:'Noto Nastaliq Urdu';font-weight:400;font-display:swap;src:url('/fonts/NotoNastaliqUrdu_400Regular.ttf')}
@font-face{font-family:'Noto Nastaliq Urdu';font-weight:700;font-display:swap;src:url('/fonts/NotoNastaliqUrdu_700Bold.ttf')}
:root{color-scheme:light dark;--bg:#f4f4f9;--card:#fff;--ink:#17152a;--muted:#55526b;--line:#d5d2e6;--pri:#4b3c99;--on:#fff}
@media (prefers-color-scheme:dark){:root{--bg:#121019;--card:#1c1926;--ink:#f0eefa;--muted:#b3aecb;--line:#3a3550;--pri:#b5a8f2;--on:#1d1545}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:400 1rem/1.6 'Noto Sans',system-ui,sans-serif}
header,main,footer{max-width:46rem;margin:0 auto;padding:16px}header{display:flex;gap:12px 20px;align-items:center;flex-wrap:wrap}header img{border-radius:10px;display:block}
header b{font-size:1.15rem;margin-inline-end:auto}nav{display:flex;gap:4px 18px;flex-wrap:wrap}a{color:var(--pri)}nav a{padding:10px 0}
section{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:20px;margin:0 0 20px;overflow-wrap:anywhere}
h1{font-size:1.6rem;line-height:1.3;margin:0 0 12px}h2{font-size:1.15rem;margin:28px 0 6px}p{margin:0 0 12px}ul,ol{margin:0 0 12px;padding-inline-start:22px}li{margin:0 0 6px}
.go{display:inline-block;background:var(--pri);color:var(--on);padding:10px 20px;border-radius:10px;text-decoration:none;font-weight:700}
.miss{border:2px solid #b3261e;border-radius:8px;padding:8px 12px}.small,footer{color:var(--muted);font-size:.9rem}a:focus-visible{outline:3px solid var(--pri);outline-offset:3px}
[lang=ur]{font-family:'Noto Nastaliq Urdu','Noto Sans',serif;line-height:2.3}[lang=ur] h1{line-height:2}[lang=ur] h2{line-height:2.1}bdi{font-family:'Noto Sans',system-ui,sans-serif}`;

/** [English, Urdu]. A list is { li: [[English, Urdu], …] }, a heading { h: [English, Urdu] }. */
function content(i) {
  const who = i.seller ? [`<bdi>${esc(i.seller)}</bdi>`, `<bdi>${esc(i.seller)}</bdi>`] : ['the person who gave you Site Sathi', 'وہ شخص جس نے آپ کو Site Sathi دی'];
  const contact = i.seller && i.contact
    ? [`Site Sathi is offered by <bdi>${esc(i.seller)}</bdi>. Contact: <bdi>${esc(i.contact)}</bdi>`, `Site Sathi پیش کرنے والے: <bdi>${esc(i.seller)}</bdi>۔ رابطہ: <bdi dir="ltr">${esc(i.contact)}</bdi>`]
    : ['<span class="miss">This page is not final: the name and the contact of the provider are not entered yet.</span>', '<span class="miss">یہ صفحہ ابھی مکمل نہیں: ایپ دینے والے کا نام اور رابطہ ابھی درج نہیں ہوا۔</span>'];
  const host = esc(i.host);
  return {
    about: { title: ['Site Sathi: a field notebook for construction, furniture and renovation work', 'Site Sathi: تعمیر، فرنیچر اور مرمت کے کام کی نوٹ بک'], body: [
      ['Site Sathi keeps the work of a contractor, carpenter or site supervisor in one place, on the phone and on the computer. It works without internet and can be used in English and Urdu.', 'Site Sathi ٹھیکیدار، بڑھئی یا سائٹ سپروائزر کا سارا کام ایک جگہ رکھتی ہے، موبائل پر بھی اور کمپیوٹر پر بھی۔ یہ انٹرنیٹ کے بغیر چلتی ہے اور اردو اور انگریزی دونوں میں ہے۔'],
      ['<a class="go" href="/">Open Site Sathi</a>', '<a class="go" href="/">Site Sathi کھولیں</a>'],
      { h: ['What it does', 'یہ کیا کرتی ہے'] },
      li(['Projects with rooms, photos, designs, drawings and measurements', 'پروجیکٹ، ان کے کمرے، تصویریں، ڈیزائن، ڈرائنگ اور ناپ'], ['Materials, rates, estimates, cutting lists and orders', 'سامان، ریٹ، تخمینے، کٹنگ لسٹ اور آرڈر'], ['Quotations and other papers as PDF', 'کوٹیشن اور دوسرے کاغذات PDF میں'], ['Money received and paid, workers, attendance and wages', 'وصولی اور ادائیگی، کاریگر، حاضری اور مزدوری'], ['Site visits, tasks and decisions of the client', 'سائٹ کے دورے، کام کی فہرست اور کلائنٹ کے فیصلے']),
      { h: ['Why it asks for Google Drive', 'یہ گوگل ڈرائیو کیوں مانگتی ہے'] },
      ['Connecting Google Drive is your choice. The app then keeps a copy of your records, photos and files in a folder called Site Sathi in your own Google Drive, and shows the same data on your phone and your computer. It is allowed to see only the files it makes itself, nothing else in your Drive.', 'گوگل ڈرائیو جوڑنا آپ کی مرضی ہے۔ جوڑنے پر ایپ آپ کے ریکارڈ، تصویروں اور فائلوں کی کاپی آپ کی اپنی ڈرائیو میں Site Sathi نام کے فولڈر میں رکھتی ہے، اور موبائل اور کمپیوٹر پر ایک جیسا ڈیٹا دکھاتی ہے۔ ایپ صرف اپنی بنائی ہوئی فائلیں دیکھ سکتی ہے، ڈرائیو کی کوئی اور چیز نہیں۔'],
      [`Exactly what happens with your data: ${link('/privacy', 'Privacy policy')}.`, `آپ کے ڈیٹا کے ساتھ کیا ہوتا ہے: ${link('/privacy#ur', 'پرائیویسی پالیسی')}۔`],
      { h: ['How to start', 'شروع کیسے کریں'] },
      li(['Open this address in Chrome or Edge, on an iPhone in Safari. Google does not allow sign-in inside the browser of another app such as Facebook.', 'یہ پتہ Chrome یا Edge میں کھولیں، آئی فون پر Safari میں۔ فیس بک جیسی کسی اور ایپ کے اندر کھلے براؤزر میں گوگل سائن اِن نہیں ہونے دیتا۔'], ['Install the app from the browser menu, then open it from its icon.', 'براؤزر کے مینو سے ایپ انسٹال کریں، پھر اسے اس کے نشان سے کھولیں۔'], ['Press the cloud and connect Google Drive. Do the same on the other device with the same Google account.', 'بادل کا نشان دبا کر گوگل ڈرائیو جوڑیں۔ دوسری ڈیوائس پر بھی اسی گوگل اکاؤنٹ سے یہی کریں۔']),
      [`The app is free for ${i.days} days. After that it needs a licence key. One key opens your phone and your computer when both are connected to the same Google Drive.`, `ایپ ${i.days} دن مفت چلتی ہے۔ اس کے بعد لائسنس key چاہیے۔ موبائل اور کمپیوٹر ایک ہی گوگل ڈرائیو سے جڑے ہوں تو ایک ہی key دونوں کو کھولتی ہے۔`],
      contact] },
    privacy: { title: ['Privacy policy of Site Sathi', 'Site Sathi کی پرائیویسی پالیسی'], body: [
      [`In force from <bdi>${esc(i.updated)}</bdi>`, `نافذ ہونے کی تاریخ: <bdi>${esc(i.updated)}</bdi>`], contact,
      { h: ['In short', 'مختصر بات'] },
      [`Your records stay on your own devices and, if you connect it, in your own Google Drive. ${who[0][0].toUpperCase() + who[0].slice(1)} does not receive them and cannot open them. There is no advertising, no tracking and no sale of data.`, `آپ کے ریکارڈ آپ کی اپنی ڈیوائس پر رہتے ہیں، اور جوڑنے پر آپ کی اپنی گوگل ڈرائیو میں۔ ${who[1]}، ان ریکارڈ تک نہیں پہنچ سکتا۔ نہ اشتہار ہیں، نہ نگرانی، نہ ڈیٹا بیچا جاتا ہے۔`],
      { h: ['What is kept on your device', 'آپ کی ڈیوائس پر کیا رہتا ہے'] },
      ['Everything you enter: projects, clients, workers, money, notes, photos and files, your settings, the first day of use and your licence key. It is kept in the storage of your browser for this address. It is there also without Google Drive and without internet.', 'جو کچھ آپ لکھتے ہیں: پروجیکٹ، کلائنٹ، کاریگر، رقم، نوٹ، تصویریں اور فائلیں، آپ کی سیٹنگز، استعمال کا پہلا دن اور لائسنس key۔ یہ سب اس پتے کے لیے آپ کے براؤزر کی اپنی جگہ میں رہتا ہے، گوگل ڈرائیو اور انٹرنیٹ کے بغیر بھی۔'],
      { h: ['What the app gets from Google', 'ایپ گوگل سے کیا لیتی ہے'] },
      ['Only after you press Connect Google Drive and agree on Google\'s own page. The app asks for one permission, <bdi>drive.file</bdi>: to see, create, change and delete only the files that the app itself has made in your Drive. With it the app uses:', 'صرف تب جب آپ "گوگل ڈرائیو جوڑیں" دبائیں اور گوگل کے اپنے صفحے پر اجازت دیں۔ ایپ ایک ہی اجازت مانگتی ہے، <bdi>drive.file</bdi>: یعنی صرف ان فائلوں کو دیکھنا، بنانا، بدلنا اور مٹانا جو ایپ نے خود آپ کی ڈرائیو میں بنائی ہیں۔ اس سے ایپ یہ چیزیں استعمال کرتی ہے:'],
      li(['its own files in the folder Site Sathi: one file with the records of each device, and your photos and files', 'Site Sathi کے فولڈر میں اپنی فائلیں: ہر ڈیوائس کے ریکارڈ کی ایک فائل، اور آپ کی تصویریں اور فائلیں'], ['the email address and the number of the Google account, to show you which account is connected and to notice when another one is used', 'گوگل اکاؤنٹ کا ای میل پتہ اور نمبر، تاکہ آپ کو نظر آئے کہ کون سا اکاؤنٹ جڑا ہے اور اکاؤنٹ بدلنے کا پتہ چلے'], ['how much room is left in your Drive, to tell you when it is full', 'ڈرائیو میں کتنی جگہ باقی ہے، تاکہ بھر جانے پر آپ کو بتایا جا سکے']),
      ['The app cannot see your other files, your mail, your contacts or your calendar. It uses what it gets only to keep your records in your Drive and alike on your devices.', 'ایپ آپ کی دوسری فائلیں، ای میل، رابطے یا کیلنڈر نہیں دیکھ سکتی۔ جو کچھ ملتا ہے وہ صرف اس کام آتا ہے کہ آپ کے ریکارڈ ڈرائیو میں محفوظ اور آپ کی ڈیوائسز پر ایک جیسے رہیں۔'],
      { h: ['What passes through our server', 'ہمارے سرور سے کیا گزرتا ہے'] },
      [`Your records, photos and files go straight from your device to Google Drive and back. They never pass through our server. One small part of the app runs on a server at ${host} and handles only the sign-in: it exchanges Google's answer for your permission to use Drive. It keeps no copy and has no database. The long-lasting permission is encrypted and kept in a cookie in your own browser, which only this server can open. It is sent to the server again when the app needs new access, which lasts about an hour.`, `آپ کے ریکارڈ، تصویریں اور فائلیں سیدھی آپ کی ڈیوائس سے گوگل ڈرائیو میں جاتی اور آتی ہیں، ہمارے سرور سے کبھی نہیں گزرتیں۔ ایپ کا ایک چھوٹا حصہ ${host} کے سرور پر چلتا ہے اور صرف سائن اِن کا کام کرتا ہے: گوگل کے جواب کے بدلے ڈرائیو استعمال کرنے کی اجازت لیتا ہے۔ وہ کوئی کاپی نہیں رکھتا اور اس کا کوئی ڈیٹا بیس نہیں۔ لمبے عرصے کی اجازت خفیہ شکل میں آپ کے اپنے براؤزر کی ایک کوکی میں رہتی ہے جسے صرف یہی سرور کھول سکتا ہے۔ ایپ کو نئی رسائی چاہیے ہو تو یہ کوکی دوبارہ سرور تک جاتی ہے، اور وہ رسائی تقریباً ایک گھنٹہ چلتی ہے۔`],
      [`Like every web host, ${host} sees technical details when your browser loads the app or signs in, such as the IP address, the time, the kind of browser and the address that was opened, and may keep them in its logs for a time. We add no logging of our own.`, `ہر ویب ہوسٹ کی طرح ${host} کو ایپ کھلنے یا سائن اِن ہونے پر تکنیکی معلومات نظر آتی ہیں، جیسے IP پتہ، وقت، براؤزر کی قسم اور کھولا گیا پتہ، اور وہ انہیں کچھ عرصہ اپنے ریکارڈ میں رکھ سکتا ہے۔ ہم اپنی طرف سے کوئی ریکارڈ نہیں بناتے۔`],
      ['There are two cookies, both only for the sign-in with Google. One lasts at most 15 minutes. The other keeps the sign-in for up to 400 days after its last use.', 'دو کوکیز ہیں، دونوں صرف گوگل سائن اِن کے لیے۔ ایک زیادہ سے زیادہ 15 منٹ رہتی ہے۔ دوسری آخری استعمال کے بعد 400 دن تک سائن اِن قائم رکھتی ہے۔'],
      { h: ['Who else gets data', 'ڈیٹا اور کس کو ملتا ہے'] },
      ['Nobody gets data taken from your Google account. It is not sold, not used for advertising, not read by people, and not used to develop, improve or train artificial intelligence models. The use of information received from Google APIs follows the ' + link(POLICY, 'Google API Services User Data Policy') + ', including the Limited Use requirements.', 'آپ کے گوگل اکاؤنٹ سے لیا گیا ڈیٹا کسی کو نہیں ملتا۔ نہ یہ بیچا جاتا ہے، نہ اشتہار کے لیے استعمال ہوتا ہے، نہ کوئی انسان اسے پڑھتا ہے، اور نہ یہ مصنوعی ذہانت کے ماڈل بنانے، بہتر کرنے یا سکھانے میں استعمال ہوتا ہے۔ گوگل سے ملی معلومات کا استعمال ' + link(POLICY, 'گوگل کی یوزر ڈیٹا پالیسی') + ' کے مطابق ہے، جس میں Limited Use کی شرطیں شامل ہیں۔'],
      ['What you send yourself is your decision: a PDF or client file you share, or a client\'s number or address that you open in WhatsApp or Google Maps with a button. When you ask for a licence key, the provider gets the device code and whatever you write with it.', 'جو چیز آپ خود بھیجیں وہ آپ کا فیصلہ ہے: کوئی PDF یا کلائنٹ فائل، یا کسی کلائنٹ کا نمبر یا پتہ جو آپ بٹن سے WhatsApp یا گوگل میپس میں کھولیں۔ لائسنس key مانگتے وقت ایپ دینے والے کو ڈیوائس کوڈ ملتا ہے اور وہ جو آپ ساتھ لکھیں۔'],
      { h: ['How to stop and how to delete', 'بند کیسے کریں اور مٹائیں کیسے'] },
      li(['On one device: the page Google Drive in the app, Disconnect. The records stay on the device and in Drive.', 'ایک ڈیوائس پر: ایپ میں گوگل ڈرائیو کا صفحہ، پھر الگ کریں۔ ریکارڈ ڈیوائس پر بھی رہتے ہیں اور ڈرائیو میں بھی۔'], [`To take the permission away for all devices: ${link(ACCESS, 'your Google account, connections to other apps')}, choose Site Sathi and remove it.`, `سب ڈیوائسز کی اجازت ختم کرنے کے لیے: ${link(ACCESS, 'آپ کا گوگل اکاؤنٹ، دوسری ایپس سے کنکشن')}، وہاں Site Sathi چن کر ہٹا دیں۔`], ['To delete the data in Drive: disconnect all devices, delete the folder Site Sathi in Google Drive and empty the bin.', 'ڈرائیو کا ڈیٹا مٹانے کے لیے: پہلے سب ڈیوائسز الگ کریں، پھر گوگل ڈرائیو میں Site Sathi کا فولڈر مٹائیں اور کوڑے دان خالی کریں۔'], ['To delete the data on a device: remove the app and clear the site data of this address in the browser.', 'ڈیوائس کا ڈیٹا مٹانے کے لیے: ایپ ہٹائیں اور براؤزر میں اس پتے کا سائٹ ڈیٹا صاف کریں۔']),
      ['We hold no copy, so there is nothing for us to delete, and we cannot bring back what you have deleted.', 'ہمارے پاس کوئی کاپی نہیں ہوتی، اس لیے ہمارے مٹانے کو کچھ نہیں، اور جو آپ نے مٹا دیا اسے ہم واپس بھی نہیں لا سکتے۔'],
      { h: ['Safety', 'حفاظت'] },
      ['Everything travels encrypted (HTTPS). On the device and in Drive the files are not encrypted by the app: whoever can open your unlocked phone, your computer or your Google account can read them. Use a screen lock and Google\'s two-step sign-in.', 'سب کچھ خفیہ راستے (HTTPS) سے جاتا ہے۔ ڈیوائس اور ڈرائیو میں ایپ فائلوں کو خود خفیہ نہیں کرتی: جو شخص آپ کا کھلا موبائل، کمپیوٹر یا گوگل اکاؤنٹ کھول سکے وہ انہیں پڑھ سکتا ہے۔ سکرین لاک اور گوگل کی دو قدمی تصدیق استعمال کریں۔'],
      { h: ['Records about other people', 'دوسرے لوگوں کے ریکارڈ'] },
      ['You decide what you write about clients and workers. Enter only what you need for the work, and follow the law of your country.', 'کلائنٹ اور کاریگروں کے بارے میں کیا لکھنا ہے، یہ آپ طے کرتے ہیں۔ صرف وہی لکھیں جو کام کے لیے ضروری ہو، اور اپنے ملک کے قانون کا خیال رکھیں۔'],
      ['Site Sathi is made for people at work, not for children.', 'Site Sathi کام کرنے والے لوگوں کے لیے ہے، بچوں کے لیے نہیں۔'],
      { h: ['Changes', 'تبدیلیاں'] },
      ['If the app begins to use data in another way, this page changes first and the app tells you before the new use begins.', 'اگر ایپ ڈیٹا کسی اور طرح استعمال کرنے لگے تو پہلے یہ صفحہ بدلے گا، اور نئے استعمال سے پہلے ایپ آپ کو بتائے گی۔']] },
    terms: { title: ['Terms of use of Site Sathi', 'Site Sathi استعمال کرنے کی شرائط'], body: [
      [`In force from <bdi>${esc(i.updated)}</bdi>`, `نافذ ہونے کی تاریخ: <bdi>${esc(i.updated)}</bdi>`], contact,
      { h: ['Trial and licence', 'آزمائش اور لائسنس'] },
      [`The app can be used free for ${i.days} days. After that it opens with a licence key from the provider. A key belongs to one person with a phone and a computer on the same Google Drive. Price, length of the licence and refunds are agreed with the provider before you buy.`, `ایپ ${i.days} دن مفت استعمال ہو سکتی ہے۔ اس کے بعد یہ ایپ دینے والے کی لائسنس key سے کھلتی ہے۔ ایک key ایک شخص کے لیے ہے جس کا موبائل اور کمپیوٹر ایک ہی گوگل ڈرائیو سے جڑے ہوں۔ قیمت، لائسنس کی مدت اور رقم کی واپسی خریدنے سے پہلے ایپ دینے والے سے طے ہوتی ہے۔`],
      ['When the trial or a licence ends, your records are not deleted. You can still save them as a backup file.', 'آزمائش یا لائسنس ختم ہونے پر آپ کے ریکارڈ نہیں مٹتے۔ آپ تب بھی انہیں بیک اپ فائل میں محفوظ کر سکتے ہیں۔'],
      { h: ['Your records', 'آپ کے ریکارڈ'] },
      ['The records are yours. They are only on your devices and in your Google Drive, so the provider cannot restore them. Connect Google Drive and save a backup file now and then.', 'ریکارڈ آپ کے ہیں۔ یہ صرف آپ کی ڈیوائسز اور آپ کی گوگل ڈرائیو میں ہیں، اس لیے ایپ دینے والا انہیں واپس نہیں لا سکتا۔ گوگل ڈرائیو جوڑیں اور وقتاً فوقتاً بیک اپ فائل بھی محفوظ کریں۔'],
      { h: ['Check results', 'نتیجے دیکھ لیں'] },
      ['Quantities, cutting lists, wages and sums are calculated from what you enter. Check them before you order, cut, pay or send a quotation.', 'مقدار، کٹنگ لسٹ، مزدوری اور رقم کا حساب آپ کے لکھے ہوئے سے بنتا ہے۔ آرڈر، کٹائی، ادائیگی یا کوٹیشن بھیجنے سے پہلے اسے خود دیکھ لیں۔'],
      { h: ['Google and the internet', 'گوگل اور انٹرنیٹ'] },
      ['Google Drive is a service of Google with its own terms and limits. Without it, and without internet, the app goes on working on the device.', 'گوگل ڈرائیو گوگل کی سروس ہے اور اس کی اپنی شرائط اور حدیں ہیں۔ اس کے بغیر، اور انٹرنیٹ کے بغیر بھی، ایپ ڈیوائس پر چلتی رہتی ہے۔'],
      [`What happens with data: ${link('/privacy', 'Privacy policy')}.`, `ڈیٹا کے ساتھ کیا ہوتا ہے: ${link('/privacy#ur', 'پرائیویسی پالیسی')}۔`]] },
  };
}
const part = (page, n) => `<h1>${page.title[n]}</h1>${page.body.map((b) => (b.h ? `<h2>${b.h[n]}</h2>` : b.li ? `<ul>${b.li.map((x) => `<li>${x[n]}</li>`).join('')}</ul>` : `<p>${b[n]}</p>`)).join('\n')}`;
/** @returns {Record<string, string>} file name → page */
export function pages(info) {
  return Object.fromEntries(Object.entries(content(info)).map(([name, page]) => [`${name}.html`, `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${page.title[0]}</title>
<meta name="description" content="${esc(page.title[0])}"><meta name="theme-color" content="#4b3c99"><link rel="icon" href="/icons/icon-192.png" type="image/png"><style>${css}</style></head>
<body><header><img src="/icons/icon-192.png" width="44" height="44" alt=""><b>Site Sathi</b><nav aria-label="Language"><a href="#ur" lang="ur">اردو</a><a href="#en">English</a></nav></header>
<main><section id="en">${part(page, 0)}</section>
<section id="ur" lang="ur" dir="rtl">${part(page, 1)}</section></main>
<footer><nav aria-label="Pages"><a href="/about">About</a><a href="/privacy">Privacy policy</a><a href="/terms">Terms of use</a><a href="/">Open the app</a></nav></footer></body></html>
`]));
}
