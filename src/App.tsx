import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { lazy, Suspense } from "react";
import { NetworkProvider } from "@/contexts/NetworkContext";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import Login from "@/pages/Login";
import ChangePassword from "@/pages/ChangePassword";
import { MainLayout } from "@/components/layout/MainLayout";
import { IS_PRO } from "@/lib/edition";

// Shared pages (always imported)
import SecretaryDashboard from "@/pages/secretary/Dashboard";
import PatientsPage from "@/pages/secretary/Patients";
import AppointmentsPage from "@/pages/secretary/Appointments";
import PaymentsPage from "@/pages/secretary/Payments";
import WaitingRoomPage from "@/pages/secretary/WaitingRoom";

// Pro-only pages (lazy loaded — tree-shaken in Lite build)
const DoctorDashboard = IS_PRO ? lazy(() => import("@/pages/doctor/Dashboard")) : () => null;
const TodayPatients = IS_PRO ? lazy(() => import("@/pages/doctor/TodayPatients")) : () => null;
const PatientView = IS_PRO ? lazy(() => import("@/pages/doctor/PatientView")) : () => null;
const ConsultationsPage = IS_PRO ? lazy(() => import("@/pages/doctor/Consultations")) : () => null;
const DocumentsPage = IS_PRO ? lazy(() => import("@/pages/doctor/Documents")) : () => null;
const DoctorPaymentsPage = IS_PRO ? lazy(() => import("@/pages/doctor/Payments")) : () => null;
const VidalPage = IS_PRO ? lazy(() => import("@/pages/doctor/Vidal")) : () => null;
// Admin pages (available in both editions)
const AdminDashboard = lazy(() => import("@/pages/admin/AdminDashboard"));

const SettingsPage = lazy(() => import("@/pages/admin/Settings"));
const AuditPage = lazy(() => import("@/pages/admin/Audit"));

function LoadingScreen() {
  return (
    <div className="flex items-center justify-center min-h-screen bg-muted">
      <div className="text-muted-foreground">Chargement...</div>
    </div>
  );
}

function AppRoutes() {
  const { user, token, mustChangePassword, loading } = useAuth();

  if (loading) return <LoadingScreen />;

  if (!user || !token) {
    return (
      <Routes>
        <Route path="*" element={<Login />} />
      </Routes>
    );
  }

  if (mustChangePassword) {
    return (
      <Routes>
        <Route path="*" element={<ChangePassword />} />
      </Routes>
    );
  }

  const role = user?.role;
  const isDoctor = role === "doctor";
  const isAdmin = role === "admin";
  const isSecretary = role === "secretary";

  return (
    <Suspense fallback={<LoadingScreen />}>
      <Routes>
        <Route path="/" element={<MainLayout />}>
          <Route index element={<Navigate to="/dashboard" replace />} />

          {/* Dashboard — role-based */}
          <Route
            path="dashboard"
            element={
              isAdmin ? <AdminDashboard /> :
              IS_PRO && isDoctor ? <DoctorDashboard /> :
              <SecretaryDashboard />
            }
          />

          {/* Secretary routes */}
          <Route path="patients" element={isSecretary ? <PatientsPage /> : <Navigate to="/dashboard" replace />} />
          <Route path="appointments" element={isSecretary ? <AppointmentsPage /> : <Navigate to="/dashboard" replace />} />
          <Route path="waiting-room" element={isSecretary ? <WaitingRoomPage /> : <Navigate to="/dashboard" replace />} />
          <Route path="payments" element={isSecretary ? <PaymentsPage /> : <Navigate to="/dashboard" replace />} />

          {/* Admin routes (both editions) */}
          <Route path="settings" element={isAdmin ? <SettingsPage /> : <Navigate to="/dashboard" replace />} />
          <Route path="audit" element={isAdmin ? <AuditPage /> : <Navigate to="/dashboard" replace />} />

          {/* Patient detail — Pro: full view with consultations/docs, Lite: redirect to patients */}
          {IS_PRO && <Route path="patients/:patientId" element={<PatientView />} />}

          {/* Pro-only routes */}
          {IS_PRO && (
            <>
              <Route path="today" element={isDoctor ? <TodayPatients /> : <Navigate to="/dashboard" replace />} />
              <Route path="consultations" element={isDoctor ? <ConsultationsPage /> : <Navigate to="/dashboard" replace />} />
              <Route path="documents" element={isDoctor ? <DocumentsPage /> : <Navigate to="/dashboard" replace />} />
              <Route path="billing" element={isDoctor ? <DoctorPaymentsPage /> : <Navigate to="/dashboard" replace />} />
              <Route path="vidal" element={isDoctor ? <VidalPage /> : <Navigate to="/dashboard" replace />} />
            </>
          )}

          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Route>
      </Routes>
    </Suspense>
  );
}

function App() {
  return (
    <NetworkProvider>
      <BrowserRouter>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </BrowserRouter>
    </NetworkProvider>
  );
}

export default App;
