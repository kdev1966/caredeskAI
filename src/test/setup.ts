import '@testing-library/jest-dom';

// Mock Tauri API — not available in jsdom
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

// Mock NetworkContext — all tests run in standalone mode by default
vi.mock('@/contexts/NetworkContext', () => ({
  useNetwork: () => ({
    isClientMode: false,
    isServerMode: false,
    serverBaseUrl: '',
    apiFetch: vi.fn(),
    reloadConfig: vi.fn().mockResolvedValue(undefined),
  }),
  NetworkProvider: ({ children }: { children: React.ReactNode }) => children,
}));
