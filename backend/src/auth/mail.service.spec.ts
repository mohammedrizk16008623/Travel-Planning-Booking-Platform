import { ConfigService } from '@nestjs/config';
import { createTransport } from 'nodemailer';
import { MailService } from './mail.service';

jest.mock('nodemailer', () => ({ createTransport: jest.fn() }));

describe('MailService (ACC-02, ACC-07)', () => {
  const sendMail = jest.fn(() => Promise.resolve());
  const service = (env: Record<string, string>) =>
    new MailService(
      new ConfigService({
        SMTP_URL: 'smtp://mail.example.com',
        SMTP_FROM: 'site@example.com',
        ...env,
      }),
    );

  beforeEach(() => {
    sendMail.mockClear();
    jest.mocked(createTransport).mockReset();
    jest.mocked(createTransport).mockReturnValue({ sendMail } as never);
  });

  it('sends to the test inbox outside production, naming the real address', async () => {
    const mail = service({ SMTP_TEST_INBOX: 'team@example.com' });
    expect(await mail.send('laila@example.com', 'Hi', 'Code 1')).toBe(true);
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'team@example.com',
        text: '[Test copy of an email to laila@example.com]\n\nCode 1',
      }),
    );
  });

  it.each([
    { NODE_ENV: 'production', SMTP_TEST_INBOX: 'team@example.com' },
    { NODE_ENV: 'development' },
  ])('sends to the account holder with %p', async (env) => {
    await service(env as Record<string, string>).send(
      'laila@example.com',
      'Hi',
      'Code 1',
    );
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'laila@example.com', text: 'Code 1' }),
    );
  });

  it('needs TLS except for a mail server on this computer', () => {
    service({});
    service({ SMTP_URL: 'smtp://127.0.0.1:1025' });
    const options = jest
      .mocked(createTransport)
      .mock.calls.map(
        ([value]) => (value as { requireTLS: boolean }).requireTLS,
      );
    expect(options).toEqual([true, false]);
  });
});
