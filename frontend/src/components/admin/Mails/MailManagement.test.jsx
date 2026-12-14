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
  mails: [],
  ...changes,
});
const SENT = mail({ id: 2, audience: 'contacts', recipients: ['a@test.cz', 'b@test.cz'] });

const CONTACTS = [
  { id: 1, kind: 'official', name: 'Jan Vzorový', position: null, email: 'jan@example.com' },
  { id: 2, kind: 'club', name: 'Ski klub Alfa', position: null, email: 'a@test.cz' },
  { id: 3, kind: 'club', name: 'Ski klub Beta', position: null, email: 'b@test.cz' },
];
const GROUPS = [{ id: 7, name: 'Pořadatelé', contact_ids: [1, 3] }];

const mockOverview = (changes) =>
  mockGet.mockImplementation(
    async (url) =>
      ({
        '/api/admin/contacts': CONTACTS,
        '/api/admin/contact-groups': GROUPS,
        '/api/admin/mails': overview(changes),
      })[url],
  );

const writeMail = async () => {
  await userEvent.type(await screen.findByLabelText(/Předmět/), 'Nová sezóna');
  await userEvent.type(screen.getByLabelText(/^Text/), 'Dobrý **den**');
  await userEvent.click(screen.getByLabelText('Všichni (3)'));
};

describe('MailManagement', () => {
  beforeEach(() => {
    mockGet.mockReset();
    mockOverview();
    mockPost.mockReset().mockResolvedValue(overview({ mails: [mail()] }));
  });

  it('sends a test to the admin first and only then unlocks the contacts', async () => {
    render(<MailManagement />);
    await writeMail();
    expect(screen.getByRole('button', { name: 'Odeslat 3 příjemcům' })).toBeDisabled();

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
    expect(screen.getByRole('button', { name: 'Odeslat 3 příjemcům' })).toBeEnabled();
  });

  it('locks the contacts again when the text changes after the test', async () => {
    mockOverview({ mails: [mail()] });
    render(<MailManagement />);
    await writeMail();
    expect(screen.getByRole('button', { name: 'Odeslat 3 příjemcům' })).toBeEnabled();

    await userEvent.type(screen.getByLabelText(/^Text/), '!');

    expect(screen.getByRole('button', { name: 'Odeslat 3 příjemcům' })).toBeDisabled();
  });

  it('sends to the chosen group only after confirming and clears the form', async () => {
    mockOverview({ mails: [mail({ reply_to: 'odpovedi@example.com' })] });
    mockPost.mockResolvedValue(overview({ mails: [SENT, mail()] }));
    render(<MailManagement />);
    await writeMail();
    const replyTo = screen.getByLabelText(/Odpovědi na adresu/);
    expect(replyTo).toHaveValue('spravce@example.com');
    await userEvent.clear(replyTo);
    await userEvent.type(replyTo, 'odpovedi@example.com');
    await userEvent.click(screen.getByLabelText('Jan Vzorový'));
    await userEvent.type(screen.getByLabelText('Další adresy'), 'host@example.com');
    await userEvent.click(screen.getByLabelText('Ski klub Alfa'));

    await userEvent.click(screen.getByRole('button', { name: 'Odeslat 2 příjemcům' }));
    const dialog = screen.getByRole('dialog', { name: 'Odeslat e-mail 2 příjemcům?' });
    expect(mockPost).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Odeslat e-mail' }));

    expect(mockPost).toHaveBeenCalledWith('/api/admin/mails', {
      subject: 'Nová sezóna',
      body: 'Dobrý **den**',
      reply_to: 'odpovedi@example.com',
      contact_ids: [3],
      extra_emails: ['host@example.com'],
    });
    expect(await screen.findByText('E-mail odeslán 2 příjemcům.')).toBeInTheDocument();
    expect(screen.getByLabelText(/Předmět/)).toHaveValue('');
    expect(screen.getByLabelText(/Odpovědi na adresu/)).toHaveValue('odpovedi@example.com');
  });

  it('selects a custom group at once', async () => {
    render(<MailManagement />);

    await userEvent.click(await screen.findByLabelText('Pořadatelé (2)'));

    expect(screen.getByLabelText('Jan Vzorový')).toBeChecked();
    expect(screen.getByLabelText('Ski klub Beta')).toBeChecked();
    expect(screen.getByLabelText('Ski klub Alfa')).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Odeslat 2 příjemcům' })).toBeDisabled();
  });

  it('sends a reused mail only to those who do not have it yet', async () => {
    mockOverview({ mails: [SENT, mail()] });
    render(<MailManagement />);

    await userEvent.click(
      (await screen.findAllByRole('button', { name: 'Zobrazit e-mail Nová sezóna' }))[0],
    );
    await userEvent.click(screen.getByRole('button', { name: 'Použít znovu' }));
    expect(screen.getByLabelText(/^Text/)).toHaveValue('Dobrý **den**');
    await userEvent.click(screen.getByLabelText('Všichni (3)'));
    await userEvent.click(screen.getByRole('button', { name: 'Odeslat 1 příjemci' }));

    expect(screen.getByRole('dialog')).toHaveTextContent(
      'Vynecháno: 2 příjemci, stejný e-mail už jim odešel nebo mohl odejít.',
    );
  });

  it('does not offer to send when everyone already has the mail', async () => {
    mockOverview({ mails: [{ ...SENT, recipients: CONTACTS.map(({ email }) => email) }, mail()] });
    render(<MailManagement />);
    await writeMail();

    expect(screen.getByRole('button', { name: 'Odeslat 0 příjemcům' })).toBeDisabled();
  });

  it('drops a contact someone deleted meanwhile from the selection', async () => {
    mockOverview({ mails: [mail()] });
    mockPost.mockRejectedValue(new Error('Některý z vybraných kontaktů mezitím někdo smazal'));
    render(<MailManagement />);
    await writeMail();
    mockGet.mockImplementation(
      async (url) =>
        ({
          '/api/admin/contacts': CONTACTS.slice(0, 2),
          '/api/admin/contact-groups': [],
          '/api/admin/mails': overview({ mails: [mail()] }),
        })[url],
    );

    await userEvent.click(screen.getByRole('button', { name: 'Odeslat 3 příjemcům' }));
    await userEvent.click(screen.getByRole('button', { name: 'Odeslat e-mail' }));

    expect(await screen.findByRole('button', { name: 'Odeslat 2 příjemcům' })).toBeEnabled();
    expect(screen.getByRole('group', { name: 'Vybrané kontakty (2)' })).toBeInTheDocument();
  });

  it('names the addresses the server refused', async () => {
    mockOverview({ mails: [mail()] });
    mockPost.mockResolvedValue(overview({ mails: [{ ...SENT, refused: ['b@test.cz'] }] }));
    render(<MailManagement />);
    await writeMail();

    await userEvent.click(screen.getByRole('button', { name: 'Odeslat 3 příjemcům' }));
    await userEvent.click(screen.getByRole('button', { name: 'Odeslat e-mail' }));

    expect(
      await screen.findByText(
        'E-mail odeslán 1 příjemci. Server odmítl tyto adresy: b@test.cz. Vynecháno: 1 příjemce, stejný e-mail už jim odešel nebo mohl odejít.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Odesláno jen části')).toBeInTheDocument();
  });

  it('keeps the text and reloads the history when sending fails', async () => {
    mockPost.mockRejectedValue(new Error('Poštovní server neodpovídá'));
    render(<MailManagement />);
    await writeMail();

    await userEvent.click(screen.getByRole('button', { name: 'Poslat zkušební' }));

    expect(await screen.findByText('Poštovní server neodpovídá')).toBeInTheDocument();
    expect(mockGet.mock.calls.filter(([url]) => url === '/api/admin/mails')).toHaveLength(2);
    expect(screen.getByLabelText(/Předmět/)).toHaveValue('Nová sezóna');
  });

  it('cannot send when the mailbox is not set up', async () => {
    mockOverview({ mode: 'off', mails: [mail()] });
    render(<MailManagement />);
    await writeMail();

    expect(screen.getByText('Odesílání e-mailů není na serveru nastavené')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Poslat zkušební' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Odeslat 3 příjemcům' })).toBeDisabled();
  });

  it('says that the test site sends nothing', async () => {
    mockOverview({ mode: 'dry_run' });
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
    mockOverview({ mails: [SENT] });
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
