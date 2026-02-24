import { useAuth } from "@/contexts/AuthContext";
import { LogOut, Settings, Users, Calendar, Stethoscope } from "lucide-react";

const roleLabels: Record<string, string> = {
  admin: "Administrateur",
  secretary: "Secrétaire",
  doctor: "Médecin",
};

const roleIcons: Record<string, typeof Settings> = {
  admin: Settings,
  secretary: Calendar,
  doctor: Stethoscope,
};

export default function Dashboard() {
  const { user, logout } = useAuth();
  if (!user) return null;

  const RoleIcon = roleIcons[user.role] || Settings;

  return (
    <div className="min-h-screen bg-muted">
      {/* Header */}
      <header className="bg-background border-b border-border px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-bold text-primary">CareDesk</h1>
          <span className="text-xs bg-primary/10 text-primary px-2 py-0.5 rounded-full font-medium">
            {roleLabels[user.role] || user.role}
          </span>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-sm text-muted-foreground">
            {user.full_name}
          </span>
          <button
            onClick={logout}
            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-destructive transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Déconnexion
          </button>
        </div>
      </header>

      {/* Content */}
      <main className="p-6">
        <div className="max-w-4xl mx-auto">
          <div className="flex items-center gap-3 mb-6">
            <RoleIcon className="w-6 h-6 text-primary" />
            <h2 className="text-2xl font-bold">
              Bonjour, {user.full_name}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {user.role === "admin" && (
              <>
                <DashboardCard
                  icon={<Users className="w-5 h-5" />}
                  title="Utilisateurs"
                  description="Gérer les comptes utilisateurs"
                />
                <DashboardCard
                  icon={<Settings className="w-5 h-5" />}
                  title="Paramètres"
                  description="Configuration du cabinet"
                />
                <DashboardCard
                  icon={<Calendar className="w-5 h-5" />}
                  title="Audit"
                  description="Journal d'activité"
                />
              </>
            )}

            {user.role === "secretary" && (
              <>
                <DashboardCard
                  icon={<Users className="w-5 h-5" />}
                  title="Patients"
                  description="Gestion des dossiers patients"
                />
                <DashboardCard
                  icon={<Calendar className="w-5 h-5" />}
                  title="Rendez-vous"
                  description="Planifier et gérer les RDV"
                />
                <DashboardCard
                  icon={<Stethoscope className="w-5 h-5" />}
                  title="Paiements"
                  description="Suivi des paiements"
                />
              </>
            )}

            {user.role === "doctor" && (
              <>
                <DashboardCard
                  icon={<Calendar className="w-5 h-5" />}
                  title="Agenda"
                  description="Rendez-vous du jour"
                />
                <DashboardCard
                  icon={<Users className="w-5 h-5" />}
                  title="Patients"
                  description="Dossiers patients"
                />
                <DashboardCard
                  icon={<Stethoscope className="w-5 h-5" />}
                  title="Consultations"
                  description="Historique des consultations"
                />
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

function DashboardCard({
  icon,
  title,
  description,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <div className="p-4 bg-background rounded-lg border border-border hover:border-primary/30 transition-colors cursor-pointer">
      <div className="flex items-center gap-3 mb-2">
        <div className="text-primary">{icon}</div>
        <h3 className="font-medium">{title}</h3>
      </div>
      <p className="text-sm text-muted-foreground">{description}</p>
    </div>
  );
}
