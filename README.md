# FIELDLAB — محاكي المسح الميداني

محاكي في المتصفح لتدريب المساحين على أجهزة المسح، بيمشي من تجهيز الجهاز لحد تسليم الداتا. أول جهاز كامل فيه هو SLAM Scanner.

> 📘 **جديد في المشروع؟** ابدأ من `docs/PROJECT-GUIDE.md` — بيشرح كل حاجة من أولها لآخرها: المكتبات، الأدوات، المعمارية، والفولدرات.
> الرؤية والمراحل في `docs/SLAM_Platform_Vision.md`.

## البنية باختصار

- **الجذر (`src/`, `index.html`, `public/`, `tests/`)** — تطبيق الويب (المحاكي). هو نفسه الإنتاج والتطوير، بيتفرقوا بـ `VITE_CHANNEL` + الفرع.
- **`desktop/app/`** — غلاف Electron اللي بينزل على أجهزة المختبرين (مشفّر + كود تفعيل).
- **`desktop/codegen/`** — مولّد أكواد التفعيل (المفتاح السري عندك، مش بيترفع).
- **`docs/`** — التوثيق؛ `docs/internal/` شغل داخلي وتسليمات؛ `docs/screenshots/` صور.
- **`archive/`** — نماذج قديمة (بروتوتايب Unreal).

## التشغيل

```bash
npm install
npm run dev        # نسخة التطوير: كل الأجهزة والخرايط · http://localhost:5173
npm run dev:prod   # زي الـ Production: SLAM بس
npm test           # vitest
npm run build      # Production → dist/
npm run build:dev  # التطوير → dist-dev/
```

## الـ Branches

- `dev`: الشغل اليومي بيتعمل هنا.
- `main`: الـ Production. بيتحدث بـ fast-forward من `dev` لما حاجة تخلص.
- المتغير `VITE_CHANNEL=dev` (في `src/app/channel.ts`) بيقرر إيه اللي يظهر. الحاجات اللي نازلة Production متسجلة في `RELEASED` جوه `src/devices/catalog.ts`.

## الكود

- `src/devices/catalog.ts`: الأجهزة، والخرايط، وإيه الخرايط المتاحة لكل جهاز (الأهداف، والنصايح، والدقة المطلوبة).
- `src/devices/slam-device.ts`: جهاز SLAM كـ state machine: التشغيل، والـ Wi-Fi، والـ Init، والـ Start، والـ Grab GCP، والـ USB.
- `src/world/site.ts`: بناء الخرايط: الفيلا، والمبنى الإداري، والنفق، والشارع، وموقع الإنشاء، والخزان.
- `src/shell/`: التخطيط (`plan.ts`)، والدروس والأكاديمية (`lessons.ts`).
- `src/field/`: الرفع في الموقع (`field.ts`)، والليزر في Worker (`lidar.worker.ts`): الـ BVH، والأبواب، والناس، والـ degeneracy.
- `src/core/slam/`: الدريفت، والـ loop closure، والـ pose graph بنقاط التحكم، والـ GNSS، والربط (`georef.ts`).
- `src/office/office.ts`: النقل بالـ USB، والمعالجة (optimization، والربط بـ Control و Check)، والاستخراج (قياس، وقطاع، وحجم)، والتصدير (LAS، و PLY، و DXF، و CSV)، والتقييم.
- `src/dev/drive.ts`: driver للاختبارات الكاملة في المتصفح، بيشتغل في `npm run dev` بس (`__go(__runs.villaIn)` من الـ console).

Textures: Poly Haven CC0. Fonts: IBM Plex (OFL).
