import { Navigate, Route, Routes } from 'react-router-dom';
import PortalLayout from '@shared/components/Layout.jsx';
import Home from './pages/Home.jsx';
import ReportNew from './pages/ReportNew.jsx';
import Track from './pages/Track.jsx';

export default function App() {
  return (
    <Routes>
      <Route element={<PortalLayout />}>
        <Route path="/" element={<Home />} />
        <Route path="/lapor" element={<ReportNew />} />
        <Route path="/lacak" element={<Track />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
