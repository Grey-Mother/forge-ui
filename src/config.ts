declare global {
  interface Window {
    /** Written by /config.js at container start. */
    __FORGE_CONFIG__?: { apiBaseUrl?: string };
  }
}

/** Runtime config wins, so one built image runs on any host; Vite env is the dev fallback. */
export const config = {
  apiBaseUrl: window.__FORGE_CONFIG__?.apiBaseUrl || import.meta.env.VITE_API_BASE_URL || '',
};
