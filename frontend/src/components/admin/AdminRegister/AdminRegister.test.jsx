import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockPost = vi.fn();
vi.mock('../../../config/api.js', () => ({ AdminAPI: { post: (...a) => mockPost(...a) } }));

const { default: AdminRegister } = await import('./AdminRegister.jsx');

describe('nový správce', () => {
  beforeEach(() => mockPost.mockReset().mockResolvedValue({}));

  it('does not submit an empty form and shows field errors', async () => {
    render(
      <MemoryRouter>
        <AdminRegister />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Nový účet' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Založit účet' }));
    expect(screen.getByText('Email je povinný')).toBeInTheDocument();
    expect(screen.getByText('Jméno je povinné')).toBeInTheDocument();
    expect(screen.getByText('Vyberte roli účtu.')).toBeInTheDocument();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it.each([
    ['Správce', 'admin'],
    ['Časoměřič', 'timekeeper'],
  ])('submits a filled form with the chosen role: %s', async (roleLabel, role) => {
    render(
      <MemoryRouter>
        <AdminRegister />
      </MemoryRouter>,
    );
    await userEvent.type(screen.getByLabelText(/^Email/), 'nova@jmlp.cz');
    await userEvent.type(screen.getByLabelText(/^Celé jméno/), 'Nová Správkyně');
    await userEvent.type(screen.getByLabelText(/^Heslo/), 'tajne123');
    await userEvent.type(screen.getByLabelText(/^Potvrzení hesla/), 'tajne123');
    await userEvent.click(screen.getByLabelText(roleLabel));
    await userEvent.click(screen.getByRole('button', { name: 'Založit účet' }));
    expect(mockPost).toHaveBeenCalledWith('/api/admin/auth/register', {
      email: 'nova@jmlp.cz',
      password: 'tajne123',
      full_name: 'Nová Správkyně',
      is_active: true,
      role,
    });
    expect(await screen.findByText(/Účet byl založen/)).toBeInTheDocument();
  });
});
