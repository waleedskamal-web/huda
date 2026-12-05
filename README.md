# هُدى — تطبيق ويب إسلامي (PWA)

موقع ثابت جاهز للنشر على GitHub Pages كما هو. لا يحتاج بناء ولا أي اعتماديات.

## النشر على GitHub Pages

1. اعمل مستودعًا جديدًا عامًّا (Public) على GitHub، مثلًا باسم `huda`.
2. ارفع **محتويات هذا المجلد** إلى جذر المستودع (لا ترفع المجلد نفسه كطبقة إضافية): لازم يكون `index.html` في أعلى المستودع مباشرة.
   - من الموقع: Add file → Upload files، ثم اسحب كل الملفات والمجلدات.
   - أو من الطرفية:
     ```
     git init
     git add .
     git commit -m "huda app"
     git branch -M main
     git remote add origin https://github.com/<user>/huda.git
     git push -u origin main
     ```
3. من المستودع: Settings → Pages → Build and deployment → Source: **Deploy from a branch** → Branch: **main** → Folder: **/ (root)** → Save.
4. انتظر دقيقة أو دقيقتين، ثم الرابط:
   `https://<user>.github.io/huda/`

## ملاحظات

- الموقع يستخدم مسارات نسبية، فهو يعمل في جذر النطاق أو في مسار فرعي مثل `/huda/` بدون أي تعديل.
- ملف `.nojekyll` موجود حتى لا يعالج GitHub الصفحات بمحرك Jekyll.
- الـ service worker (`sw.js`) والـ manifest (`manifest.json`) في الجذر، وده المطلوب لعمل التطبيق أوفلاين وتثبيته على الشاشة الرئيسية.
- بعد أي تعديل: ارفع الملفات الجديدة وارفع رقم `CACHE` في أول `sw.js` (مثلًا `huda-v5` → `huda-v6`) حتى يتحدّث الكاش عند المستخدمين.
- النص القرآني من مشروع تنزيل برخصة CC BY 3.0 — انظر `data/LICENSE-quran-text.txt` وصفحة «عن التطبيق» داخل الموقع.
