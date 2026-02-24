import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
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

  const isDoctor = user?.role === "doctor";

  return (
    <Routes>
      <Route path="/" element={<MainLayout />}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        {/* Role-based dashboard */}
        <Route path="dashboard" element={isDoctor ? <DoctorDashboard /> : <SecretaryDashboard />} />
        {/* Secretary routes */}
        <Route path="patients" element={<PatientsPage />} />
        <Route path="appointments" element={<AppointmentsPage />} />
        <Route path="payments" element={<PaymentsPage />} />
        {/* Doctor routes */}
        <Route path="today" element={<TodayPatients />} />
        <Route path="patients/:patientId" element={<PatientView />} />
        <Route path="consultations" element={<ConsultationsPage />} />
        <Route path="documents" element={<DocumentsPage />} />
        <Route path="billing" element={<DoctorPaymentsPage />} />
        {/* Admin routes */}
        <Route path="settings" element={<SettingsPage />} />
        <Route path="audit" element={<AuditPage />} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Route>
    </Routes>
  );
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
