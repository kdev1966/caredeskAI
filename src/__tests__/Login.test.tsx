import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach } from 'vitest';

const mockLogin = vi.hoisted(() => vi.fn());

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    login: mockLogin,
    user: null,
    token: null,
    mustChangePassword: false,
    loading: false,
    logout: vi.fn(),
    changePassword: vi.fn(),
  }),
}));

import Login from '@/pages/Login';

describe('Login page', () => {
  beforeEach(() => {
    mockLogin.mockClear();
  });

  it('renders heading and form fields', () => {
    render(<Login />);
    expect(screen.getByAltText('CareDesk')).toBeInTheDocument();
    expect(screen.getByLabelText(/Nom d'utilisateur/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Mot de passe/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Se connecter/i })).toBeInTheDocument();
  });

  it('calls login with entered credentials on submit', async () => {
    mockLogin.mockResolvedValueOnce(undefined);
    render(<Login />);

    fireEvent.change(screen.getByLabelText(/Nom d'utilisateur/i), { target: { value: 'admin' } });
    fireEvent.change(screen.getByLabelText(/Mot de passe/i), { target: { value: 'CareDesk2026!' } });
    fireEvent.click(screen.getByRole('button', { name: /Se connecter/i }));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith('admin', 'CareDesk2026!');
    });
  });

  it('displays error message on failed login', async () => {
    mockLogin.mockRejectedValueOnce("Nom d'utilisateur ou mot de passe incorrect.");
    render(<Login />);

    fireEvent.change(screen.getByLabelText(/Nom d'utilisateur/i), { target: { value: 'admin' } });
    fireEvent.change(screen.getByLabelText(/Mot de passe/i), { target: { value: 'wrongpass' } });
    fireEvent.click(screen.getByRole('button', { name: /Se connecter/i }));

    await waitFor(() => {
      expect(screen.getByText(/Nom d'utilisateur ou mot de passe incorrect/i)).toBeInTheDocument();
    });
  });

  it('disables submit button while loading', async () => {
    // Never-resolving promise to simulate loading state
    mockLogin.mockImplementation(() => new Promise(() => {}));
    render(<Login />);

    fireEvent.change(screen.getByLabelText(/Nom d'utilisateur/i), { target: { value: 'admin' } });
    fireEvent.change(screen.getByLabelText(/Mot de passe/i), { target: { value: 'pass' } });
    fireEvent.click(screen.getByRole('button'));

    await waitFor(() => {
      expect(screen.getByRole('button')).toBeDisabled();
    });
  });

  it('does not call login when fields are empty', () => {
    render(<Login />);
    fireEvent.click(screen.getByRole('button', { name: /Se connecter/i }));
    // HTML5 required attribute prevents form submission
    expect(mockLogin).not.toHaveBeenCalled();
  });
});
