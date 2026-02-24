import '@testing-library/jest-dom';

// Mock Tauri API — not available in jsdom
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));
