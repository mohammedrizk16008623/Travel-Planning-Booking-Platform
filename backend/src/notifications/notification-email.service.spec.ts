import { ConfigService } from '@nestjs/config';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { NotificationEmailService } from './notification-email.service';

describe('Development SMTP delivery (GEN-01-B)', () => {
  it('sends GEN notifications and moderator invitations to the test inbox', async () => {
    const recipients: string[] = [];
    const delivered: string[] = [];
    const server = createServer((socket) => {
      socket.setEncoding('utf8');
      socket.write('220 local.test ESMTP\r\n');
      let buffer = '';
      let message: string[] | undefined;
      socket.on('data', (chunk: string) => {
        buffer += chunk;
        let end = buffer.indexOf('\r\n');
        while (end >= 0) {
          const line = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          end = buffer.indexOf('\r\n');
          if (message) {
            if (line === '.') {
              delivered.push(message.join('\n'));
              message = undefined;
              socket.write('250 accepted\r\n');
            } else {
              message.push(line);
            }
          } else if (line === 'DATA') {
            message = [];
            socket.write('354 enter message\r\n');
          } else if (line === 'QUIT') {
            socket.end('221 closing\r\n');
          } else {
            if (line.startsWith('RCPT TO:')) recipients.push(line);
            socket.write('250 OK\r\n');
          }
        }
      });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const address = server.address();
      if (!address || typeof address === 'string')
        throw new Error('No SMTP port');
      const config = new ConfigService({
        NODE_ENV: 'test',
        GEN_SMTP_URL: `smtp://127.0.0.1:${address.port}`,
        GEN_SMTP_FROM: 'travel@example.test',
        SMTP_TEST_INBOX: 'test-inbox@example.test',
      });
      const users = { findById: jest.fn() };
      const mail = new NotificationEmailService(config, users as never);
      await mail.sendNotification('user', {
        type: 'payment_refund_updated',
        title: 'Refund completed',
        message: 'The refund was completed.',
      });
      await mail.sendNotification('user', {
        type: 'blog_comment',
        title: 'Blog comment',
        message: 'This event is outside GEN-01.',
      });
      await mail.sendModeratorInvitation('moderator@example.test', 'Ahmed');

      expect(users.findById).not.toHaveBeenCalled();
      expect(recipients).toEqual([
        'RCPT TO:<test-inbox@example.test>',
        'RCPT TO:<test-inbox@example.test>',
      ]);
      expect(delivered[0]).toContain('Subject: Refund completed');
      expect(delivered[1]).toContain(
        'Subject: Your Travel Planning moderator account',
      );
      expect(delivered[1]).toContain('Hello Ahmed');
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});
