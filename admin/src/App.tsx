import { Navigate, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import { useAuth } from "./store/auth";
import AdminsPage from "./pages/Admins";
import DashboardPage from "./pages/Dashboard";
import LocationDetailPage from "./pages/LocationDetail";
import LocationsPage from "./pages/Locations";
import LoginPage from "./pages/Login";
import LogsPage from "./pages/Logs";
import MediaPage from "./pages/Media";
import PanelDetailPage from "./pages/PanelDetail";
import PanelsPage from "./pages/Panels";
import PlaylistDetailPage from "./pages/PlaylistDetail";
import PlaylistsPage from "./pages/Playlists";
import SettingsPage from "./pages/Settings";

function Protected({ children }: { children: React.ReactNode }) {
  const token = useAuth((s) => s.accessToken);
  return token ? <>{children}</> : <Navigate to="/login" replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <Protected>
            <Layout />
          </Protected>
        }
      >
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/locations" element={<LocationsPage />} />
        <Route path="/locations/:id" element={<LocationDetailPage />} />
        <Route path="/panels" element={<PanelsPage />} />
        <Route path="/panels/:id" element={<PanelDetailPage />} />
        <Route path="/media" element={<MediaPage />} />
        <Route path="/playlists" element={<PlaylistsPage />} />
        <Route path="/playlists/:id" element={<PlaylistDetailPage />} />
        <Route path="/admins" element={<AdminsPage />} />
        <Route path="/logs" element={<LogsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
