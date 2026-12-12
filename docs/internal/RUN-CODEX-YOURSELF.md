# تشغيل Codex بنفسك (لو ليمت كلود خلص)

لو كلود واقف (الليمت خلص)، تقدر تشغّل Codex (GPT) بنفسك من الـ Terminal من غير كلود. Codex بيشتغل
بحساب ChatGPT بتاعك.

## الخطوات
افتح Terminal:

```bash
cd /Users/mohamedhusam/Claude/VibeCoding/05_FIELDLAB
```

```bash
codex
```

ده بيفتح Codex جوه المشروع. الصقله المهمة. **ابدأ كل مهمة بالسطر ده** عشان يفهم المشروع الأول:

> اقرأ docs/PROJECT-GUIDE.md و docs/internal/HANDOFF.md و CLAUDE.md الأول عشان تفهم المشروع. المشروع FIELDLAB، فرع dev، شغّله بـ `npm run dev`، وتأكد `npx tsc --noEmit && npm test` تفضل 44/44. اشتغل على: [اكتب المهمة هنا]. متغيّرش الفيزياء ولا نتايج الدقة. اعمل commit صغير على dev لكل خطوة.

## قواعد لازم تقولها لـ Codex (مهمة)
- فرع `dev` بس. ما يلمسش الإنتاج (`main` / تاج `prod-v1`).
- ما يرفعش المفتاح السري `desktop/codegen/signing-key.json` ولا مجلدات `desktop/build` و`desktop/dist`.
- ما ينزّلش مكتبات npm من غير ما يسألك.
- الاختبارات `npx tsc --noEmit && npm test` تفضل 44/44 بعد كل تعديل.

## بعد ما Codex يخلّص
- راجع اللي عمله: `git log --oneline -5` و `git diff`.
- اتأكد الاختبارات ماشية: `npx tsc --noEmit && npm test`.
- لو كله تمام: `git push origin dev`.
- **مهم:** Codex أحيانًا بيشتغل في sandbox وما يقدرش يكتب في `.git` — ساعتها بيسيب التعديلات في الملفات أو في
  ملف bundle في `/tmp`. راجع `git status`؛ لو في تعديلات، اعملها commit بنفسك.

## الأفضل: كلود + Codex مع بعض
طول ما كلود شغّال، الأحسن تقول لكلود يدّي الشغل لـ Codex، لأن كلود بيراجع اللي Codex بيعمله ويمسك الأخطاء
(زي الـ crash اللي اتمسك في جولة الأداء). لما كلود يقف بس، شغّل Codex بنفسك بالطريقة دي.

## ملفات المشروع المهمة لـ Codex يفهم منها
- `docs/PROJECT-GUIDE.md` — شرح كامل (المكتبات، الأدوات، المعمارية، الفولدرات).
- `docs/internal/HANDOFF.md` — كل اللي اتعمل لحد دلوقتي.
- `CLAUDE.md` — قواعد الشغل ونموذج الـ SLAM والتقييم.
