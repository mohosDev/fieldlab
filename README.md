# FIELDLAB — محاكي المسح الليزري (from zero)

خطة المنتج: `../04_SLAM_Scanner_Lab/docs/Premium_Blueprint.md`

```bash
npm install
npm run dev     # http://localhost:5173
npm test        # vitest
npm run build
```

- `src/scan/spec.ts`: مواصفات الأجهزة، والمعادلة اللي بتحوّل spacing@10m لـ resolution والوقت والحجم
- `src/scan/physics.ts`: الانعكاسية، وزاوية السقوط، والـ noise، والزجاج
- `src/scan/scan.worker.ts`: ray casting بالـ BVH جوه Worker، والنقط بتتبعت على دفعات
- `src/scan/station.ts`: قواعد الوقفة (ميل أقل من 30°، وبعد 20 سم عن أي جسم)
- `src/scene/site.ts`: موقع الفيلا (procedural)، وكل mesh ليه مادة ليزر
- `src/main.ts`: العرض، والتحكم، والـ panel، والـ HUD، والـ minimap

Textures: Poly Haven CC0. Fonts: IBM Plex (OFL).
