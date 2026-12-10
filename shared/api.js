const jsonHeaders = { 'Content-Type': 'application/json' };

async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(path, { credentials: 'same-origin', ...options });
  } catch (cause) {
    // Jaringan putus atau server tidak terjangkau. Penanda `offline` dipakai
    // form warga untuk menyimpan draf, bukan untuk menampilkan error biasa.
    const error = new Error('Tidak dapat menghubungi server. Periksa koneksi Anda lalu coba lagi.');
    error.offline = true;
    error.cause = cause;
    throw error;
  }
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }
  if (!res.ok) {
    const error = new Error(data.error || `Permintaan gagal (${res.status}).`);
    error.status = res.status;
    throw error;
  }
  return data;
}

export const api = {
  stats: () => request('/api/public/stats'),
  reports: (params = {}) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const suffix = query.toString();
    return request(`/api/public/reports${suffix ? `?${suffix}` : ''}`);
  },
  track: (code) => request(`/api/public/track/${encodeURIComponent(code)}`),
  unlockReport: (code, pin) =>
    request(`/api/public/track/${encodeURIComponent(code)}/unlock`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ pin }),
    }),
  reportComments: (code, pin) =>
    request(
      `/api/public/reports/${encodeURIComponent(code)}/comments${pin ? `?pin=${encodeURIComponent(pin)}` : ''}`
    ),
  postComment: (code, payload) =>
    request(`/api/public/reports/${encodeURIComponent(code)}/comments`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify(payload),
    }),
  rateReport: (code, payload) =>
    request(`/api/public/reports/${encodeURIComponent(code)}/rating`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify(payload),
    }),
  transparency: () => request('/api/public/transparency'),
  myData: (code) => request(`/api/public/track/${encodeURIComponent(code)}/my-data`),
  eraseData: (code, confirm) =>
    request(`/api/public/track/${encodeURIComponent(code)}/erase`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ confirm }),
    }),
  similarReports: (params = {}) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const suffix = query.toString();
    return request(`/api/public/reports/similar${suffix ? `?${suffix}` : ''}`);
  },
  supportReport: (code, payload = {}) =>
    request(`/api/public/reports/${encodeURIComponent(code)}/support`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify(payload),
    }),
  createReport: (formData) => request('/api/reports', { method: 'POST', body: formData }),
  requestWaCode: (phone) =>
    request('/api/public/verify/request', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ phone }),
    }),
  confirmWaCode: (phone, code) =>
    request('/api/public/verify/confirm', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ phone, code }),
    }),

  // Akun warga kota (wajib untuk laporan privat).
  residentMe: () => request('/api/resident/me'),
  residentRegister: (payload) =>
    request('/api/resident/register', { method: 'POST', headers: jsonHeaders, body: JSON.stringify(payload) }),
  residentLogin: (payload) =>
    request('/api/resident/login', { method: 'POST', headers: jsonHeaders, body: JSON.stringify(payload) }),
  residentLogout: () => request('/api/resident/logout', { method: 'POST' }),
  residentReports: () => request('/api/resident/reports'),

  me: () => request('/api/auth/me'),
  login: (email, password) =>
    request('/api/auth/login', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ email, password }) }),
  demoLogin: (role) =>
    request('/api/auth/demo', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ role }) }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),

  adminOverview: (params = {}) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const suffix = query.toString();
    return request(`/api/admin/reports${suffix ? `?${suffix}` : ''}`);
  },
  adminTechnicians: () => request('/api/admin/technicians'),
  adminReport: (id) => request(`/api/admin/reports/${id}`),
  adminPatchReport: (id, payload) =>
    request(`/api/admin/reports/${id}`, { method: 'PATCH', headers: jsonHeaders, body: JSON.stringify(payload) }),
  adminDeleteReport: (id) => request(`/api/admin/reports/${id}`, { method: 'DELETE' }),
  adminReportDuplicates: (id) => request(`/api/admin/reports/${id}/duplicates`),
  adminMergeReport: (id, duplicateId) =>
    request(`/api/admin/reports/${id}/merge`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ duplicateId }),
    }),
  adminAssign: (id, technicianId) =>
    request(`/api/admin/reports/${id}/assign`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ technicianId }),
    }),

  adminDatabase: () => request('/api/admin/database'),
  adminDatabaseRows: (table, params = {}) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') query.set(key, value);
    });
    const suffix = query.toString();
    return request(`/api/admin/database/${encodeURIComponent(table)}${suffix ? `?${suffix}` : ''}`);
  },

  adminSyncHealth: () => request('/api/admin/sync'),
  adminSyncRetry: () => request('/api/admin/sync/retry', { method: 'POST' }),

  adminUsers: () => request('/api/admin/users'),
  adminCreateUser: (payload) =>
    request('/api/admin/users', { method: 'POST', headers: jsonHeaders, body: JSON.stringify(payload) }),
  adminUpdateUser: (id, payload) =>
    request(`/api/admin/users/${id}`, { method: 'PATCH', headers: jsonHeaders, body: JSON.stringify(payload) }),
  adminResetPassword: (id, password) =>
    request(`/api/admin/users/${id}/reset-password`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ password }),
    }),

  techOverview: () => request('/api/tech/reports'),
  techStart: (id) => request(`/api/tech/reports/${id}/start`, { method: 'POST' }),
  techComplete: (id, formData) => request(`/api/tech/reports/${id}/complete`, { method: 'POST', body: formData }),
};
