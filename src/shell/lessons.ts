// Learning content: per-technology primers (before a mission) and the simulator academy.
export interface Slide { title: string; img?: string; body: string }
export interface Module { id: string; title: string; minutes: number; slides: Slide[] }

/** "Learn the technology" — shown after picking a training category. */
export const TECH: Record<string, Slide[]> = {
  slam: [
    { title: 'يعني إيه SLAM؟', img: '/img/learn/slam-principle.jpg', body: 'SLAM = <b>Simultaneous Localization And Mapping</b>. الجهاز بيرسم خريطة للمكان وبيحدد مكانه جواها في نفس اللحظة، وإنت ماشي. مفيش ترايبود ولا وقفات: المسار نفسه هو طريقة الرفع.' },
    { title: 'الجهاز من جوه', img: '/img/learn/system-components.jpg', body: '<b>LiDAR دوّار</b> بيقيس المسافات حواليك مئات الآلاف من المرات في الثانية. و<b>IMU</b> بيحس بأي حركة أو لفة. و<b>كاميرا</b> بتلوّن النقط. وكمبيوتر صغير بيجمع ده كله، وبطارية، وذاكرة. وفيه أجهزة كمان بيبقى عليها <b>GNSS</b>.' },
    { title: 'الدريفت: عدوّك الأول', body: 'كل خطوة الجهاز بيقدّر فيها حركته بغلط صغير جدًا، والغلط ده بيتراكم مع المسافة. ده اسمه <b>Drift</b>. بيزيد لو مشيت بسرعة، أو لفّيت فجأة، أو دخلت مكان فاضي مفيهوش ملامح (ممر طويل، أو ساحة مفتوحة).' },
    { title: 'الـ Loop closure', body: 'لما ترجع لمكان عدّيت عليه قبل كده، الجهاز بيتعرّف عليه ويحسب الفرق بين المرتين، وبعدين يوزّع التصحيح على المسار كله. عشان كده <b>المسار لازم يقفل على نفسه</b>، والأحسن يبقى فيه كذا loop.' },
    { title: 'نقاط التحكم (GCPs)', img: '/img/learn/gcp-site-plan.jpg', body: 'نقاط بإحداثيات معروفة، بتتقاس بـ GNSS أو توتال ستيشن. بتسجّلها أثناء الرفع، وفي المكتب بتربط بيها السحابة بنظام إحداثيات المشروع وتتأكد من الدقة. <b>وزّعها على أطراف المنطقة</b>، ومتجمعهاش في حتة واحدة.' },
    { title: 'GNSS والتصحيحات', img: '/img/learn/rtk-components.jpg', body: 'في الأماكن المفتوحة الـ GNSS RTK بيدي إحداثيات بدقة سنتيمترات. ودي الطريقة اللي بنقيس بيها نقاط التحكم، وبعض أجهزة الـ SLAM بتستخدمه كمان عشان تقلل الدريفت برا.' },
    { title: 'الناتج', img: '/img/learn/pointcloud-hero.jpg', body: 'Point cloud: ملايين النقط، كل نقطة ليها X Y Z وIntensity، وأحيانًا لون. بتطلّع منها مساقط وقطاعات وموديلات BIM وحسابات كميات. الصيغ المشهورة <b>LAS / LAZ / E57</b>.' },
  ],
};

/** Simulator academy: how to use FIELDLAB end to end. */
export const ACADEMY: Module[] = [
  {
    id: 'intro', title: 'إزاي تستخدم FIELDLAB', minutes: 3, slides: [
      { title: 'المحاكي بيعلّمك إيه', img: '/img/menu-bg.jpg', body: 'FIELDLAB بيحاكي <b>المهمة كلها</b>: تجهّز الجهاز، وتخطط، وترفع في الموقع، وتنقل الداتا، وتعالجها، وتسلّم، وفي الآخر تاخد تقييم. كل قرار بتاخده بيأثر على الدقة النهائية زي الحقيقة بالظبط.' },
      { title: 'رحلة المهمة', body: '<ol><li><b>مشروع جديد:</b> اسم المشروع</li><li><b>فئة التدريب:</b> SLAM، وثابت، ودرون...</li><li><b>اتعلم التقنية</b> أو تخطّى</li><li><b>الخريطة:</b> داخلي أو خارجي</li><li><b>Briefing</b> بالمطلوب</li><li>التجهيز ← التخطيط ← الرفع ← النقل ← المعالجة ← التقييم</li></ol>' },
      { title: 'تنظيم أسماء المشاريع', body: 'اسم منظّم بيوفّر عليك وقت في الأرشيف. اقتراحنا:<br><code>التاريخ_الموقع_المنطقة_الجهاز_رقم</code><br>مثلًا <code>20261209_Villa_Ext_SLAM_01</code>. التاريخ بصيغة YYYYMMDD عشان الملفات تترتب لوحدها.' },
    ],
  },
  {
    id: 'slam', title: 'تقنية الـ SLAM', minutes: 5, slides: TECH.slam,
  },
  {
    id: 'prep-plan', title: 'التجهيز والتخطيط', minutes: 4, slides: [
      { title: 'التجهيز في المكتب', img: '/img/learn/system-components.jpg', body: 'قبل ما تتحرك: اشحن البطارية، واتأكد إن فيه مساحة على الذاكرة (كل دقيقة رفع حوالي 180 MB)، واختار طريقة الشيل: <b>باليد</b> للأماكن الضيقة والسلالم، و<b>على الظهر</b> للمساحات الكبيرة. وركّب الجهاز واقفل الـ lock.' },
      { title: 'التخطيط على الخريطة', img: '/img/learn/ui-plan.jpg', body: 'ارسم المسار بالكليك: ابدأ من البوابة، ولف حوالين المبنى، وادخل من الباب، وارجع لنفس النقطة. وحط نقاط التحكم على الأطراف. اللوحة اللي جنبك بتنبهك live لو المسار مفتوح، أو النقاط متجمعة، أو نقطة بعيدة عن المسار.' },
      { title: 'طريقة العمل: LOCAL و GCP و RTK', img: '/img/learn/rtk-components.jpg', body: '<b>LOCAL:</b> خريطة في نظام محلي للجهاز، من غير إحداثيات مشروع. مناسبة للداخلي والتعلم. <b>GCP:</b> باليد، وبتعدّي على نقاط تحكم معروفة وتعمل Grab، وفي المكتب بتعمل ربط 4 parameters. <b>RTK:</b> على الظهر مع GNSS وتصحيحات CORS. محتاج سما مفتوحة، وتحت الشجر أو جوه المبنى بيضيع الـ FIX والدريفت بيرجع.' },
      { title: 'إزاي تخطط مسار كويس', img: '/img/learn/villa-floorplan.jpg', body: 'امشي جنب الحيطان مش في نص الساحة الفاضية. وادخل الأبواب ببطء وإنت لافف ناحية الأوضة. وخلي المسار يعدّي على كل نقطة تحكم. وكمان اعمل loops صغيرة جوه المسار الكبير.' },
    ],
  },
  {
    id: 'field', title: 'الرفع في الموقع', minutes: 6, slides: [
      { title: 'تشغيل الجهاز بالترتيب', img: '/img/learn/system-components.jpg', body: 'اضغط <kbd>Tab</kbd> عشان تفتح الجهاز والموبايل. شغّل <b>MASTER</b> واستنى 5 ثواني، وبعدين <b>SENSOR</b> واستنى 15 ثانية لحد ما يسخن، وبعدين <b>CAMERA</b>. الإطفاء بالعكس: CAMERA ثم SENSOR ثم MASTER. أي ترتيب غلط بيتحسب عليك في التقييم.' },
      { title: 'الموبايل و Init System', body: 'من الموبايل اتصل بشبكة الجهاز (الاسم والباسورد في دليل الجهاز). في <b>Config</b> اختار طريقة العمل: <b>LOCAL</b> أو <b>GCP</b> أو <b>RTK</b>، والكاميرا. وبعدين حط الجهاز على الأرض (<kbd>F</kbd>) واضغط <b>Init System</b> وإنت ثابت.' },
      { title: 'Start والثبات', body: 'في <b>Project</b> اكتب الاسم واضغط <b>Start</b>. الجهاز لازم يفضل على الأرض <b>ثابت 15 ثانية</b> عشان الـ IMU. لو اتحركت العدّاد بيبدأ من الأول. بعد Start successful شيل الجهاز (<kbd>F</kbd>) وامشي بهدوء.' },
      { title: 'Grab GCP', img: '/img/learn/gcp-site-plan.jpg', body: 'وإنت ماشي، قرّب من علامة نقطة التحكم لأقل من <b>45 سم</b> واضغط <kbd>G</kbd>. الجهاز بينزل على العلامة، فاثبت ثانية لحد ما تتأكد. وفي الآخر <b>Stop</b> (<kbd>Enter</kbd>) واستنى <b>Data check successfully</b>.' },
      { title: 'شاشة الجهاز', body: 'تحت في الركن: الوقت، والمسافة، وعدد النقط، والـ GCPs اللي اتسجلت، والبطارية، والذاكرة. ومؤشر <b>Tracking</b> بيحمر لو الجهاز بيفقد مكانه، وساعتها هدّي وقرّب من حيطان فيها تفاصيل.' },
    ],
  },
  {
    id: 'office', title: 'المعالجة والتسليم', minutes: 4, slides: [
      { title: 'برنامج المعالجة', img: '/img/learn/ui-office.jpg', body: '<b>المسار:</b> شغّل SLAM optimization عشان الـ loop closures تصلّح الدريفت. وهتشوف الـ misclosure نازل. <b>الربط:</b> احسب الـ 4 parameters بالـ GCPs، وراجع الـ residual لكل نقطة. لو نقطة شاذة شيلها وأعد الحساب.' },
      { title: 'نقل الداتا', body: 'في المكتب دخّل وحدة تخزين واعمل <b>Copy</b>. خلي بالك: <b>FAT32 مايقبلش ملف أكبر من 4 GB</b>، ورفع بالكاميرا بيعدّي الرقم ده بسرعة، فاستخدم exFAT أو NTFS. ومتعملش Eject أثناء النسخ.' },
      { title: 'التصدير والتقييم', body: 'نزّل <b>LAS</b> بإحداثيات المشروع، وCSV للمسار. وبعدين التقييم من 100: التجهيز، ونقاط التحكم، والـ loops، وأسلوب المشي، والتغطية، والدقة مقارنة بالحقيقة. ومع كل نقطة نصيحة تحسّن بيها المرة الجاية.' },
    ],
  },
];

export const NAME_HINT = 'التاريخ_الموقع_المنطقة_الجهاز_رقم';
export function nameSuggestions(d = new Date()) {
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return [`${ymd}_Villa_Ext_SLAM_01`, `${ymd}_Villa_GF_SLAM_01`, `${ymd}_Site-A_Full_SLAM_01`];
}
