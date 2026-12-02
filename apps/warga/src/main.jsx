import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AuthProvider } from '@shared/lib/auth.jsx';
import '@shared/styles.css';
import '@shared/portal-v2.css';
import '@shared/gov-ui.css';

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((registration) => registration.update().catch(() => {}))
      .catch(() => {});
  });

  // Muat ulang sekali ketika service worker baru mengambil kendali, agar warga
  // langsung melihat versi terbaru tanpa harus membersihkan cache manual.
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  });
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
);
