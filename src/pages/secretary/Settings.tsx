import { useState } from "react";
import { CabinetTab } from "@/components/settings/CabinetTab";
import { BackupsTab } from "@/components/settings/BackupsTab";

type Tab = "cabinet" | "backups";

export default function LiteSettingsPage() {
  const [tab, setTab] = useState<Tab>("cabinet");

  const tabs: { key: Tab; label: string }[] = [
    { key: "cabinet", label: "Paramètres cabinet" },
    { key: "backups", label: "Sauvegardes" },
  ];

  return (
    <div className="p-6">
      <h1 className="text-xl font-bold mb-5">Paramètres</h1>

      <div className="flex border-b border-border mb-6 gap-1">
        {tabs.map(({ key, label }) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
              tab === key
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "cabinet" && <CabinetTab />}
      {tab === "backups" && <BackupsTab />}
    </div>
  );
}
