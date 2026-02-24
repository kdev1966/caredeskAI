import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { MemoryRouter } from 'react-router-dom';

const mockUser = { id: 2, username: 'sec', full_name: 'Marie Dupont', role: 'secretary' };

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

import SecretaryDashboard from '@/pages/secretary/Dashboard';

// get_daily_appointments → Appointment[]
// list_patients → PaginatedResponse
const mockDailyApts: never[] = [];
const mockPatients = { data: [], total: 0, page: 1, per_page: 1 };

describe('SecretaryDashboard', () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
  });

  it('renders dashboard heading', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce(mockDailyApts)
      .mockResolvedValueOnce(mockPatients);

    render(
      <MemoryRouter>
        <SecretaryDashboard />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Tableau de bord/i)).toBeInTheDocument();
    });
  });

  it('shows "Aucun rendez-vous" when no appointments today', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce(mockDailyApts)
      .mockResolvedValueOnce(mockPatients);

    render(
      <MemoryRouter>
        <SecretaryDashboard />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Aucun rendez-vous aujourd'hui/i)).toBeInTheDocument();
    });
  });

  it('shows stats cards', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce(mockDailyApts)
      .mockResolvedValueOnce(mockPatients);

    render(
      <MemoryRouter>
        <SecretaryDashboard />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/RDV aujourd'hui/i)).toBeInTheDocument();
      expect(screen.getByText(/En attente/i)).toBeInTheDocument();
      expect(screen.getByText(/Patients enregistrés/i)).toBeInTheDocument();
    });
  });
});
