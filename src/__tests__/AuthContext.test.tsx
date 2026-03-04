import { render, screen, act } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';

vi.mocked(invoke);

// Simple consumer component to expose auth state
function AuthDisplay() {
  const { user, token, loading } = useAuth();
  return (
    <div>
      <span data-testid="loading">{String(loading)}</span>
      <span data-testid="user">{user ? user.username : 'null'}</span>
      <span data-testid="token">{token ?? 'null'}</span>
    </div>
  );
}

describe('AuthContext', () => {
  it('starts with loading false and no user (no persistence)', async () => {
    render(
      <AuthProvider>
        <AuthDisplay />
      </AuthProvider>
    );
    // After initial render, loading should be false
    expect(await screen.findByTestId('loading')).toHaveTextContent('false');
    expect(screen.getByTestId('user')).toHaveTextContent('null');
    expect(screen.getByTestId('token')).toHaveTextContent('null');
  });

  it('sets user and token after successful login', async () => {
    vi.mocked(invoke).mockResolvedValueOnce({
      token: 'test-token-123',
      user: { id: 1, username: 'secretaire', full_name: 'Secrétaire', role: 'secretary' },
      must_change_password: false,
    });

    function LoginButton() {
      const { login, user } = useAuth();
      return (
        <>
          <button onClick={() => login('secretaire', 'pass')}>login</button>
          <span data-testid="username">{user?.username ?? 'none'}</span>
        </>
      );
    }

    render(
      <AuthProvider>
        <LoginButton />
      </AuthProvider>
    );

    await act(async () => {
      screen.getByRole('button').click();
    });

    expect(await screen.findByTestId('username')).toHaveTextContent('secretaire');
  });

  it('sets mustChangePassword when backend returns true', async () => {
    vi.mocked(invoke).mockResolvedValueOnce({
      token: 'tok',
      user: { id: 1, username: 'secretaire', full_name: 'Secrétaire', role: 'secretary' },
      must_change_password: true,
    });

    function MustChangeDisplay() {
      const { login, mustChangePassword } = useAuth();
      return (
        <>
          <button onClick={() => login('secretaire', 'pass')}>login</button>
          <span data-testid="must">{String(mustChangePassword)}</span>
        </>
      );
    }

    render(
      <AuthProvider>
        <MustChangeDisplay />
      </AuthProvider>
    );

    await act(async () => {
      screen.getByRole('button').click();
    });

    expect(await screen.findByTestId('must')).toHaveTextContent('true');
  });

  it('clears session on logout', async () => {
    // First login
    vi.mocked(invoke)
      .mockResolvedValueOnce({
        token: 'tok',
        user: { id: 1, username: 'secretaire', full_name: 'Secrétaire', role: 'secretary' },
        must_change_password: false,
      })
      .mockResolvedValueOnce(undefined); // logout

    function LogoutTest() {
      const { login, logout, user } = useAuth();
      return (
        <>
          <button data-testid="login-btn" onClick={() => login('secretaire', 'pass')}>login</button>
          <button data-testid="logout-btn" onClick={() => logout()}>logout</button>
          <span data-testid="user">{user?.username ?? 'none'}</span>
        </>
      );
    }

    render(
      <AuthProvider>
        <LogoutTest />
      </AuthProvider>
    );

    await act(async () => { screen.getByTestId('login-btn').click(); });
    expect(await screen.findByTestId('user')).toHaveTextContent('secretaire');

    await act(async () => { screen.getByTestId('logout-btn').click(); });
    expect(await screen.findByTestId('user')).toHaveTextContent('none');
  });
});
