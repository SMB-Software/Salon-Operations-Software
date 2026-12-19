import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSessionStore } from '@/stores/session-store';
import { jsonResponse, renderWithProviders, sampleMe } from '@/test/render';
import { LoginForm } from './login-form';

describe('LoginForm', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    useSessionStore.setState({ status: 'anonymous', accessToken: null, me: null, branchId: null });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('shows field errors for empty input', async () => {
    renderWithProviders(<LoginForm />);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(screen.getByText('Enter your password')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('signs in and stores the session in memory', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, { data: { accessToken: 'tok', expiresIn: 900, me: sampleMe } }),
    );
    renderWithProviders(<LoginForm />);
    await userEvent.type(screen.getByLabelText('Email'), 'Owner@Salon.lk');
    await userEvent.type(screen.getByLabelText('Password'), 'secret-password');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(useSessionStore.getState().status).toBe('authenticated'));
    expect(useSessionStore.getState().accessToken).toBe('tok');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toMatch(/\/auth\/sign-in$/);
    expect(JSON.parse(String(init?.body))).toEqual({
      email: 'owner@salon.lk',
      password: 'secret-password',
    });
    expect(init?.credentials).toBe('include');
    expect(localStorage.length).toBe(0);
  });

  it('shows the API message for wrong credentials', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(401, {
        error: { code: 'UNAUTHORIZED', message: 'Invalid email or password' },
      }),
    );
    renderWithProviders(<LoginForm />);
    await userEvent.type(screen.getByLabelText('Email'), 'owner@salon.lk');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
    expect(useSessionStore.getState().status).toBe('anonymous');
  });
});
