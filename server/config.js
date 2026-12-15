import os from 'node:os';

export const port = Number(process.env.PORT || 3000);
export const debug = process.env.DEBUG === '1';

export function getLocalIp() {
  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries || []) {
      if (entry.family === 'IPv4' && !entry.internal) return entry.address;
    }
  }
  return 'localhost';
}
