import { describe, it, expect } from 'vitest';
import { SlamDevice, WIFI, TIMING, USBS, type Env } from '../src/devices/slam-device';

const still: Env = { still: true, placed: true, outdoor: true, x: 0, z: 0 };
const run = (d: SlamDevice, s: number, env = still) => { for (let t = 0; t < s; t += 0.1) d.tick(0.1, env); };

function bootReady(d = new SlamDevice()) {
  d.power('master'); run(d, TIMING.masterBoot);
  d.power('sensor'); run(d, TIMING.sensorWarm);
  d.power('camera');
  d.connectWifi(WIFI.ssid, WIFI.password);
  d.initSystem(still); run(d, TIMING.init + 0.2);
  return d;
}

describe('SLAM device procedure', () => {
  it('enforces power order MASTER → SENSOR → CAMERA and reverse shutdown', () => {
    const d = new SlamDevice();
    expect(d.power('sensor')).toBe(false);
    d.power('master'); expect(d.power('sensor')).toBe(false); // before boot wait
    run(d, TIMING.masterBoot); expect(d.power('sensor')).toBe(true);
    expect(d.power('camera')).toBe(false); // sensor still warming
    run(d, TIMING.sensorWarm); expect(d.power('camera')).toBe(true);
    expect(d.power('master')).toBe(false); // camera+sensor still on
    expect(d.power('sensor')).toBe(false); // camera first
    expect(d.power('camera') && d.power('sensor') && d.power('master')).toBe(true);
    expect(d.errors).toBe(5);
  });

  it('runs init → start standstill → capture → grab → stop → data check', () => {
    const d = bootReady();
    expect(d.state).toBe('ready');
    let started = 0, gcps: string[] = [];
    d.on = { start: () => started++, gcp: (id) => gcps.push(id) };
    expect(d.start('20261209_Villa', still)).toBe(true);
    run(d, 5); run(d, 0.3, { ...still, still: false }); // moved: counter restarts
    expect(d.state).toBe('starting');
    run(d, TIMING.standstill + 0.2);
    expect(d.state).toBe('capturing'); expect(started).toBe(1);
    expect(d.grabGcp({ id: 'GCP1', d: 0.8 }, still)).toBe(false);
    expect(d.grabGcp({ id: 'GCP1', d: 0.3 }, still)).toBe(true);
    run(d, TIMING.grabHold + 0.2, still);
    expect(gcps).toEqual(['GCP1']);
    run(d, 60, { ...still, placed: false, still: false });
    d.stop(); run(d, TIMING.check + 0.2);
    expect(d.state).toBe('ready');
    expect(d.projects[0].gcps).toEqual(['GCP1']);
    expect(d.projects[0].sizeMB).toBeGreaterThan(400);
  });

  it('RTK needs corrections + open sky before start', () => {
    const d = new SlamDevice(); d.setMode('RTK'); bootReady(d);
    expect(d.start('x', still)).toBe(false);
    d.connectCorrections(); run(d, 9, { ...still, outdoor: false });
    expect(d.rtk.fix).toBe(0);
    run(d, 9); expect(d.rtk.fix).toBe(4);
    expect(d.start('x', still)).toBe(true);
  });

  it('refuses FAT32 for files over 4 GB', () => {
    const d = bootReady();
    d.projects.push({ id: 'P9', name: 'big', seconds: 600, sizeMB: 5000, gcps: [], camera: true, mode: 'GCP', copied: false });
    d.insertUsb(USBS[0]); expect(d.copy(['P9'])).toBe(false);
    d.insertUsb(USBS[1]); expect(d.copy(['P9'])).toBe(true);
    expect(d.ejectUsb()).toBe(false);
    run(d, 20); expect(d.projects.find((p) => p.id === 'P9')!.copied).toBe(true);
  });
});

it('Q15 boots the sensor from MASTER but requires a separate CAMERA press', () => {
  const device = new SlamDevice(true);
  expect(device.power('master')).toBe(true);
  expect(device.camera).toBe(false);
  expect(device.power('camera')).toBe(false);
  expect(device.connectWifi(WIFI.ssid, WIFI.password)).toBe(false);
  run(device, TIMING.masterBoot + .2);
  expect(device.sensorReady).toBe(true);
  expect(device.camera).toBe(false);
  expect(device.power('camera')).toBe(true);
  expect(device.camera).toBe(true);
  expect(device.connectWifi(WIFI.ssid, WIFI.password)).toBe(true);
  expect(device.power('master')).toBe(true);
  expect([device.master, device.sensor, device.camera, device.wifi]).toEqual([false, false, false, false]);
});

 it('GCP confirmation requires the device on the mark and resets its hold after movement', () => {
  const d = bootReady(); d.start('GCP procedure', still); run(d, TIMING.standstill + .2);
  expect(d.grabGcp({ id: 'G1', d: .2 }, { ...still, placed: false })).toBe(false);
  expect(d.current!.gcps).toEqual([]);
  expect(d.grabGcp({ id: 'G1', d: .2 }, still)).toBe(true);
  run(d, .5); run(d, .1, { ...still, still: false });
  expect(d.current!.gcps).toEqual([]);
  run(d, TIMING.grabHold + .2);
  expect(d.current!.gcps).toEqual(['G1']);
  expect(d.grabGcp({ id: 'G1', d: .2 }, still)).toBe(false);
});

describe('Q15 GNSS button and Base APP', () => {
  const base = { x: 0, y: 0, z: 0, e: 0, n: 0, h: 0 };
  function rtkQ15() { const d = new SlamDevice(true); d.setMode('RTK'); d.power('master'); run(d, TIMING.masterBoot + .2); return d; }

  it('needs MASTER ready before GNSS, and GNSS before the radio', () => {
    const d = new SlamDevice(true); d.setMode('RTK');
    expect(d.power('gnss')).toBe(false);                       // MASTER off
    d.power('master'); expect(d.power('gnss')).toBe(false);    // still booting
    run(d, TIMING.masterBoot + .2);
    expect(d.configureBase(base, '450.125', 'RTCM 3.2')).toBe(false); // receiver off
    expect(d.power('gnss')).toBe(true); expect(d.config.gnss).toBe(true);
    expect(d.rtk.corrections).toBe(false);                     // no radio yet
    expect(d.configureBase(base, '450.250', 'RTCM 3.2')).toBe(false); // wrong frequency
    expect(d.configureBase(base, '450.125', 'RTCM 3.2')).toBe(true);
    expect(d.rtk.corrections).toBe(true);
    run(d, 9); expect(d.rtk.fix).toBe(4);
  });

  it('drops corrections and Fixed at once when GNSS or MASTER goes off, and re-fixes after power on', () => {
    const d = rtkQ15(); d.power('gnss'); d.configureBase(base, '450.125', 'RTCM 3.2'); run(d, 9);
    expect(d.rtk.fix).toBe(4);
    d.power('gnss'); expect([d.rtk.fix, d.rtk.corrections]).toEqual([0, false]);
    d.power('gnss'); expect(d.rtk.corrections).toBe(true);     // radio settings stay in the receiver
    run(d, 9); expect(d.rtk.fix).toBe(4);
    run(d, 1, { ...still, outdoor: false }); expect(d.rtk.fix).toBe(0); // blocked sky
    run(d, 3); expect(d.rtk.fix).toBe(4);                      // quick re-fix
    d.power('master'); expect([d.config.gnss, d.rtk.fix, d.rtk.corrections]).toEqual([false, 0, false]);
  });

  it('GNSS stays as it is while recording', () => {
    const d = rtkQ15(); d.power('gnss'); d.configureBase(base, '450.125', 'RTCM 3.2'); run(d, 9);
    d.power('camera'); d.connectWifi(WIFI.ssid, WIFI.password); d.initSystem(still); run(d, TIMING.init + .2);
    expect(d.start('rtk', still)).toBe(true);
    expect(d.power('gnss')).toBe(false); expect(d.config.gnss).toBe(true);
    expect(d.configureBase(base, '451.500', 'CMR+')).toBe(false); expect(d.rtk.corrections).toBe(true);
  });
});
