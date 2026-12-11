import { BASE_RADIO, type TrainingBase } from './training-base';
// SLAM Scanner operating procedure, as a pure state machine (no DOM, no three.js) so it can be unit-tested.
// Ported from the SLAM Scanner Lab capture machine and tightened:
// power MASTER → SENSOR → CAMERA, phone over the device Wi-Fi, Init System on the ground,
// Start with a 15 s standstill, Grab GCP on the mark, Stop → data check, copy to USB.
// shortcut: waits/timings are educational, not from a specific product manual; tune when a real manual is supplied.

export const TIMING = { masterBoot: 5, sensorWarm: 15, init: 2, standstill: 15, grabHold: 1, check: 2 };
export const WIFI = { ssid: 'SLAM-SCANNER-0421', password: '12345678', address: '192.168.95.110:8888' };
export const GRAB_RADIUS = 0.45;
export const FAT32_FILE_LIMIT_MB = 4096;

export type Mode = 'LOCAL' | 'GCP' | 'RTK';
export type State = 'off' | 'booting' | 'warming' | 'powered' | 'initializing' | 'ready' | 'starting' | 'capturing' | 'grabbing' | 'checking' | 'copying';

export interface Env { still: boolean; placed: boolean; outdoor: boolean; x: number; z: number }
export interface Project { id: string; name: string; seconds: number; sizeMB: number; gcps: string[]; camera: boolean; mode: Mode; copied: boolean }
export interface Usb { label: string; format: 'FAT32' | 'exFAT' | 'NTFS'; freeMB: number }
export const USBS: Usb[] = [
  { label: 'USB 32 GB', format: 'FAT32', freeMB: 30_000 },
  { label: 'USB 128 GB', format: 'exFAT', freeMB: 120_000 },
  { label: 'SSD 512 GB', format: 'NTFS', freeMB: 480_000 },
];

export class SlamDevice {
  constructor(readonly integratedPower = false) {}
  clock = 0;
  master = false; sensor = false; camera = false;
  masterAt = 0; sensorAt = 0;
  wifi = false; initialized = false;
  state: State = 'off';
  config = { mode: 'GCP' as Mode, camera: true, gnss: false, carry: 'handheld' as 'handheld' | 'backpack' };
  baseRadioReady = false;
  battery = 100; storageMB = 256_000;
  rtk = { fix: 0 as 0 | 1 | 4 | 5, sats: 0, hdop: 99, corrections: false, held: 0, everFixed: false };
  timer = 0;                 // seconds left in the current timed step
  current: Project | null = null;
  projects: Project[] = [];
  grab: { id: string } | null = null;
  usb: Usb | null = null; copyProgress = 0; copyIds: string[] = [];
  errors = 0;
  hint = 'شغّل MASTER الأول.';
  log: { t: number; text: string; warn?: boolean }[] = [];
  /** Hooks the field stage uses to start/stop sensors and record GCPs. */
  on: { start?: () => void; stop?: () => void; gcp?: (id: string) => void; message?: (text: string, ok: boolean) => void } = {};

  private say(text: string, warn = false) { this.log.unshift({ t: Math.round(this.clock), text, warn }); this.log.length = Math.min(this.log.length, 60); this.on.message?.(text, !warn); }
  no(text: string) { this.errors++; this.hint = text; this.say(text, true); return false; }
  get busy() { return ['initializing', 'starting', 'capturing', 'grabbing', 'checking', 'copying'].includes(this.state); }
  get sensorReady() { return this.sensor && this.clock - this.sensorAt >= TIMING.sensorWarm; }

  /** Receiver power (config.gnss) is separate from corrections, so the button can come before the radio setup. */
  private dropRtk() { this.rtk = { fix: 0, sats: 0, hdop: 99, corrections: false, held: 0, everFixed: false }; }

  power(which: 'master' | 'sensor' | 'camera' | 'gnss') {
    if (which === 'gnss') return this.setGnss(!this.config.gnss);
    if (this.integratedPower && which === 'sensor') return this.no('حساسات Q15 تعمل من MASTER، والكاميرا لها مفتاح CAMERA مستقل.');
    if (this.busy) return this.no('وقّف المشروع واستنى خلاص العملية قبل ما تطفي أي حاجة.');
    if (which === 'master') {
      if (this.master) {
        if (!this.integratedPower && (this.sensor || this.camera)) return this.no('الإطفاء بالعكس: CAMERA ثم SENSOR ثم MASTER.');
        this.master = false; if (this.integratedPower) { this.sensor = false; this.camera = false; } this.config.gnss = false; this.dropRtk(); this.wifi = false; this.initialized = false; this.state = 'off'; this.hint = 'الجهاز مطفي.';
      } else { this.master = true; this.masterAt = this.clock; this.state = 'booting'; this.hint = this.integratedPower ? 'جارٍ تشغيل Q15…' : `MASTER اشتغل. استنى ${TIMING.masterBoot} ثواني وبعدين SENSOR.`; }
    } else if (which === 'sensor') {
      if (this.sensor) { if (this.camera) return this.no('اطفي CAMERA قبل SENSOR.'); this.sensor = false; this.state = 'booting'; this.initialized = false; }
      else {
        if (!this.master || this.clock - this.masterAt < TIMING.masterBoot) return this.no(`ابدأ بـ MASTER واستنى ${TIMING.masterBoot} ثواني قبل SENSOR.`);
        this.sensor = true; this.sensorAt = this.clock; this.state = 'warming'; this.hint = `SENSOR بيسخّن ${TIMING.sensorWarm} ثانية. بعدها CAMERA.`;
      }
    } else {
      if (this.camera) { this.camera = false; this.initialized = false; }
      else { if (!this.sensorReady) return this.no(this.integratedPower ? 'استنى MASTER يكمّل التشغيل قبل CAMERA.' : 'CAMERA بعد ما الـ SENSOR يجهز.'); this.camera = true; this.hint = `اتصل من الموبايل بشبكة ${WIFI.ssid}.`; }
    }
    this.say(`${which.toUpperCase()} ${this[which] ? 'ON' : 'OFF'}`);
    return true;
  }

  connectWifi(ssid: string, password: string) {
    if (!this.sensorReady) return this.no(this.integratedPower ? 'الشبكة بتظهر بعد ما MASTER يجهز.' : 'الشبكة بتظهر بعد ما MASTER و SENSOR يجهزوا.');
    if (ssid !== WIFI.ssid) return this.no('دي مش شبكة الجهاز.');
    if (password !== WIFI.password) return this.no('الباسورد غلط (مكتوب في دليل الجهاز).');
    this.wifi = true; this.hint = 'حط الجهاز على الأرض، واثبت، واضغط Init System.';
    this.say(`Wi-Fi متوصل · افتح ${WIFI.address}`);
    return true;
  }

  setMode(mode: Mode) {
    if (this.busy) return this.no('وقّف المشروع قبل ما تغيّر طريقة العمل.');
    this.config.mode = mode; this.config.gnss = mode === 'RTK' && !this.integratedPower;
    this.config.carry = 'handheld'; this.baseRadioReady = false;
    this.initialized = false; this.rtk.corrections = false;
    this.say(`Mode ${mode} · ${this.config.carry} · GNSS ${this.config.gnss ? 'ON' : 'OFF'}`);
    return true;
  }
  setCamera(on: boolean) { if (this.busy) return this.no('الإعدادات مقفولة أثناء المشروع.'); this.config.camera = on; this.initialized = false; return true; }

  configureBase(base: TrainingBase | undefined, frequency: string, protocol: string) {
    if (this.config.mode !== 'RTK') return false;
    if (!this.config.gnss) return this.no('شغّل GNSS على الجهاز قبل ضبط الراديو.');
    if (this.busy) return this.no('إعدادات الراديو مقفولة أثناء التسجيل.');
    this.baseRadioReady = !!base && frequency === BASE_RADIO.frequency && protocol === BASE_RADIO.protocol;
    this.rtk.corrections = this.config.gnss && this.baseRadioReady;
    this.rtk.held = 0;
    this.rtk.fix = 0;
    this.rtk.everFixed = false;
    return this.baseRadioReady;
  }

  setGnss(on: boolean) {
    if (this.config.mode !== 'RTK') return this.no('GNSS مستخدم في مهام RTK بس.');
    if (this.busy) return this.no('مينفعش تغيّر GNSS أثناء التسجيل.');
    if (on && !this.sensorReady) return this.no('شغّل MASTER واستنى الجاهزية قبل GNSS.');
    this.config.gnss = on;
    this.dropRtk();
    this.rtk.corrections = on && this.baseRadioReady;
    this.say(`GNSS ${on ? 'ON' : 'OFF'}`);
    this.hint = on ? (this.baseRadioReady ? 'استنى Fixed في مكان مكشوف.' : 'افتح Base APP واضبط التردد والبروتوكول.') : 'GNSS مطفي.';
    return true;
  }

  connectCorrections() {
    if (!this.wifi) return this.no('اتصل بالجهاز الأول.');
    if (!this.config.gnss) return this.no('التصحيحات (CORS / NTRIP) محتاجة Mode RTK.');
    this.rtk.corrections = true; this.rtk.held = 0; this.rtk.everFixed = false; this.say('CORS متوصل · DIFF YES. استنى FIX في مكان مكشوف.');
    return true;
  }

  initSystem(env: Env) {
    if (!this.wifi) return this.no('اتصل بشبكة الجهاز من الموبايل الأول.');
    if (this.busy) return this.no('استنى العملية الحالية تخلص.');
    if (this.config.camera && !this.camera) return this.no('الكاميرا مفعّلة في الإعدادات بس مفتاح CAMERA مطفي.');
    if (!env.placed || !env.still) return this.no('حط الجهاز على الأرض وهو ثابت قبل Init System.');
    this.state = 'initializing'; this.timer = TIMING.init; this.hint = 'بيفحص LiDAR و IMU والكاميرا…';
    return true;
  }

  start(name: string, env: Env) {
    if (!this.wifi) return this.no('الموبايل مش متصل بالجهاز.');
    if (!this.initialized || this.state !== 'ready') return this.no('اعمل Init System الأول.');
    if (!name.trim()) return this.no('اكتب اسم المشروع.');
    if (this.config.mode === 'RTK' && this.rtk.fix !== 4) return this.no('استنى RTK FIX (4) قبل Start.');
    if (!env.placed || !env.still) return this.no('ابدأ والجهاز على الأرض ثابت.');
    if (this.battery < 5 || this.storageMB < 500) return this.no('البطارية أو الذاكرة مش كفاية.');
    this.current = { id: `P${this.projects.length + 1}`, name: name.trim(), seconds: 0, sizeMB: 0, gcps: [], camera: this.config.camera && this.camera, mode: this.config.mode, copied: false };
    this.state = 'starting'; this.timer = TIMING.standstill; this.hint = `خليك ثابت ${TIMING.standstill} ثانية. لسه مفيش تسجيل.`;
    this.say('Start · ثبات قبل جمع البيانات');
    return true;
  }

  grabGcp(near: { id: string; d: number } | null, env: Env) {
    if (this.state !== 'capturing') return this.no('Grab GCP متاح أثناء التسجيل بس.');
    if (this.config.mode !== 'GCP') return this.no(`Grab GCP مش مستخدم في Mode ${this.config.mode}.`);
    if (!near || near.d > GRAB_RADIUS) return this.no(`قرّب من العلامة لأقل من ${GRAB_RADIUS * 100} سم.`);
    if (!this.wifi) return this.no('اتصل بالجهاز قبل تأكيد Grab GCP.');
    if (!env.placed || !env.still) return this.no('ضع الجهاز على النقطة واثبت قبل Grab GCP.');
    if (this.current!.gcps.includes(near.id)) return this.no(`${near.id} متسجلة قبل كده.`);
    this.grab = { id: near.id }; this.state = 'grabbing'; this.timer = TIMING.grabHold; this.hint = 'نزّل الجهاز على العلامة واثبت…';
    return true;
  }

  stop() {
    if (this.state !== 'capturing') return this.no('مفيش مشروع بيسجّل.');
    if (!this.wifi) return this.no('الموبايل مش متصل. التسجيل لسه شغال.');
    this.on.stop?.(); this.state = 'checking'; this.timer = TIMING.check; this.hint = 'بيقفل الملفات ويفحص الداتا…';
    return true;
  }

  insertUsb(u: Usb) { if (this.state === 'copying') return this.no('النسخ شغال.'); this.usb = { ...u }; this.say(`${u.label} · ${u.format}`); return true; }
  copy(ids: string[]) {
    if (this.busy) return this.no('استنى العملية الحالية.');
    if (!this.usb) return this.no('دخّل USB الأول.');
    const ps = ids.map((id) => this.projects.find((p) => p.id === id)).filter(Boolean) as Project[];
    if (!ps.length) return this.no('اختار مشروع.');
    if (this.usb.format === 'FAT32' && ps.some((p) => p.sizeMB > FAT32_FILE_LIMIT_MB)) return this.no('FAT32 مايقبلش ملف أكبر من 4 GB. استخدم exFAT أو NTFS.');
    const total = ps.reduce((s, p) => s + p.sizeMB, 0);
    if (total > this.usb.freeMB) return this.no('المساحة على الـ USB مش كفاية.');
    this.copyIds = ps.map((p) => p.id); this.copyProgress = 0; this.state = 'copying'; this.timer = Math.max(3, total / 400);
    this.say(`Copy · ${ps.length} مشروع · ${(total / 1024).toFixed(1)} GB`);
    return true;
  }
  ejectUsb() { if (this.state === 'copying') return this.no('متشيلش الـ USB أثناء النسخ: الملف هيبوظ.'); this.usb = null; return true; }

  tick(dt: number, env: Env) {
    this.clock += dt;
    if (this.state === 'booting' && this.master && !this.sensor && this.clock - this.masterAt >= TIMING.masterBoot) { this.state = 'powered'; if (this.integratedPower) { this.sensor = true; this.sensorAt = this.clock - TIMING.sensorWarm; this.hint = `اتصل بشبكة ${WIFI.ssid} من الهاتف.`; } else this.hint = 'شغّل SENSOR.'; }
    if (this.state === 'warming' && this.sensorReady) { this.state = 'powered'; this.hint = 'شغّل CAMERA واتصل من الموبايل.'; }
    // GNSS: needs open sky + corrections; fixes after holding for a while
    if (this.master && this.config.gnss) {
      if (!env.outdoor) { this.rtk = { ...this.rtk, fix: 0, sats: 3, hdop: 9.9, held: 0 }; }
      else if (!this.rtk.corrections) { this.rtk = { ...this.rtk, fix: 1, sats: 18, hdop: 1.6, held: 0 }; }
      else {
        // first fix needs ambiguity convergence; re-fix after a short outage (trees, eaves) is quick
        this.rtk.held += dt; const fixed = this.rtk.held >= (this.rtk.everFixed ? 2 : 8);
        this.rtk = { ...this.rtk, fix: fixed ? 4 : 5, sats: 24, hdop: fixed ? 0.9 : 1.4, everFixed: this.rtk.everFixed || fixed };
      }
    } else this.dropRtk();

    const timed = this.state === 'initializing' || this.state === 'starting' || this.state === 'grabbing';
    if (timed && (!env.still || !env.placed)) {
      const full = this.state === 'initializing' ? TIMING.init : this.state === 'starting' ? TIMING.standstill : TIMING.grabHold;
      if (this.timer < full - 0.05) { this.errors++; this.hint = 'اتحركت! العدّاد بدأ من الأول.'; this.say(this.hint, true); }
      this.timer = full;
    } else if (this.timer > 0) this.timer -= dt;

    if (this.state === 'copying') this.copyProgress = 1 - Math.max(0, this.timer) / Math.max(3, this.copyIds.reduce((s, id) => s + this.projects.find((p) => p.id === id)!.sizeMB, 0) / 400);

    if (this.timer <= 0 && this.state !== 'capturing') {
      if (this.state === 'initializing') { this.initialized = true; this.state = 'ready'; this.hint = 'Init system successfully! اكتب اسم المشروع واضغط Start.'; this.say('Init system successfully!'); }
      else if (this.state === 'starting') { this.state = 'capturing'; this.hint = 'شيل الجهاز وامشي بهدوء.'; this.say('Start successful · بيسجّل'); this.on.start?.(); }
      else if (this.state === 'grabbing') { const id = this.grab!.id; this.current!.gcps.push(id); this.grab = null; this.state = 'capturing'; this.hint = `✓ ${id}`; this.say(`GCP ${id} اتأكدت`); this.on.gcp?.(id); }
      else if (this.state === 'checking') { const p = this.current!; this.projects.unshift(p); this.current = null; this.state = 'ready'; this.hint = 'Data check successfully!'; this.say(`Data check successfully · ${p.name}`); }
      else if (this.state === 'copying') { for (const id of this.copyIds) this.projects.find((p) => p.id === id)!.copied = true; this.usb!.freeMB -= this.copyIds.reduce((s, id) => s + this.projects.find((p) => p.id === id)!.sizeMB, 0); this.copyProgress = 1; this.state = 'ready'; this.say('Copy · No errors'); }
    }

    if (this.state === 'capturing' || this.state === 'grabbing') {
      const p = this.current!, mbs = (180 + (p.camera ? 300 : 0)) / 60;
      p.seconds += dt; p.sizeMB += mbs * dt; this.storageMB -= mbs * dt;
      this.battery = Math.max(0, this.battery - dt / 54); // ~90 min per battery
      if (this.battery <= 1 || this.storageMB <= 50) { this.say('إيقاف وقائي: البطارية أو الذاكرة خلصت', true); this.state = 'capturing'; this.grab = null; this.stop(); }
    }
  }
}
