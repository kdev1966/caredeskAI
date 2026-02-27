import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { NetworkProvider } from "@/contexts/NetworkContext";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import Login from "@/pages/Login";
import ChangePassword from "@/pages/ChangePassword";
import { MainLayout } from "@/components/layout/MainLayout";
// Secretary pages
import SecretaryDashboard from "@/pages/secretary/Dashboard";
import PatientsPage from "@/pages/secretary/Patients";
import AppointmentsPage from "@/pages/secretary/Appointments";
import PaymentsPage from "@/pages/secretary/Payments";
// Doctor pages
import DoctorDashboard from "@/pages/doctor/Dashboard";
import TodayPatients from "@/pages/doctor/TodayPatients";
import PatientView from "@/pages/doctor/PatientView";
import ConsultationsPage from "@/pages/doctor/Consultations";
import DocumentsPage from "@/pages/doctor/Documents";
import DoctorPaymentsPage from "@/pages/doctor/Payments";
// Admin pages
import AdminDashboard from "@/pages/admin/AdminDashboard";
import SettingsPage from "@/pages/admin/Settings";
import AuditPage from "@/pages/admin/Audit";

function AppRoutes() {
  const { user, token, mustChangePassword, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-muted">
        <div className="text-muted-foreground">Chargement...</div>
      </div>
    );
  }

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
    <Routes>
      <Route path="/" element={<MainLayout />}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        {/* Role-based dashboard */}
        <Route path="dashboard" element={isAdmin ? <AdminDashboard /> : isDoctor ? <DoctorDashboard /> : <SecretaryDashboard />} />
        {/* Secretary-only routes */}
        <Route path="patients" element={isSecretary ? <PatientsPage /> : <Navigate to="/dashboard" replace />} />
        <Route path="appointments" element={isSecretary ? <AppointmentsPage /> : <Navigate to="/dashboard" replace />} />
        <Route path="payments" element={isSecretary ? <PaymentsPage /> : <Navigate to="/dashboard" replace />} />
        {/* Doctor routes — patient view accessible to all roles */}
        <Route path="today" element={isDoctor ? <TodayPatients /> : <Navigate to="/dashboard" replace />} />
        <Route path="patients/:patientId" element={<PatientView />} />
        <Route path="consultations" element={isDoctor ? <ConsultationsPage /> : <Navigate to="/dashboard" replace />} />
        <Route path="documents" element={isDoctor ? <DocumentsPage /> : <Navigate to="/dashboard" replace />} />
        <Route path="billing" element={isDoctor ? <DoctorPaymentsPage /> : <Navigate to="/dashboard" replace />} />
        {/* Admin-only routes */}
        <Route path="settings" element={isAdmin ? <SettingsPage /> : <Navigate to="/dashboard" replace />} />
        <Route path="audit" element={isAdmin ? <AuditPage /> : <Navigate to="/dashboard" replace />} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Route>
    </Routes>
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
