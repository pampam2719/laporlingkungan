const jsonHeaders = { 'Content-Type': 'application/json' };

async function request(path, options = {}) {
  const res = await fetch(path, { credentials: 'same-origin', ...options });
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
    request(`/api/public/reports/${encodeURIComponent(code)}/comments`, {
      headers: pin ? { 'x-access-pin': String(pin) } : undefined,
    }),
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

  me: () => request('/api/auth/me'),
  authConfig: () => request('/api/auth/config'),
  login: (email, password) =>
    request('/api/auth/login', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ email, password }) }),
  demoLogin: (role) =>
    request('/api/auth/demo', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ role }) }),
  changePassword: (currentPassword, newPassword) =>
    request('/api/auth/change-password', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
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
  adminComments: (id) => request(`/api/admin/reports/${id}/comments`),
  adminPostComment: (id, body) =>
    request(`/api/admin/reports/${id}/comments`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ body }),
    }),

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
  techComments: (id) => request(`/api/tech/reports/${id}/comments`),
  techPostComment: (id, body) =>
    request(`/api/tech/reports/${id}/comments`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ body }),
    }),
};
