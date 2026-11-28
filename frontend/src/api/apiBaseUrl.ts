// API base URL, without trailing slash. A single place for the development
// value (previously repeated in 9 files). In production it always comes from
// VITE_API_URL (set in the Netlify build).
const DEV_API_URL = 'http://localhost:3000';

export const API_BASE_URL = (import.meta.env.VITE_API_URL || DEV_API_URL).replace(/\/$/, '');
