import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { Pagination } from '@/components/ui/Pagination';

describe('Pagination component', () => {
  it('renders nothing when total <= perPage (single page)', () => {
    const { container } = render(
      <Pagination page={1} perPage={20} total={10} onPageChange={vi.fn()} />
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders page indicator for multiple pages', () => {
    render(<Pagination page={2} perPage={20} total={60} onPageChange={vi.fn()} />);
    expect(screen.getByText('2 / 3')).toBeInTheDocument();
    expect(screen.getByText('21–40 sur 60')).toBeInTheDocument();
  });

  it('disables prev button on first page', () => {
    render(<Pagination page={1} perPage={20} total={60} onPageChange={vi.fn()} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons[0]).toBeDisabled();
    expect(buttons[1]).not.toBeDisabled();
  });

  it('disables next button on last page', () => {
    render(<Pagination page={3} perPage={20} total={60} onPageChange={vi.fn()} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons[0]).not.toBeDisabled();
    expect(buttons[1]).toBeDisabled();
  });

  it('calls onPageChange(page-1) when prev is clicked', () => {
    const handler = vi.fn();
    render(<Pagination page={2} perPage={20} total={60} onPageChange={handler} />);
    fireEvent.click(screen.getAllByRole('button')[0]);
    expect(handler).toHaveBeenCalledWith(1);
  });

  it('calls onPageChange(page+1) when next is clicked', () => {
    const handler = vi.fn();
    render(<Pagination page={2} perPage={20} total={60} onPageChange={handler} />);
    fireEvent.click(screen.getAllByRole('button')[1]);
    expect(handler).toHaveBeenCalledWith(3);
  });
});
