import type * as THREE from 'three';
import type { MeshBVH } from 'three-mesh-bvh';
import type { Mission } from './mission';
import type { Door } from '../world/site';

export type Screen = 'launcher' | 'newproject' | 'tech' | 'lesson' | 'academy' | 'devices' | 'worlds' | 'briefing' | 'prep' | 'plan' | 'field' | 'transfer' | 'office' | 'report' | 'settings' | 'about';

/** Shared app context handed to every stage module. */
export interface Ctx {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  site: THREE.Group;
  doors: Door[];
  surfaces: THREE.Object3D[];      // raycast targets for ground/placement
  walls: MeshBVH;                  // everything you can't walk through
  baked: { positions: Float32Array; uv: Float32Array; index: Uint32Array; triMat: Uint8Array; keys: string[] };
  mission: Mission | null;
  go(s: Screen): void;
  toast(text: string): void;
  /** per-frame hook of the active stage */
  frame: ((dt: number) => void) | null;
  settings: { quality: string; sens: number };
}

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** localStorage, or an in-memory stand-in where the browser blocks it (sandboxed frames). */
export const ls: Pick<Storage, 'getItem' | 'setItem'> = (() => {
  try { localStorage.getItem('fl'); return localStorage; } catch { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; }
})();
