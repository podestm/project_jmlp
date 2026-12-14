import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockGet = vi.fn();
const mockPost = vi.fn();
vi.mock('../../../config/api.js', () => ({
  AdminAPI: { get: (...args) => mockGet(...args), post: (...args) => mockPost(...args) },
}));
vi.mock('../../../config/auth.jsx', () => ({
  useAuth: () => ({ admin: { email: 'spravce@example.com' } }),
}));

const { MailManagement } = await import('./MailManagement.jsx');

const mail = (changes) => ({
  id: 1,
  audience: 'test',
  subject: 'Nová sezóna',
  body: 'Dobrý **den**',
  reply_to: 'spravce@example.com',
  recipients: ['spravce@example.com'],
  refused: [],
  status: 'sent',
  error: null,
  sent_by: 'Jan Vzorový',
  created_at: '2026-12-14T08:00:00Z',
  ...changes,
});
const overview = (changes) => ({
  mode: 'live',
  audience_counts: { all: 27, clubs: 25, officials: 3 },
  mails: [],
  ...changes,
});
const SENT = mail({ id: 2, audience: 'clubs', recipients: ['a@test.cz', 'b@test.cz'] });

const writeMail = async () => {
  await userEvent.type(await screen.findByLabelText(/Předmět/), 'Nová sezóna');
  await userEvent.type(screen.getByLabelText(/^Text/), 'Dobrý **den**');
};

describe('MailManagement', () => {
  beforeEach(() => {
    mockGet.mockReset().mockResolvedValue(overview());
    mockPost.mockReset().mockResolvedValue(overview({ mails: [mail()] }));
  });

  it('sends a test to the admin first and only then unlocks the contacts', async () => {
    render(<MailManagement />);
    await writeMail();
    expect(screen.getByRole('button', { name: 'Odeslat 27 příjemcům' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Poslat zkušební' }));

    expect(mockPost).toHaveBeenCalledWith('/api/admin/mails/test', {
      subject: 'Nová sezóna',
      body: 'Dobrý **den**',
      reply_to: 'spravce@example.com',
      email: 'spravce@example.com',
    });
    expect(
      await screen.findByText('Zkušební e-mail odeslán na spravce@example.com'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Odeslat 27 příjemcům' })).toBeEnabled();
  });

  it('locks the contacts again when the text changes after the test', async () => {
    mockGet.mockResolvedValue(overview({ mails: [mail()] }));
    render(<MailManagement />);
    await writeMail();
    expect(screen.getByRole('button', { name: 'Odeslat 27 příjemcům' })).toBeEnabled();

    await userEvent.type(screen.getByLabelText(/^Text/), '!');

    expect(screen.getByRole('button', { name: 'Odeslat 27 příjemcům' })).toBeDisabled();
  });

  it('sends to the chosen group only after confirming and clears the form', async () => {
    mockGet.mockResolvedValue(overview({ mails: [mail({ reply_to: 'odpovedi@example.com' })] }));
    mockPost.mockResolvedValue(overview({ mails: [SENT, mail()] }));
    render(<MailManagement />);
    await writeMail();
    const replyTo = screen.getByLabelText(/Odpovědi na adresu/);
    expect(replyTo).toHaveValue('spravce@example.com');
    await userEvent.clear(replyTo);
    await userEvent.type(replyTo, 'odpovedi@example.com');
    await userEvent.click(screen.getByLabelText('Kluby (25)'));

    await userEvent.click(screen.getByRole('button', { name: 'Odeslat 25 příjemcům' }));
    const dialog = screen.getByRole('dialog', { name: 'Odeslat e-mail 25 příjemcům?' });
    expect(mockPost).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Odeslat e-mail' }));

    expect(mockPost).toHaveBeenCalledWith('/api/admin/mails', {
      subject: 'Nová sezóna',
      body: 'Dobrý **den**',
      reply_to: 'odpovedi@example.com',
      audience: 'clubs',
    });
    expect(await screen.findByText('E-mail odeslán 25 příjemcům')).toBeInTheDocument();
    expect(screen.getByLabelText(/Předmět/)).toHaveValue('');
    expect(screen.getByLabelText(/Odpovědi na adresu/)).toHaveValue('odpovedi@example.com');
  });

  it('names the addresses the server refused', async () => {
    mockGet.mockResolvedValue(overview({ mails: [mail()] }));
    mockPost.mockResolvedValue(overview({ mails: [{ ...SENT, refused: ['b@test.cz'] }] }));
    render(<MailManagement />);
    await writeMail();

    await userEvent.click(screen.getByRole('button', { name: 'Odeslat 27 příjemcům' }));
    await userEvent.click(screen.getByRole('button', { name: 'Odeslat e-mail' }));

    expect(
      await screen.findByText('E-mail odeslán, server odmítl tyto adresy: b@test.cz'),
    ).toBeInTheDocument();
    expect(screen.getByText('Odesláno jen části')).toBeInTheDocument();
  });

  it('keeps the text and reloads the history when sending fails', async () => {
    mockPost.mockRejectedValue(new Error('Poštovní server neodpovídá'));
    render(<MailManagement />);
    await writeMail();

    await userEvent.click(screen.getByRole('button', { name: 'Poslat zkušební' }));

    expect(await screen.findByText('Poštovní server neodpovídá')).toBeInTheDocument();
    expect(mockGet).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText(/Předmět/)).toHaveValue('Nová sezóna');
  });

  it('cannot send when the mailbox is not set up', async () => {
    mockGet.mockResolvedValue(overview({ mode: 'off', mails: [mail()] }));
    render(<MailManagement />);
    await writeMail();

    expect(screen.getByText('Odesílání e-mailů není na serveru nastavené')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Poslat zkušební' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Odeslat 27 příjemcům' })).toBeDisabled();
  });

  it('says that the test site sends nothing', async () => {
    mockGet.mockResolvedValue(overview({ mode: 'dry_run' }));
    mockPost.mockResolvedValue(overview({ mode: 'dry_run', mails: [mail({ status: 'dry_run' })] }));
    render(<MailManagement />);
    await writeMail();

    await userEvent.click(screen.getByRole('button', { name: 'Poslat zkušební' }));

    expect(
      await screen.findByText('Zkouška proběhla nanečisto, e-mail neodešel'),
    ).toBeInTheDocument();
    expect(screen.getByText('Nanečisto')).toBeInTheDocument();
  });

  it('shows the text and recipients of a past mail', async () => {
    mockGet.mockResolvedValue(overview({ mails: [SENT] }));
    render(<MailManagement />);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Zobrazit e-mail Nová sezóna' }),
    );

    const dialog = screen.getByRole('dialog', { name: 'Nová sezóna' });
    expect(within(dialog).getByText('den').tagName).toBe('STRONG');
    expect(within(dialog).getByText('a@test.cz, b@test.cz')).toBeInTheDocument();
    expect(within(dialog).getByText('Odpovědi na adresu spravce@example.com')).toBeInTheDocument();
  });
});
