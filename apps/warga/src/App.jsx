import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import PortalLayout from '@shared/components/Layout.jsx';
import ErrorBoundary from '@shared/components/ErrorBoundary.jsx';
import NotFound from '@shared/components/NotFound.jsx';

const Home = lazy(() => import('./pages/Home.jsx'));
const ReportNew = lazy(() => import('./pages/ReportNew.jsx'));
const ReportProof = lazy(() => import('./pages/ReportProof.jsx'));
const Track = lazy(() => import('./pages/Track.jsx'));
const ComplaintMap = lazy(() => import('./pages/ComplaintMap.jsx'));
const PublicInfo = lazy(() => import('./pages/PublicInfo.jsx'));
const MyReports = lazy(() => import('./pages/MyReports.jsx'));
const WargaKota = lazy(() => import('./pages/WargaKota.jsx'));
const Transparency = lazy(() => import('./pages/Transparency.jsx'));

function PageFallback() {
  return (
    <div className="page-loader" role="status" aria-live="polite">
      <span className="spinner" />
      <p>Memuat halaman…</p>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route element={<PortalLayout />}>
          <Route path="/" element={<Home />} />
          <Route path="/lapor" element={<ReportNew />} />
          <Route path="/lacak" element={<Track />} />
          <Route path="/laporan/:code" element={<ReportProof />} />
          <Route path="/peta" element={<ComplaintMap />} />
          <Route path="/privasi" element={<PublicInfo topic="privasi" />} />
          <Route path="/panduan" element={<PublicInfo topic="panduan" />} />
          <Route path="/faq" element={<PublicInfo topic="faq" />} />
          <Route path="/tentang" element={<PublicInfo topic="tentang" />} />
          <Route path="/laporan-saya" element={<MyReports />} />
          <Route path="/warga-kota" element={<WargaKota />} />
          <Route path="/transparansi" element={<Transparency />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
    </ErrorBoundary>
  );
}