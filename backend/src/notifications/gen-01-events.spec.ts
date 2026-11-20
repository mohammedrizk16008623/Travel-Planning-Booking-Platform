import { ConfigModule } from '@nestjs/config';
import { getModelToken, MongooseModule } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';

import { AdminService } from '../admin/admin.service';
import { AuthService } from '../auth/auth.service';
import { HOTEL_NOTIFICATIONS_PORT } from '../hotel-bookings/hotel-bookings.constants';
import { HotelBookingsModule } from '../hotel-bookings/hotel-bookings.module';
import { HotelBookingsService } from '../hotel-bookings/hotel-bookings.service';
import { HotelReservationsService } from '../hotel-bookings/hotel-reservations.service';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { NotificationsService } from './notifications.service';

/**
 * GEN-01: events that must create in-app notifications reach the shared
 * NotificationsService. Flight bookings, refunds and provider suspension are
 * not built yet; flight schedule changes are written by the flights module.
 */
describe('GEN-01 notification events', () => {
  describe('account suspension and reactivation (admin)', () => {
    const adminId = '507f1f77bcf86cd799439011';
    const targetId = '507f1f77bcf86cd799439012';

    const userModel = { findById: jest.fn(), findOneAndUpdate: jest.fn() };
    const authService = { verifyAccessToken: jest.fn() };
    const notifications = { notify: jest.fn() };
    let service: AdminService;

    const account = (status: UserStatus) => ({
      _id: { toString: () => targetId },
      name: 'Test User',
      email: 'test@example.com',
      role: UserRole.USER,
      status,
    });

    beforeEach(async () => {
      jest.resetAllMocks();
      notifications.notify.mockResolvedValue(undefined);
      const moduleRef = await Test.createTestingModule({
        providers: [
          AdminService,
          { provide: getModelToken(User.name), useValue: userModel },
          { provide: AuthService, useValue: authService },
          { provide: NotificationsService, useValue: notifications },
        ],
      }).compile();
      service = moduleRef.get(AdminService);

      authService.verifyAccessToken.mockResolvedValue({ userId: adminId });
      userModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: adminId,
          role: UserRole.ADMIN,
          status: UserStatus.ACTIVE,
        }),
      });
    });

    it('notifies the user when their account is suspended', async () => {
      userModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue(account(UserStatus.SUSPENDED)),
      });

      await service.suspendAccount(targetId, 'token');

      expect(notifications.notify).toHaveBeenCalledTimes(1);
      expect(notifications.notify).toHaveBeenCalledWith(targetId, {
        type: 'account_suspended',
        title: 'Your account was suspended',
        message: expect.any(String) as string,
      });
    });

    it('notifies the user when their account is reactivated', async () => {
      userModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue(account(UserStatus.ACTIVE)),
      });

      await service.reactivateAccount(targetId, 'token');

      expect(notifications.notify).toHaveBeenCalledWith(
        targetId,
        expect.objectContaining({ type: 'account_reactivated' }),
      );
    });

    it('a failed notification does not undo the suspension', async () => {
      userModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue(account(UserStatus.SUSPENDED)),
      });
      notifications.notify.mockRejectedValue(new Error('database down'));

      const result = await service.suspendAccount(targetId, 'token');
      expect(result.message).toBe('Account suspended successfully');
    });

    it('sends nothing when the suspension is refused', async () => {
      userModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });
      userModel.findById
        .mockReturnValueOnce({
          exec: jest.fn().mockResolvedValue({
            _id: adminId,
            role: UserRole.ADMIN,
            status: UserStatus.ACTIVE,
          }),
        })
        .mockReturnValueOnce({
          exec: jest.fn().mockResolvedValue(account(UserStatus.SUSPENDED)),
        });

      await expect(service.suspendAccount(targetId, 'token')).rejects.toThrow(
        'Account is already suspended',
      );
      expect(notifications.notify).not.toHaveBeenCalled();
    });
  });

  describe('hotel booking confirmation and cancellation (wiring)', () => {
    let mongo: MongoMemoryServer;

    beforeAll(async () => {
      mongo = await MongoMemoryServer.create();
    }, 120_000);

    afterAll(async () => {
      await mongo?.stop();
    });

    it('the hotel booking services receive the shared NotificationsService', async () => {
      process.env.JWT_SECRET ??= 'gen-01-test-secret';
      const moduleRef = await Test.createTestingModule({
        imports: [
          ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
          MongooseModule.forRoot(mongo.getUri()),
          HotelBookingsModule,
        ],
      }).compile();

      try {
        const shared = moduleRef.get(NotificationsService, { strict: false });

        // Their existing notifyConfirmed / notifyCancelled calls now reach
        // the inbox instead of being skipped.
        for (const token of [HotelBookingsService, HotelReservationsService]) {
          const service = moduleRef.get<object>(token, { strict: false });
          expect(
            (service as unknown as { notifications?: unknown }).notifications,
          ).toBe(shared);
        }
        const port: unknown = moduleRef.get(HOTEL_NOTIFICATIONS_PORT, {
          strict: false,
        });
        expect(port).toBe(shared);
      } finally {
        // Always close the database connection, or Jest never exits.
        await moduleRef.close();
      }
    }, 60_000);
  });
});
