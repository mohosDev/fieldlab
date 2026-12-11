import { ls } from '../app/ctx';
import { legacyTranslations } from './legacy-translations';
type Language = 'ar' | 'en' | 'zh';
const rows = [
  ['المفضلة','Favorites','收藏夹'], ['جهاز Q15','Q15 device','Q15 设备'],
  ['الجرافيكس','Graphics','图形质量'], ['عالي','High','高'], ['متوسط','Medium','中'], ['منخفض','Low','低'],
  ['حساسية الماوس','Mouse sensitivity','鼠标灵敏度'], ['إغلاق اللوحة','Close panel','关闭面板'],
  ['خطوات تشغيل Q15','Q15 operating procedure','Q15 操作流程'], ['فتح الجهاز والهاتف','Open device and phone','打开设备和手机'],
  ['الهاتف والجهاز','Phone and device','手机和设备'], ['الوقت','Time','时间'], ['المسافة','Distance','距离'], ['النقاط','Points','点数'],
  ['حط الجهاز على الأرض','Place device on the ground','将设备放在地面'], ['ضع الجهاز على الأرض (F)','Place device on the ground (F)','将设备放在地面（F）'],
  ['احمل الجهاز من الأرض (F)','Pick up the device (F)','拿起设备（F）'],
  ['تشغيل MASTER وانتظار الجاهزية','Switch on MASTER and wait until ready','开启 MASTER，等待设备就绪'],
  ['الاتصال بشبكة الجهاز من Wi-Fi','Connect to the device Wi-Fi','连接设备 Wi-Fi'],
  ['فتح المتصفح وعنوان الجهاز','Open Safari and enter the device address','打开 Safari 并输入设备地址'],
  ['وضع الجهاز على الأرض وتهيئته من System','Place the device on the ground and initialise it in System','将设备放在地面，在 System 中初始化'],
  ['فتح Project ثم Start والثبات 15 ثانية','Open Project, press Start and stay still for 15 seconds','打开 Project，点击 Start，静置 15 秒'],
  ['الحركة ورصد GCP ثم Stop وفحص البيانات','Walk, observe GCPs, then Stop and check the data','行走并采集 GCP，然后 Stop 并检查数据'],
  ['الحركة وإغلاق الحلقة ثم Stop وفحص البيانات','Walk a closed loop, then Stop and check the data','沿闭合路线行走，然后 Stop 并检查数据'],
  ['اتصل بشبكة الجهاز من الإعدادات، ثم افتح Safari وأدخل عنوان الجهاز.','Connect to the device in Settings, then open Safari and enter its address.','在设置中连接设备，然后打开 Safari 并输入设备地址。'],
  ['نقل الداتا من الجهاز','Transfer device data','传输设备数据'], ['وحدة التخزين','Storage device','存储设备'], ['المشاريع على الجهاز','Projects on device','设备上的项目'],
  ['افتح برنامج المعالجة','Open processing workspace','打开处理工作区'], ['ارجع المكتب بالداتا','Continue to data transfer','继续传输数据'],
  ['اللغة','Language','语言'], ['حفظ ورجوع','Save and return','保存并返回'],
  ['حذف','Delete','删除'], ['استعادة','Restore','恢复'], ['سلة المشاريع','Project trash','项目回收站'],
  ['المشاريع الحالية','Active projects','当前项目'], ['عرض البوينت كلاود','Point cloud viewer','点云查看器'],
  ['النقاط المسجلة','Recorded points','已采集点数'], ['إغلاق','Close','关闭'],
  ['احتواء السحابة','Fit cloud','适配点云'], ['من أعلى','Top view','俯视图'],
  ['حجم النقاط','Point size','点大小'], ['شدة الانعكاس','Intensity','反射强度'], ['الارتفاع','Height','高度'],
  ['لا توجد بيانات مسح بعد','No scan data yet','暂无扫描数据'],

  ['TLS · ثابت · قريبًا','TLS · Static · Coming later','TLS · 固定式 · 即将推出'],
  ['MMS · على عربية · قريبًا','MMS · Vehicle-mounted · Coming later','MMS · 车载 · 即将推出'],
  ['وقفات على ترايبود، وتداخل بين الوقفات، وربط. أعلى دقة وكثافة.','Tripod stations, overlapping scans and registration for dense measurements.','采用三脚架测站、重叠扫描与配准，获取密集测量数据。'],
  ['رفع الطرق والشوارع والممرات من عربية ماشية، مع GNSS و IMU.','Map roads and streets from a moving vehicle using GNSS and IMU.','利用 GNSS 和 IMU，从行驶车辆上采集道路与街道数据。'],
  ['المتصفح','Browser','浏览器'], ['عنوان الجهاز','Device address','设备地址'], ['فتح','Open','打开'],
  ['اختياري: نظّم أسماءك','Optional naming convention','可选命名规则'],
  ['اسم بالصيغة دي بيترتب لوحده في الأرشيف:','Use this format to keep projects organised:','使用此格式整理项目：'],
  ['التاريخ_الموقع_المنطقة_الجهاز_رقم','Date_Site_Area_Device_Number','日期_场地_区域_设备_编号'],
  ['Q15 · SLAM Scanner','Q15 · SLAM Scanner','Q15 · SLAM 扫描仪'], ['SLAM · محمول','SLAM · Handheld','SLAM · 手持'],
  ['جهاز Q15 قطعة واحدة، للمسح باليد أثناء المشي. الجهاز بيبني الخريطة ويحدد مكانه في نفس الوقت.','An integrated handheld Q15 scanner that builds a map and estimates its position as you walk.','Q15 一体式手持扫描仪可在行走时构建地图并估计自身位置。'],
  ['الخريطة والسيناريو','Site and scenario','场地与场景'], ['الكل','All','全部'],
  ['فيلا وحديقة','Villa and garden','别墅与花园'], ['نهار · فاضي','Day · Quiet site','白天 · 无人场地'],
  ['ناس ماشيين (ghosting)','Moving people (ghosting)','行人（重影）'], ['ليل','Night','夜间'],
  ['Indoor · داخلي','Indoor','室内'], ['Outdoor · خارجي','Outdoor','室外'],
  ['قبل ما تبدأ: تحب تفهم التقنية بتشتغل إزاي؟ حوالي 5 دقايق بالصور، وهتفرق معاك جدًا في التقييم.','Explore how SLAM works through illustrated lessons before setting up your mission.','开始设置任务前，通过图文课程了解 SLAM 原理。'],
  ['قبل ما تتحرك من المكتب','Before going to the site','前往现场之前'],
  ['أمسك المقبض بثبات واترك رأس المسح مكشوفًا.','Hold the grip steadily and keep the scan head unobstructed.','平稳握住手柄，保持扫描头无遮挡。'],
  ['طول المسار','Route length','路线长度'], ['الوقت المتوقع','Estimated time','预计时间'], ['نقاط التحكم','Control points','控制点'],
  ['المطلوب','Objectives','任务目标'], ['نصايح للمكان ده','Site guidance','场地指导'], ['مراحل المهمة','Mission stages','任务阶段'],
  ['مشروع جديد','New project','新建项目'], ['مشاريعي','My projects','我的项目'], ['المسار التعليمي','Learning path','学习路径'],
  ['الإعدادات','Settings','设置'], ['عن البرنامج','About','关于'], ['رجوع','Back','返回'], ['سكانر','Scanners','扫描仪'],
  ['درون','Drones','无人机'], ['أجهزة مساحية','Survey instruments','测量仪器'], ['رادار أرضي','Ground radar','探地雷达'],
  ['اختار فئة التدريب','Choose your equipment','选择设备'], ['اسم المشروع','Project name','项目名称'], ['الاسم','Name','名称'],
  ['حفظ ومتابعة','Save and continue','保存并继续'], ['اكتب اسم المشروع','Enter a project name','请输入项目名称'],
  ['اتعلم التقنية','Learn the technology','学习技术'], ['تخطّى للتشغيل','Continue to setup','继续设置'],
  ['البطارية','Battery','电池'], ['الذاكرة','Storage','存储'], ['افحص','Check','检查'], ['التجهيز','Preparation','准备'],
  ['التخطيط','Planning','规划'], ['الرفع','Capture','采集'], ['النقل','Transfer','传输'], ['المعالجة','Processing','处理'], ['التقييم','Assessment','评估'],
  ['طريقة العمل','Work mode','工作模式'], ['LOCAL · محلي','LOCAL · Local reference','LOCAL · 本地坐标'], ['GCP · نقاط تحكم','GCP · Ground control','GCP · 地面控制点'],
  ['RTK · قريبًا','RTK · Coming later','RTK · 即将推出'], ['ارسم المسار','Draw route','绘制路线'], ['نقطة تحكم','Control point','控制点'],
  ['تراجع','Undo','撤销'], ['امسح','Clear','清除'], ['روح الموقع','Enter the site','进入现场'], ['التالي: التخطيط','Continue to planning','继续规划'],
  ['حمل الجهاز باليد','Handheld operation','手持操作'], ['تأكيد القبضة','Confirm grip','确认握持'],
  ['استكمال','Resume','继续'], ['حفظ وخروج','Save and exit','保存并退出'], ['المحاكاة متوقفة مؤقتًا','Simulation paused','模拟已暂停'],
  ['الحركة والتسجيل والعدّادات متوقفة.','Movement, capture and timers are paused.','移动、采集和计时器已暂停。'],
  ['لا توجد مشاريع محفوظة','No saved projects','暂无保存项目'], ['تعذّر فتح المشاريع المحفوظة','Unable to open saved projects','无法打开已保存项目'],
  ['جارٍ تجهيز المحاكي','Preparing your simulator','正在准备模拟器'], ['تخطي','Skip','跳过'],
  ['محاكي','Field','现场'], ['المسح الميداني','Survey Simulator','测量模拟器'],
  ['محاكي المسح الميداني: من تجهيز الجهاز لحد تسليم الداتا. كل خطوة زي الحقيقة.','Field survey simulator: from device preparation to data delivery. Practise every step.','野外测量模拟器：从设备准备到数据交付，练习每个步骤。'],
  ['النتيجة مقبولة للتسليم','Result accepted for delivery','结果可交付'], ['النتيجة محتاجة مراجعة قبل التسليم','Result needs review before delivery','交付前需复查'],
  ['أصوات المحاكي','Simulator sounds','模拟器音效'], ['مستوى الصوت','Volume','音量'],
  ['عن بُعد','About BU\'D','关于 BU\'D'], ['التقييم النهائي','Final assessment','最终评估'], ['SLAM · Q15','SLAM · Q15','SLAM · Q15'],
  ['الخطوط: ثمانية Sans وOi وIBM Plex.','Fonts: Thmanyah Sans, Oi and IBM Plex.','字体：Thmanyah Sans、Oi 和 IBM Plex。'],
  ['من تجهيز الجهاز لحد تسليم الداتا. كل خطوة زي الحقيقة.','From device preparation to data delivery. Practise every step.','从设备准备到数据交付，练习每个步骤。'],
];
const dictionary = new Map([...legacyTranslations, ...rows].map(row => [row[0], row]));
const originals = new WeakMap<Text, { source: string; translated: string }>();
let language: Language = 'ar';
export function translate(source: string) {
  const row = dictionary.get(source.trim());
  return row ? source.replace(source.trim(), row[language === 'ar' ? 0 : language === 'en' ? 1 : 2]) : source;
}
function localize(root: Node = document.body) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (node.parentElement?.closest('script,style,[data-language]')) continue;
    const previous = originals.get(node);
    const source = previous && previous.translated === node.data ? previous.source : node.data;
    const translated = translate(source);
    originals.set(node, { source, translated });
    if (node.data !== translated) node.data = translated;
  }
}
export function installEntry() {
  const languageGate = document.getElementById('languageGate')!;
  const boot = document.getElementById('bootGate')!;
  const finish = () => {
    document.getElementById('s-launcher')!.inert = false;
    boot.classList.add('leaving'); // curtain lifts (CSS), then the gate leaves the tree
    window.setTimeout(() => { boot.hidden = true; boot.classList.remove('leaving'); }, 620);
  };
  document.getElementById('s-launcher')!.inert = true;
  const languageSelect = document.getElementById('setLang') as HTMLSelectElement;
  const applyLanguage = (next: Language) => {
    language = next; ls.setItem('fl.language', language);
    document.documentElement.lang = language === 'zh' ? 'zh-Hans' : language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    languageSelect.value = language;
    localize();
  };
  const start = (next: Language) => {
    applyLanguage(next); languageGate.hidden = true; boot.hidden = false;
    window.setTimeout(finish, matchMedia('(prefers-reduced-motion: reduce)').matches ? 300 : 2500);
  };
  document.querySelectorAll<HTMLButtonElement>('[data-language]').forEach(button => {
    button.onclick = () => start(button.dataset.language as Language);
  });
  languageSelect.onchange = () => applyLanguage(languageSelect.value as Language);
  const saved = ls.getItem('fl.language');
  if (saved === 'ar' || saved === 'en' || saved === 'zh') start(saved);
  const pending = new Set<Node>();
  let scheduled = false;
  const observer = new MutationObserver(records => {
      for (const record of records) {
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      if (target?.closest('[data-phone-mirror],.device-capture-app')) continue;
      if (record.type === 'characterData') {
        if (target && /[\u0600-\u06ff]/.test(record.target.textContent || '')) pending.add(target);
      } else {
        for (const node of record.addedNodes) {
          const added = node.nodeType === Node.TEXT_NODE ? node.parentNode : node;
          if (added) pending.add(added);
        }
      }
    }
    if (scheduled || !pending.size) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      observer.disconnect();
      for (const node of pending) if (node?.isConnected) localize(node);
      pending.clear();
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    });
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}
