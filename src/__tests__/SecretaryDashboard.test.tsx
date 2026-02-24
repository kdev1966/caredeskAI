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

// list_appointments → PaginatedResponse<Appointment>
// list_patients → PaginatedResponse
// get_secretary_stats → FinancialStats
const mockApts = { data: [], total: 0, page: 1, per_page: 200 };
const mockPatients = { data: [], total: 0, page: 1, per_page: 1 };
const mockFinancial = { collected_today: 0, collected_month: 0, consultations_month: 0 };

function setupMocks() {
  vi.mocked(invoke)
    .mockResolvedValueOnce(mockApts)
    .mockResolvedValueOnce(mockPatients)
    .mockResolvedValueOnce(mockFinancial);
}

describe('SecretaryDashboard', () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
  });

  it('renders dashboard heading', async () => {
    setupMocks();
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
    setupMocks();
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
    setupMocks();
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
