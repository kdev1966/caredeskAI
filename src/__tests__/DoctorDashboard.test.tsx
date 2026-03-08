import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { MemoryRouter } from 'react-router-dom';

const mockUser = { id: 1, username: 'doc', full_name: 'Dr Dupont', role: 'doctor' };

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
    token: 'tok',
    mustChangePassword: false,
    loading: false,
    logout: vi.fn(),
    changePassword: vi.fn(),
    login: vi.fn(),
  }),
}));

import DoctorDashboard from '@/pages/doctor/Dashboard';

const emptyPage = { data: [], total: 0, page: 1, per_page: 50 };

describe('DoctorDashboard', () => {
  it('renders the dashboard heading with doctor name', async () => {
    vi.mocked(invoke).mockResolvedValue(emptyPage);

    render(
      <MemoryRouter>
        <DoctorDashboard />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Tableau de bord/i)).toBeInTheDocument();
      expect(screen.getByText(/Dr Dupont/i)).toBeInTheDocument();
    });
  });

  it('shows "Aucun rendez-vous" when no appointments', async () => {
    vi.mocked(invoke).mockResolvedValue(emptyPage);

    render(
      <MemoryRouter>
        <DoctorDashboard />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Aucun rendez-vous aujourd'hui/i)).toBeInTheDocument();
    });
  });

  it('renders stats cards', async () => {
    vi.mocked(invoke).mockResolvedValue(emptyPage);

    render(
      <MemoryRouter>
        <DoctorDashboard />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Consultations aujourd'hui")).toBeInTheDocument();
      expect(screen.getByText("Cette semaine")).toBeInTheDocument();
      expect(screen.getByText("Ce mois")).toBeInTheDocument();
      expect(screen.getByText("Encaissé aujourd'hui")).toBeInTheDocument();
      expect(screen.getByText("Encaissé ce mois")).toBeInTheDocument();
      expect(screen.getByText("Consultations ce mois")).toBeInTheDocument();
    });
  });
});
