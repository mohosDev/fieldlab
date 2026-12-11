import { $, type Ctx } from '../app/ctx';
import { bestPoses, newMission } from '../app/mission';
import { saveProject } from '../app/projects';
import { download, downloadMissionLas } from './delivery';
import { openCloudViewer } from './cloud-viewer';
import { assessProcessing, issueOf, calculateMissionPose, controlReference, generateMissionCloud, type ProcessingOptions } from './processing';
import { drawProcessingPreview, previewReturns } from './processing-preview';

const STEP_MS = 30_000;
const steps = [
  { title: 'حساب مسار الحركة', note: 'مراجعة وضع الجهاز وربط الزيارات المتكررة للموقع.' },
  { title: 'تكوين سحابة النقاط', note: 'وضع القياسات في إطار المشروع وعرض النقاط بعد الفلترة.' },
  { title: 'تلوين سحابة النقاط', note: 'إظهار اللون المحفوظ من خامات المشهد عند الالتقاط.' },
  { title: 'التحقق وإعداد التقرير', note: 'مقارنة السطوح وفحص اشتراطات التسليم.' },
];
const number = (value: number) => value.toLocaleString('en-US');
const mm = (value: number | null) => value === null ? '—' : `${(value * 1000).toFixed(1)} mm`;
const nextPaint = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

export function enterProcessing(ctx: Ctx) {
  const mission = ctx.mission!, cloud = mission.field.cloud;
  const result = $('processResult'), progress = $<HTMLProgressElement>('processProgress');
  const canvas = $<HTMLCanvasElement>('processCanvas'), picker = $<HTMLSelectElement>('processCheckPoint');
  const isGcp = mission.plan.method === 'GCP';
  const observed = new Set(mission.field.obs.map(observation => observation.id));
  let running = false, editing = !mission.processing;
  let fraction = 1, visualStage = -1, poses = bestPoses(mission);
  let sample: ReturnType<typeof previewReturns> = [];
  let lastCanvasPaint = 0;

  $('processProject').textContent = `${mission.project} · ${mission.world.name} · ${mission.plan.method}`;
  $('processSource').textContent = `${mission.usb?.label ?? 'تسجيل محفوظ'} · ${number(cloud.count)} نقطة خام`;
  $('processControl').hidden = !isGcp;
  const originalCheck = mission.plan.checkPointId ?? mission.plan.gcps.find(point => mission.office.gcpRole[point.id] === 'check')?.id;
  picker.replaceChildren(new Option('اختر نقطة مرصودة', ''), ...mission.plan.gcps.map(point => {
    const option = new Option(observed.has(point.id) ? point.id : `${point.id} · لم تُرصد`, point.id);
    option.disabled = !observed.has(point.id);
    return option;
  }));
  picker.value = originalCheck ?? '';
  const stageNodes = steps.map(({ title }, index) => {
    const item = document.createElement('li'), marker = document.createElement('span'), label = document.createElement('span'), state = document.createElement('small');
    marker.textContent = String(index + 1); marker.className = 'processing-stage-number';
    label.textContent = title;
    item.append(marker, label, state);
    return { item, state };
  });
  $('processStages').replaceChildren(...stageNodes.map(node => node.item));
  const filters = {
    moving: $<HTMLInputElement>('filterMoving'),
    weak: $<HTMLInputElement>('filterWeak'),
    rgb: $<HTMLInputElement>('processRgb'),
  };
  filters.moving.checked = mission.processing?.options.moving ?? true;
  filters.weak.checked = mission.processing?.options.weak ?? true;
  filters.rgb.checked = !!cloud.rgb && (mission.processing?.options.rgb ?? true);
  filters.rgb.disabled = !cloud.rgb;
  $('processColorNote').textContent = cloud.rgb ? 'اللون مأخوذ من خامات المشهد المحاكى.' : 'التسجيل لا يحتوي على بيانات ألوان.';

  function paint() {
    if (ctx.mission !== mission || $('s-transfer').hidden) { ctx.frame = null; return; }
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const ratio = Math.min(devicePixelRatio, 1.5), width = Math.round(rect.width * ratio), height = Math.round(rect.height * ratio);
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    drawProcessingPreview(canvas, mission, poses, visualStage, fraction, sample);
    lastCanvasPaint = performance.now();
  }

  function showStage(index: number, part = 0, duration = STEP_MS) {
    visualStage = index >= 3 ? 2 : index;
    fraction = index >= 3 || index < 0 ? 1 : part;
    stageNodes.forEach(({ item, state }, i) => {
      const status = index > i ? 'done' : index === i ? 'active' : 'waiting';
      if (status === item.dataset.state && i !== 2) return;
      item.dataset.state = status;
      if (status === 'active') item.setAttribute('aria-current', 'step'); else item.removeAttribute('aria-current');
      const text = i === 2 && !filters.rgb.checked && index >= 2 ? 'بدون لون'
        : status === 'done' ? 'اكتملت' : status === 'active' ? 'جارية' : 'بانتظار البدء';
      if (state.textContent !== text) state.textContent = text;
    });
    const total = index < 0 ? 0 : Math.floor(Math.min(100, (index + part) * 25));
    progress.value = total; $('processPercent').textContent = `${total}%`;
    $('processVisualLabel').textContent = index === 4 ? 'نتيجة المعالجة' : index < 0 ? 'معاينة التسجيل' : `المرحلة ${index + 1} من ${steps.length}`;
    $('processStageTitle').textContent = index < 0 ? 'مسار الرفع' : index === 4 ? 'سحابة النقاط النهائية' : steps[index].title;
    $('processStageNote').textContent = index < 0 ? 'المسار المسجّل ظاهر باللون الأخضر، والمسار المخطط متقطّع.'
      : index === 4 ? 'المعاينة تعرض عينة من التسجيل المعالج. ملف LAS يحتفظ بكامل النقاط بعد الفلترة.'
      : index === 2 && !filters.rgb.checked ? 'الألوان غير مفعّلة لهذه المعالجة. تُحفظ السحابة بشدة الارتداد.' : steps[index].note;
    $('processElapsed').textContent = index >= 0 && index < 4 && duration >= 1000 ? `00:${String(Math.ceil(duration * (1 - part) / 1000)).padStart(2, '0')}` : '';
    $('processLegend').textContent = index < 0 ? 'المسار المسجّل / المسار المخطّط' : index === 0 ? 'المسار المعالج / المسار المخطّط'
      : index === 1 || !filters.rgb.checked ? 'شدة الارتداد' : 'ألوان المشهد';
    paint();
  }

  function renderControl() {
    if (!isGcp) return;
    const valid = !!picker.value && observed.has(picker.value);
    const controlCount = mission.plan.gcps.filter(point => observed.has(point.id) && point.id !== picker.value).length;
    const label = !valid && picker.value ? `${picker.value} لم تُرصد. اختر علامة مرصودة أو أعد الرفع.`
      : !valid ? 'حدد علامة مرصودة لتقييم الدقة. يمكنك تشغيل المعالجة لمراجعة النواقص.' : `${controlCount} للربط · ${picker.value} للتحقق فقط`;
    $('processControlStatus').textContent = label;
    const table = document.createElement('table');
    table.innerHTML = '<thead><tr><th>العلامة</th><th>E</th><th>N</th><th>H</th><th>الاستخدام</th></tr></thead>';
    const body = table.createTBody();
    for (const point of mission.plan.gcps) {
      const ref = controlReference(point), row = body.insertRow();
      const values = [point.id, ref.e.toFixed(3), ref.n.toFixed(3), ref.h.toFixed(3), !observed.has(point.id) ? 'لم تُرصد' : picker.value === point.id ? 'تحقق مستقل' : 'ربط'];
      values.forEach((value, index) => { const cell = row.insertCell(); cell.textContent = value; if (index < 4) cell.dir = 'ltr'; });
    }
    $('controlImportSummary').replaceChildren(table);
  }

  function render() {
    const report = mission.processing;
    $('processSetup').hidden = running || !editing;
    $('processTimeline').hidden = !running && (!report || editing);
    $('processDelivery').hidden = !report || running || editing;
    $('processOpenPreview').hidden = !report || running || editing;
    $<HTMLButtonElement>('runProcessing').disabled = running || !cloud.count;
    $<HTMLButtonElement>('transferLas').disabled = !report?.accepted;
    $<HTMLButtonElement>('s-transfer').querySelector<HTMLButtonElement>('[data-go]')!.disabled = running;
    result.replaceChildren();
    if (!report || running || editing) return;
    result.dataset.status = report.accepted ? 'accepted' : 'review';
    const heading = document.createElement('h3');
    heading.textContent = report.accepted ? 'جاهز للتسليم' : 'راجع نتيجة الرفع';
    const metrics = document.createElement('dl');
    [[ 'النقاط بعد الفلترة', number(report.count) ], ['خطأ السطح', mm(report.surfaceRms)], ...(isGcp ? [['خطأ نقطة التحقق', mm(report.rms)]] : [])].forEach(([label, value]) => {
      const row = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = label; dd.textContent = value; dd.dir = 'ltr'; row.append(dt, dd); metrics.append(row);
    });
    result.append(heading, metrics);
    if (report.issues.length) {
      const list = document.createElement('ul');
      report.issues.map(issueOf).forEach(issue => {
        const li = document.createElement('li'), fix = document.createElement('button');
        li.textContent = issue.text;
        fix.className = 'btn issue-fix';
        fix.textContent = issue.fix === 'setup' ? 'عدّل إعداد المعالجة' : 'أعد الرفع بنفس الخطة';
        fix.onclick = () => $(issue.fix === 'setup' ? 'processReconfigure' : 'resurvey').click();
        li.append(fix); list.append(li);
      });
      result.append(list);
    }
    const lock = $('lasLock'), first = report.issues[0] && issueOf(report.issues[0]);
    lock.hidden = report.accepted;
    lock.textContent = first ? `LAS مقفول: ${first.text}${report.issues.length > 1 ? ` (+${report.issues.length - 1} أسباب أخرى بالأعلى)` : ''}` : '';
  }

  async function runStage(index: number, task: () => void, duration = STEP_MS) {
    showStage(index, 0, duration);
    await nextPaint();
    const start = performance.now();
    task();
    await new Promise<void>(resolve => {
      const tick = () => {
        const part = duration ? Math.min(1, (performance.now() - start) / duration) : 1;
        showStage(index, part, duration);
        if (part === 1) resolve(); else window.setTimeout(tick, 150);
      };
      tick();
    });
  }

  picker.onchange = renderControl;
  $('controlCsv').onclick = () => {
    const rows = mission.plan.gcps.map(point => {
      const q = controlReference(point), role = picker.value === point.id ? 'Check' : 'Control';
      return `${point.id},${q.e.toFixed(3)},${q.n.toFixed(3)},${q.h.toFixed(3)},${role},${observed.has(point.id)}`;
    });
    download(['id,E,N,H,role,observed', ...rows].join('\n'), 'FIELDLAB-control.csv', 'text/csv');
  };
  $('processOpenPreview').onclick = () => openCloudViewer(ctx);
  $('transferLas').onclick = () => downloadMissionLas(mission);
  $('missionReportPdf').onclick = async () => {
    const button = $<HTMLButtonElement>('missionReportPdf'); button.disabled = true;
    try {
      const { downloadMissionReport } = await import('./mission-report');
      await downloadMissionReport(mission);
    } catch { ctx.toast('تعذّر تجهيز تقرير PDF. حاول مرة أخرى.'); }
    finally { button.disabled = false; }
  };
  $('processReconfigure').onclick = () => { editing = true; renderControl(); render(); showStage(-1); };
  $('resurvey').onclick = () => {
    const replacement = newMission(`${mission.project}_rescan_${Date.now().toString().slice(-6)}`, mission.device, mission.world, mission.scenario);
    replacement.prep = { ...mission.prep }; replacement.plan = structuredClone(mission.plan);
    ctx.mission = replacement; ctx.go('plan');
  };

  $('runProcessing').onclick = async () => {
    if (running || !cloud.count) return;
    running = true;
    const previous = mission.processing, previousOffice = { ...mission.office }, previousCheck = mission.plan.checkPointId;
    const options: ProcessingOptions = { moving: filters.moving.checked, weak: filters.weak.checked, rgb: !!cloud.rgb && filters.rgb.checked };
    if (isGcp) {
      mission.plan.checkPointId = picker.value || undefined;
      mission.office.gcpRole = Object.fromEntries(mission.plan.gcps.map(point => [point.id, !observed.has(point.id) ? 'off' : point.id === picker.value ? 'check' : 'control']));
    }
    render();
    try {
      let cloudStats: ReturnType<typeof generateMissionCloud>;
      await runStage(0, () => { poses = calculateMissionPose(mission); });
      await runStage(1, () => { cloudStats = generateMissionCloud(mission, poses, options, ctx.baked); sample = previewReturns(mission, poses, options); });
      await runStage(2, () => {}, options.rgb ? STEP_MS : 1);
      await runStage(3, () => {
        mission.office.cleaned = options.moving;
        mission.processing = { ...assessProcessing(mission, poses, options, cloudStats.count, cloudStats.surfaceRms), processedAt: Date.now() };
      });
      await saveProject(mission);
      editing = false; running = false; render(); showStage(4);
    } catch {
      mission.processing = previous; mission.office = previousOffice; mission.plan.checkPointId = previousCheck;
      poses = bestPoses(mission); running = false; render(); showStage(-1);
      result.textContent = 'تعذّرت المعالجة أو حفظ النتيجة. يمكنك المحاولة مرة أخرى.';
    }
  };
  if (mission.processing) sample = previewReturns(mission, poses, mission.processing.options);
  renderControl(); render(); showStage(mission.processing ? 4 : -1);
  ctx.frame = () => {
    const idealWidth = Math.round(canvas.clientWidth * Math.min(devicePixelRatio, 1.5));
    if (performance.now() - lastCanvasPaint > 120 && canvas.width !== idealWidth) paint();
  };
}
