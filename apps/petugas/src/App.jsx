import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from '@shared/lib/auth.jsx';
import StaffLayout from './components/StaffLayout.jsx';
import Login from './pages/Login.jsx';
import AdminDashboard from './pages/AdminDashboard.jsx';
import StaffAccounts from './pages/StaffAccounts.jsx';
import TechDashboard from './pages/TechDashboard.jsx';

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
          path="/dashboard/teknisi"
          element={
            <ProtectedRoute role="teknisi">
              <TechDashboard />
            </ProtectedRoute>
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
