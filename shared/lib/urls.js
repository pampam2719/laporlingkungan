// Dua web berjalan di origin yang benar-benar terpisah.
// Development: Vite 5173 (warga -> API 8788) & 5174 (petugas -> API 8787) lewat proxy.
// Produksi: server statis masing-masing di 8080 (warga -> API 8788) & 8081 (petugas -> API 8787),
// dengan database terpisah yang disinkronkan lewat /internal/sync.
const host = typeof window !== 'undefined' ? window.location.hostname : '127.0.0.1';
const protocol = typeof window !== 'undefined' ? window.location.protocol : 'http:';

const devWarga = import.meta.env.VITE_WARGA_URL || 'http://127.0.0.1:5173';
const devPetugas = import.meta.env.VITE_PETUGAS_URL || 'http://127.0.0.1:5174';
const prodWarga = import.meta.env.VITE_WARGA_URL || `${protocol}//${host}:8080`;
const prodPetugas = import.meta.env.VITE_PETUGAS_URL || `${protocol}//${host}:8081`;

export const PUBLIC_APP_URL = import.meta.env.PROD ? prodWarga : devWarga;
export const PUBLIC_HOME_URL = `${PUBLIC_APP_URL}/`;
export const STAFF_APP_URL = import.meta.env.PROD ? prodPetugas : devPetugas;
export const STAFF_LOGIN_URL = `${STAFF_APP_URL}/login`;

export function staffDashboardUrl(role) {
  return `${STAFF_APP_URL}${role === 'admin' ? '/dashboard' : '/dashboard/teknisi'}`;
}
