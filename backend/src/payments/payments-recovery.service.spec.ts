import { Types } from 'mongoose';
import { PaymentsRecoveryService } from './payments-recovery.service';
import { PaymentRefundStatus, PaymentStatus } from './schemas/payment.schema';

describe('PaymentsRecoveryService', () => {
  const refunds = jest.fn();
  const cancellations = jest.fn();
  const find = jest.fn();
  const get = jest.fn().mockReturnValue(undefined);
  const query = (items: Array<{ _id: Types.ObjectId }>) => ({
    sort: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue(items),
  });

  const makeWorker = () =>
    new PaymentsRecoveryService(
      { find } as never,
      {
        recoverExpiredBookingRefund: refunds,
        cancelPaymentForExpiredBooking: cancellations,
      } as never,
      { get } as never,
    );

  beforeEach(() => {
    jest.clearAllMocks();
    find.mockReturnValue(query([]));
    refunds.mockResolvedValue(PaymentRefundStatus.SUCCEEDED);
    cancellations.mockResolvedValue('not_expired');
  });

  it('is disabled unless explicitly enabled', () => {
    const worker = makeWorker();
    worker.onModuleInit();
    expect(get).toHaveBeenCalledWith('PAYMENTS_RECOVERY_ENABLED');
    expect(find).not.toHaveBeenCalled();
    worker.onModuleDestroy();
  });

  it('recovers pending refunds and checks outstanding PaymentIntents', async () => {
    const refundId = new Types.ObjectId();
    const cancellationId = new Types.ObjectId();
    find
      .mockReturnValueOnce(query([{ _id: refundId }]))
      .mockReturnValueOnce(query([{ _id: cancellationId }]));

    const stats = await makeWorker().runOnce();

    expect(stats).toEqual({
      refundsExamined: 1,
      cancellationsExamined: 1,
      failures: 0,
      skipped: false,
    });
    expect(refunds).toHaveBeenCalledWith(refundId.toString());
    expect(cancellations).toHaveBeenCalledWith(cancellationId.toString());
    expect(find.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        status: PaymentStatus.SUCCEEDED,
        refundStatus: {
          $in: expect.arrayContaining([
            PaymentRefundStatus.REQUESTING,
            PaymentRefundStatus.PENDING,
          ]) as unknown[],
        },
      }),
    );
  });

  it('records a per-payment failure without abandoning the recovery cycle', async () => {
    const refundId = new Types.ObjectId();
    find.mockReturnValueOnce(query([{ _id: refundId }]))
      .mockReturnValueOnce(query([]));
    refunds.mockRejectedValueOnce(new Error('Stripe state uncertain'));

    const stats = await makeWorker().runOnce();
    expect(stats.failures).toBe(1);
    expect(stats.refundsExamined).toBe(1);
    expect(stats.cancellationsExamined).toBe(0);
  });
});
