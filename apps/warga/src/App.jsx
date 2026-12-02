import { Navigate, Route, Routes } from 'react-router-dom';
import PortalLayout from '@shared/components/Layout.jsx';
import Home from './pages/Home.jsx';
import ReportNew from './pages/ReportNew.jsx';
import ReportProof from './pages/ReportProof.jsx';
import Track from './pages/Track.jsx';
import ComplaintMap from './pages/ComplaintMap.jsx';
import PublicInfo from './pages/PublicInfo.jsx';
import MyReports from './pages/MyReports.jsx';
import Transparency from './pages/Transparency.jsx';

export default function App() {
  return (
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
        <Route path="/transparansi" element={<Transparency />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
