import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from '@shared/lib/auth.jsx';
import StaffLayout from './components/StaffLayout.jsx';
import ErrorBoundary from '@shared/components/ErrorBoundary.jsx';
import NotFound from '@shared/components/NotFound.jsx';
const Login = lazy(() => import('./pages/Login.jsx'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard.jsx'));
const StaffAccounts = lazy(() => import('./pages/StaffAccounts.jsx'));
const DatabaseViewer = lazy(() => import('./pages/DatabaseViewer.jsx'));
const TechDashboard = lazy(() => import('./pages/TechDashboard.jsx'));

function PageFallback() {
  return (
    <div className="page-loader" role="status" aria-live="polite">
      <span className="spinner" />
      <p>Memuat halaman…</p>
    </div>
  );
}

function FullScreenLoader() {
  return (
    <div className="page-loader">
      <span className="spinner" />
      <p>Memuat Portal Petugas…</p>
    </div>
  );
}

function ProtectedRoute({ role, children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullScreenLoader />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (role && user.role !== role) {
    return <Navigate to={user.role === 'admin' ? '/dashboard' : '/dashboard/teknisi'} replace />;
  }
  return children;
}

export default function App() {
  return (
    <ErrorBoundary>
      <Suspense fallback={<PageFallback />}>
      <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<StaffLayout />}>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute role="admin">
              <AdminDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/akun"
          element={
            <ProtectedRoute role="admin">
              <StaffAccounts />
            </ProtectedRoute>
          }
        />
        <Route
          path="/database"
          element={
            <ProtectedRoute role="admin">
              <DatabaseViewer />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard/teknisi"
          element={
            <ProtectedRoute role="teknisi">
              <TechDashboard />
            </ProtectedRoute>
          }
        />
      </Route>
      <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
    </ErrorBoundary>
  );
}
