import { newMission, type Mission } from './mission';
import { DEVICES, WORLDS_BY_DEVICE } from '../devices/catalog';

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('fieldlab-projects', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('projects', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export interface SavedProject { id: string; name: string; updated: number; deleted?: number; mission: Mission }
export async function saveProject(mission: Mission) {
  const db = await database();
  const cloud = mission.field.cloud;
  const snapshot = { ...mission, field: { ...mission.field, device: null, traj: { truth: mission.field.traj.truth, est: mission.field.traj.est, distance: mission.field.traj.distance }, cloud: {
    local: cloud.local.slice(0, cloud.count * 3), intensity: cloud.intensity.slice(0, cloud.count),
    pose: cloud.pose.slice(0, cloud.count), dyn: cloud.dyn.slice(0, cloud.count), rgb: cloud.rgb?.slice(0, cloud.count * 3), count: cloud.count,
  } } };
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('projects', 'readwrite');
      transaction.objectStore('projects').put({ id: mission.project, name: mission.project, updated: Date.now(), mission: snapshot });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally { db.close(); }
}
export async function savedProjects(archived = false): Promise<SavedProject[]> {
  const db = await database();
  try { return await new Promise((resolve, reject) => {
    const request = db.transaction('projects').objectStore('projects').getAll();
    request.onsuccess = () => resolve(request.result.filter((project: SavedProject) => Boolean(project.deleted) === archived).sort((a: SavedProject, b: SavedProject) => b.updated - a.updated));
    request.onerror = () => reject(request.error);
  }); } finally { db.close(); }
}
export function restoreProject(saved: SavedProject): Mission {
  const data = saved.mission;
  const device = DEVICES.find(d => d.id === data.device.id)!;
  const world = WORLDS_BY_DEVICE[device.id].find(w => w.id === data.world.id)!;
  const mission = newMission(data.project, device, world, data.scenario);
  const cloud = mission.field.cloud;
  cloud.reserve(data.field.cloud.count);
  cloud.local.set(data.field.cloud.local); cloud.intensity.set(data.field.cloud.intensity);
  cloud.pose.set(data.field.cloud.pose); cloud.dyn.set(data.field.cloud.dyn); cloud.count = data.field.cloud.count;
  if (data.field.cloud.rgb) { cloud.rgb = new Uint8Array(cloud.local.length); cloud.rgb.set(data.field.cloud.rgb); }
  Object.assign(mission.field.traj, data.field.traj);
  const trajectory = mission.field.traj;
  Object.assign(mission, data);
  mission.field = { ...data.field, cloud, traj: trajectory, device: null };
  return mission;
}

/** Soft-delete projects, preserving their full scan data for the project trash. */
export async function archiveProject(id: string, archived: boolean) {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('projects', 'readwrite'), store = tx.objectStore('projects');
      const request = store.get(id);
      request.onsuccess = () => { if (request.result) store.put({ ...request.result, deleted: archived ? Date.now() : undefined }); };
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
