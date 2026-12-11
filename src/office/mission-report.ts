import { bestPoses, type Mission } from '../app/mission';
import { apply } from '../core/slam/georef';
import { gcpMeasured } from '../core/slam/control-observation';
import { BASE_RADIO } from '../devices/training-base';
import { fmtTime } from '../app/ctx';
import { download } from './delivery';
import { controlReference, issueOf } from './processing';
import { drawProcessingPreview, previewReturns, type Return } from './processing-preview';

const WIDTH = 1190, HEIGHT = 1684;
// Hosam DS v0.3 on paper: ink borders, solid offset shadows, lime for the one status, Thmanyah bold for titles.
const ink = '#0b0b0b', muted = '#4a4a45', pale = '#f5f5ef', accent = '#b8f03c', amber = '#ffc83d';
const SANS = '"Thmanyah Sans", "IBM Plex Sans Arabic", Arial, sans-serif', MONO = '"IBM Plex Mono", monospace';
let logo: HTMLImageElement | null = null;
async function loadBrand() {
  await Promise.all([`700 28px ${SANS}`, `400 28px ${SANS}`, `28px ${MONO}`].map((f) => document.fonts.load(f, 'بُعد 0123').catch(() => [])));
  if (logo) return;
  const img = new Image(); img.src = `${import.meta.env.BASE_URL}branding/bud/bud-primary.svg`;
  try { await img.decode(); logo = img; } catch { logo = null; }
}
const count = (n: number) => n.toLocaleString('en-US');
const millimetres = (n: number | null) => n === null ? '—' : `${(n * 1000).toFixed(1)} mm`;

function pdf(images: Uint8Array[]): Blob {
  const encoded = new TextEncoder(), parts: BlobPart[] = [], offsets = [0];
  let offset = 0;
  const add = (value: string | Uint8Array) => {
    const bytes = typeof value === 'string' ? encoded.encode(value) : new Uint8Array(value);
    parts.push(bytes); offset += bytes.byteLength;
  };
  const object = (id: number, ...values: (string | Uint8Array)[]) => {
    offsets[id] = offset; add(`${id} 0 obj\n`); values.forEach(add); add('\nendobj\n');
  };
  add('%PDF-1.4\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Count ${images.length} /Kids [${images.map((_, index) => `${3 + index * 3} 0 R`).join(' ')}] >>`);
  images.forEach((image, index) => {
    const page = 3 + index * 3, content = 'q\n595 0 0 842 0 0 cm\n/Sheet Do\nQ\n';
    object(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Sheet ${page + 1} 0 R >> >> /Contents ${page + 2} 0 R >>`);
    object(page + 1, `<< /Type /XObject /Subtype /Image /Width ${WIDTH} /Height ${HEIGHT} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.byteLength} >>\nstream\n`, image, '\nendstream');
    object(page + 2, `<< /Length ${content.length} >>\nstream\n${content}endstream`);
  });
  const xref = offset;
  add(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  offsets.slice(1).forEach(position => add(`${String(position).padStart(10, '0')} 00000 n \n`));
  add(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

function page() {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH; canvas.height = HEIGHT;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, WIDTH, HEIGHT);
  const draw = (value: string, x: number, y: number, size = 28, color = ink, direction: CanvasDirection = 'rtl', bold = false, maxWidth = 1040, family = SANS) => {
    g.font = `${bold && family === SANS ? 700 : 400} ${size}px ${family}`;
    g.direction = direction; g.textAlign = direction === 'rtl' ? 'right' : 'left'; g.fillStyle = color;
    g.fillText(value, x, y, maxWidth);
  };
  const rect = (x: number, y: number, w: number, h: number, color: string) => { g.fillStyle = color; g.fillRect(x,y,w,h); };
  /** Neo-brutal box: solid 6px shadow, fill, 3px ink border. */
  const box = (x: number, y: number, w: number, h: number, fill = '#fff', shadow = 6) => {
    if (shadow) rect(x + shadow, y + shadow, w, h, ink);
    rect(x, y, w, h, fill); g.strokeStyle = ink; g.lineWidth = 3; g.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
  };
  /** Page header: canvas band, logo on the reading-end side, bold title. */
  const header = (title: string, h = 190) => {
    rect(0, 0, WIDTH, h, pale); rect(0, h - 4, WIDTH, 4, ink);
    if (logo) g.drawImage(logo, 56, 24, 180, 180 * 650 / 820);
    draw(title, 1118, h / 2 + 24, 52, ink, 'rtl', true, 820, SANS);
  };
  return { canvas, g, draw, rect, box, header };
}

const ramp = (t: number) => {
  // Blue → green → yellow → red: a print-safe height ramp.
  const stops = [[38, 70, 160], [40, 160, 120], [235, 205, 60], [205, 60, 45]];
  const f = Math.min(.999, Math.max(0, t)) * (stops.length - 1), i = Math.floor(f), k = f - i;
  return `rgb(${stops[i].map((c, n) => Math.round(c + (stops[i + 1][n] - c) * k)).join(',')})`;
};

/** Render the processed cloud for print: oblique (painter-sorted) or top view (highest point wins). */
function cloudImage(sample: Return[], view: 'oblique' | 'top', width: number, height: number) {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#10181a'; g.fillRect(0, 0, width, height);
  // Frame the points themselves, not the whole world view, so the cloud fills the print.
  const v = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const p of sample) { v.x0 = Math.min(v.x0, p.x); v.x1 = Math.max(v.x1, p.x); v.z0 = Math.min(v.z0, p.z); v.z1 = Math.max(v.z1, p.z); }
  const project = view === 'top' ? (x: number, _y: number, z: number) => ({ x, y: z, depth: 0 })
    : (x: number, y: number, z: number) => ({ x: .83 * x - .55 * z, y: .3 * x + .45 * z - .84 * y, depth: .55 * x + .83 * z });
  let lo = Infinity, hi = -Infinity;
  for (const p of sample) { lo = Math.min(lo, p.y); hi = Math.max(hi, p.y); }
  const corners = [project(v.x0, lo, v.z0), project(v.x1, lo, v.z0), project(v.x0, lo, v.z1), project(v.x1, lo, v.z1), project(v.x0, hi, v.z0), project(v.x1, hi, v.z1)];
  const minX = Math.min(...corners.map(p => p.x)), maxX = Math.max(...corners.map(p => p.x));
  const minY = Math.min(...corners.map(p => p.y)), maxY = Math.max(...corners.map(p => p.y));
  const pad = 28, scale = Math.min((width - pad * 2) / (maxX - minX), (height - pad * 2) / (maxY - minY));
  const order = sample.map((p, i) => ({ i, key: view === 'top' ? p.y : project(p.x, p.y, p.z).depth })).sort((a, b) => a.key - b.key);
  const size = Math.max(1.2, width / 700), useRgb = sample.some(p => p.color);
  for (const { i } of order) {
    const p = sample[i], q = project(p.x, p.y, p.z);
    g.fillStyle = useRgb && p.color ? p.color : ramp((p.y - lo) / Math.max(.01, hi - lo));
    g.fillRect(width / 2 + (q.x - (minX + maxX) / 2) * scale, height / 2 + (q.y - (minY + maxY) / 2) * scale, size, size);
  }
  if (view === 'top') { // 10 m scale bar
    const bar = 10 * scale; g.fillStyle = '#fff'; g.fillRect(pad, height - pad - 6, bar, 6);
    g.font = '600 20px "IBM Plex Mono", monospace'; g.textAlign = 'left'; g.fillText('10 m', pad, height - pad - 14);
  }
  return { canvas, useRgb, lo, hi };
}

export async function createMissionReport(mission: Mission) {
  const report = mission.processing;
  if (!report) throw new Error('Processing has no result');
  await document.fonts.ready; await loadBrand();
  const first = page();
  const { draw, rect, g, box } = first;
  const footer = (sheet: ReturnType<typeof page>, index: number) => {
    sheet.rect(72, 1556, 1046, 3, ink);
    sheet.draw('بيانات تدريبية من بُعد · SLAM', 1118, 1608, 23, muted);
    sheet.draw(String(index).padStart(2, '0'), 72, 1608, 24, ink, 'ltr', false, 200, MONO);
  };
  first.header('تقرير مهمة الرفع', 250);
  const projectDirection = /[\p{Script=Arabic}]/u.test(mission.project) ? 'rtl' : 'ltr';
  draw(mission.project, 1118, 214, 30, ink, 'rtl', false, 820, projectDirection === 'ltr' ? MONO : SANS);
  const processed = report.processedAt ?? mission.usb?.copiedAt;
  const date = processed ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Riyadh' }).format(processed) : '—';
  const status = report.accepted ? 'مقبول للتسليم' : 'تحتاج النتيجة إلى مراجعة';
  g.font = `700 34px ${SANS}`; const sw = g.measureText(status).width + 56;
  box(1118 - sw, 292, sw, 70, report.accepted ? accent : amber);
  draw(status, 1118 - 28, 340, 34, ink, 'rtl', true);
  draw(date, 72, 338, 24, muted, 'ltr', false, 370, MONO);
  const meta = [
    ['الجهاز', mission.device.name, 'ltr'], ['الموقع', mission.world.name, 'rtl'],
    ['وضع الرفع', mission.plan.method, 'ltr'], ['السيناريو', mission.world.scenarios.find((s) => s.id === mission.scenario)?.name ?? mission.scenario, 'rtl'],
    ['مدة التسجيل', fmtTime(mission.field.duration), 'ltr'], ['المسافة', `${mission.field.traj.distance.toFixed(2)} m`, 'ltr'],
  ] as const;
  meta.forEach(([label, value, dir], index) => {
    const x = index % 2 === 0 ? 606 : 72, y = 396 + Math.floor(index / 2) * 103;
    box(x,y,506,86,'#fff',4); draw(label,x+482,y+32,21,muted);
    draw(value,dir === 'rtl' ? x+482 : x+24,y+68,26,ink,dir,true,460);
  });
  draw('نتائج المعالجة', 1118, 765, 34, ink, 'rtl', true, 1040, SANS);
  const metrics = [
    ['النقاط الخام', count(mission.field.cloud.count)],
    ['بعد الفلترة', count(report.count)],
    ['خطأ السطح', millimetres(report.surfaceRms)],
    [...(mission.plan.method === 'GCP' ? ['خطأ الربط', millimetres(report.rms)] : ['حد خطأ السطح', '< 15 mm'])],
  ];
  metrics.forEach(([label,value], index) => {
    const x = 72 + (3 - index) * 266;
    box(x,792,242,120,index === 0 ? accent : '#fff'); draw(label,x+220,830,22,ink); draw(value,x+20,884,30,ink,'ltr',false,205,MONO);
  });
  draw('مسار الرفع ونقاط المرجع', 1118, 978, 32, ink, 'rtl', true, 1040, SANS);
  const map = document.createElement('canvas'); map.width = 1046; map.height = 425;
  drawProcessingPreview(map, mission, bestPoses(mission), 0, 1, [], true); rect(78,1016,1046,425,ink); g.drawImage(map,72,1010); g.strokeStyle = ink; g.lineWidth = 3; g.strokeRect(73.5,1011.5,1043,422);
  const mapLegend = mission.plan.method === 'RTK' ? 'المسار المعالج بالأخضر. الدائرة الزرقاء BASE-01 موقع المحطة المرجعية.'
    : mission.plan.method === 'GCP' ? 'المسار المعالج بالأخضر، والمثلثات نقاط الربط المرصودة.'
      : 'المسار المعالج بالأخضر. المسار المخطط بخط متقطع.';
  draw(mapLegend,1118,1485,23,muted);
  footer(first, 1);

  const pages = [first];
  const cloudSheet = page(); pages.push(cloudSheet);
  cloudSheet.header('سحابة النقاط المعالجة');
  const printSample = previewReturns(mission, bestPoses(mission), report.options, 160_000);
  const oblique = cloudImage(printSample, 'oblique', 1046, 620), top = cloudImage(printSample, 'top', 1046, 560);
  cloudSheet.draw('منظور مائل', 1118, 230, 28, ink, 'rtl', true); cloudSheet.box(72, 244, 1046, 616, ink); cloudSheet.g.drawImage(oblique.canvas, 0, 0, 1046, 620, 75, 247, 1040, 610);
  cloudSheet.draw('مسقط علوي', 1118, 912, 28, ink, 'rtl', true); cloudSheet.box(72, 926, 1046, 556, ink); cloudSheet.g.drawImage(top.canvas, 0, 0, 1046, 560, 75, 929, 1040, 550);
  const scaleNote = oblique.useRgb ? 'اللون: ألوان المشهد المسجّلة من CAMERA.'
    : `اللون: الارتفاع من ${oblique.lo.toFixed(1)} m (أزرق) إلى ${oblique.hi.toFixed(1)} m (أحمر).`;
  cloudSheet.draw(`${scaleNote} العرض عينة ${count(printSample.length)} نقطة من ${count(report.count)}.`, 1118, 1530, 22, muted);
  if (!oblique.useRgb) for (let i = 0; i < 240; i++) { cloudSheet.g.fillStyle = ramp(i / 239); cloudSheet.g.fillRect(72 + i, 1500, 1, 16); }
  footer(cloudSheet, 2);
  const newQualityPage = () => {
    const sheet = page(); pages.push(sheet);
    sheet.header('تفاصيل المعالجة');
    footer(sheet, pages.length);
    return sheet;
  };
  let quality = newQualityPage(), y = 225;
  const space = (needed: number) => { if (y + needed > 1505) { quality = newQualityPage(); y = 225; } };
  const paragraph = (value: string) => {
    const words = value.split(/\s+/), lines: string[] = [];
    quality.g.font = `400 27px ${SANS}`;
    let line = '';
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (line && quality.g.measureText(next).width > 1000) { lines.push(line); line = word; }
      else line = next;
    }
    if (line) lines.push(line);
    for (const part of lines) { space(42); quality.draw(part,1118,y,27); y += 42; }
  };
  paragraph(`الفلاتر: الأجسام المتحركة ${report.options.moving ? 'مفعّل' : 'متوقف'}، الارتدادات الضعيفة ${report.options.weak ? 'مفعّل' : 'متوقف'}، ألوان المشهد ${report.options.rgb ? 'مفعّلة' : 'متوقفة'}.`);
  paragraph(`Threshold: الارتدادات الأضعف من شدة 0.08 تُستبعد عند تفعيل فلتر الارتدادات الضعيفة. النقاط الخام ${count(mission.field.cloud.count)}، بعد الفلترة ${count(report.count)}، وخطأ السطح ${millimetres(report.surfaceRms)}.`);
  paragraph('حدود التسليم: خطأ الربط أقل من 10 مم، وخطأ السطح أقل من 15 مم. القياسات والإحداثيات تخص سيناريو المحاكاة.');
  if (mission.plan.method === 'RTK' && mission.plan.base) {
    const base = mission.plan.base;
    y += 34; quality.draw('المحطة المرجعية · BASE-01',1118,y,33,ink,'rtl',true,1040,SANS); y += 53;
    quality.draw(`E ${base.e.toFixed(3)}   N ${base.n.toFixed(3)}   H ${base.h.toFixed(3)} m`,72,y,28,ink,'ltr'); y += 49;
    quality.draw(`${BASE_RADIO.frequency} MHz / ${BASE_RADIO.protocol} / Fixed epochs ${mission.field.gnssFix.length}`,72,y,26,muted,'ltr'); y += 49;
  }
  if (mission.plan.method === 'GCP') {
    y += 34; quality.draw('علامات الربط',1118,y,33,ink,'rtl',true,1040,SANS); y += 56;
    for (const mark of mission.plan.gcps) {
      space(72);
      const reference = controlReference(mark), role = mission.office.gcpRole[mark.id], found = mission.field.obs.findIndex(o => o.id === mark.id);
      quality.box(72,y-38,1040,60,'#fff',4);
      quality.draw(mark.id,94,y,25,ink,'ltr',true,140);
      quality.draw(`E ${reference.e.toFixed(3)}   N ${reference.n.toFixed(3)}   H ${reference.h.toFixed(3)}`,250,y,24,ink,'ltr',false,520);
      let status = found < 0 ? 'لم تُرصد' : role === 'check' ? 'تحقق مستقل' : role === 'control' ? 'ربط' : 'غير مستخدمة';
      if (role === 'check' && found >= 0 && mission.office.fit && bestPoses(mission)[mission.field.obs[found].pose]) {
        const value = apply(mission.office.fit, gcpMeasured(mission, found, bestPoses(mission)));
        status += ` · ${millimetres(Math.hypot(reference.e - value.e, reference.n - value.n, reference.h - value.h))}`;
      }
      quality.draw(status,1096,y,23,ink,'rtl',false,294); y += 69;
    }
  }
  if (report.issues.length) {
    space(106); y += 42; quality.draw('الملاحظات قبل التسليم',1118,y,33,ink,'rtl',true,1040,SANS); y += 54;
    report.issues.map(issueOf).forEach((issue, index) => { paragraph(`${index + 1}. ${issue.text}`); y += 13; });
  }
  const bytes = await Promise.all(pages.map(async ({ canvas }) => {
    const blob = await new Promise<Blob>((resolve,reject) => canvas.toBlob(result => result ? resolve(result) : reject(new Error('PDF page rendering failed')), 'image/jpeg', .94));
    return new Uint8Array(await blob.arrayBuffer());
  }));
  return pdf(bytes);
}

export async function downloadMissionReport(mission: Mission) {
  const name = mission.project.replace(/[^\p{L}\p{N}_-]/gu, '_');
  download(await createMissionReport(mission), `${name}_mission-report.pdf`, 'application/pdf');
}

/** One-page assessment sheet: score, per-part bars, the two accuracy numbers and the trainer notes. */
export async function createAssessmentReport(mission: Mission, score: { total: number; accuracy: number | null; parts: { name: string; got: number; max: number }[]; notes: string[] }, rawDrift: number) {
  await document.fonts.ready; await loadBrand();
  const sheet = page(), { draw, box, rect, g } = sheet;
  sheet.header('تقييم مهمة الرفع', 250);
  const direction = /[\p{Script=Arabic}]/u.test(mission.project) ? 'rtl' : 'ltr';
  draw(mission.project, 1118, 214, 30, ink, 'rtl', false, 820, direction === 'ltr' ? MONO : SANS);
  // score block
  const accepted = !!mission.processing?.accepted;
  box(72, 300, 360, 230, accent);
  draw(String(score.total), 96, 450, 150, ink, 'ltr', false, 300, MONO);
  draw('/100', 330, 450, 36, ink, 'ltr', false, 100, MONO);
  draw(accepted ? 'النتيجة مقبولة للتسليم' : 'النتيجة محتاجة مراجعة قبل التسليم', 1118, 350, 36, ink, 'rtl', true, 640);
  const facts = [
    ['الجهاز', mission.device.name], ['الموقع', mission.world.name], ['وضع الرفع', mission.plan.method],
    ['التاريخ', new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(mission.processing?.processedAt ?? Date.now())],
  ];
  facts.forEach(([label, value], i) => { const y = 410 + i * 34; draw(label, 1118, y, 22, muted); draw(value, 470, y, 22, ink, 'ltr', false, 460, /[\p{Script=Arabic}]/u.test(value) ? SANS : MONO); });
  // parts
  draw('توزيع الدرجة', 1118, 610, 34, ink, 'rtl', true);
  score.parts.forEach((p, i) => {
    const y = 640 + i * 70, r = p.max ? p.got / p.max : 0;
    box(72, y, 1046, 56, '#fff', 4);
    draw(p.name, 1096, y + 37, 24, ink, 'rtl', false, 420);
    draw(`${p.got}/${p.max}`, 96, y + 37, 24, ink, 'ltr', true, 120, MONO);
    rect(220, y + 20, 420, 16, pale); g.strokeStyle = ink; g.lineWidth = 2; g.strokeRect(220, y + 20, 420, 16);
    rect(640 - 420 * r, y + 20, 420 * r, 16, r >= 1 ? accent : r < .5 ? amber : '#d8f59a');
  });
  let y = 640 + score.parts.length * 70 + 40;
  const metric = (label: string, value: string, x: number) => { box(x, y, 506, 100, '#fff', 4); draw(label, x + 482, y + 38, 22, muted); draw(value, x + 24, y + 82, 34, ink, 'ltr', true, 460, MONO); };
  metric('الدقة النهائية', score.accuracy === null ? '—' : `${(score.accuracy * 100).toFixed(1)} cm`, 606);
  metric('دريفت خام (قبل التصحيح)', `${(rawDrift * 100).toFixed(1)} cm`, 72);
  y += 160;
  draw('ملاحظات المدرب', 1118, y, 34, ink, 'rtl', true); y += 50;
  g.font = `400 24px ${SANS}`;
  for (const note of score.notes) {
    const words = note.split(/\s+/); let line = '';
    const lines: string[] = [];
    for (const w of words) { const next = line ? `${line} ${w}` : w; if (line && g.measureText(next).width > 990) { lines.push(line); line = w; } else line = next; }
    if (line) lines.push(line);
    if (y + lines.length * 36 > 1530) break;
    rect(1106, y - 16, 12, 12, note.startsWith('✓') ? accent : ink);
    for (const l of lines) { draw(l, 1090, y, 24, ink, 'rtl', false, 1000); y += 36; }
    y += 8;
  }
  sheet.rect(72, 1556, 1046, 3, ink);
  sheet.draw('بيانات تدريبية من بُعد · SLAM', 1118, 1608, 23, muted);
  const blob = await new Promise<Blob>((resolve, reject) => sheet.canvas.toBlob(b => b ? resolve(b) : reject(new Error('PDF page rendering failed')), 'image/jpeg', .94));
  return pdf([new Uint8Array(await blob.arrayBuffer())]);
}

export async function downloadAssessment(mission: Mission, score: Parameters<typeof createAssessmentReport>[1], rawDrift: number) {
  const name = mission.project.replace(/[^\p{L}\p{N}_-]/gu, '_');
  download(await createAssessmentReport(mission, score, rawDrift), `${name}_assessment.pdf`, 'application/pdf');
}
