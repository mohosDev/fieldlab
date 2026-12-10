// Release channel: production shows only finished trainings; dev shows everything we're building.
export const DEV = import.meta.env.VITE_CHANNEL === 'dev';
