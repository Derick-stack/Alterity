// What Meridian proposed and did on this device, newest last. Its own file so Settings can show and clear it
// without loading Meridian.
export const LOG_KEY = 'alterity-ai-actions';
export function readLog() { try { return JSON.parse(localStorage.getItem(LOG_KEY) || '[]'); } catch { return []; } }
export const clearLog = () => { try { localStorage.removeItem(LOG_KEY); } catch { /* nothing kept */ } };
