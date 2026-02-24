import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { StatusBadge } from '@/components/ui/StatusBadge';

describe('StatusBadge component', () => {
  const statuses = [
    { status: 'pending', label: /En attente/i },
    { status: 'confirmed', label: /Confirmé/i },
    { status: 'cancelled', label: /Annulé/i },
    { status: 'completed', label: /Terminé/i },
    { status: 'no_show', label: /Absent/i },
  ];

  for (const { status, label } of statuses) {
    it(`renders correct label for status "${status}"`, () => {
      render(<StatusBadge status={status} />);
      expect(screen.getByText(label)).toBeInTheDocument();
    });
  }

  it('renders unknown status as-is', () => {
    render(<StatusBadge status="custom_status" />);
    expect(screen.getByText('custom_status')).toBeInTheDocument();
  });
});
