
import { ConfigService } from '@nestjs/config';

import { RefundRecoveryService } from './refund-recovery.service';
import { RefundReconciliationService } from './refund-reconciliation.service';

describe('PAY-03 refund recovery worker', () => {
  const reconcile = jest.fn();

  const records = [
    { _id: { toString: () => 'refund-1' } },
    { _id: { toString: () => 'refund-2' } },
  ];

  const exec = jest.fn().mockResolvedValue(records);
  const select = jest.fn(() => ({ exec }));
  const limit = jest.fn(() => ({ select }));
  const sort = jest.fn(() => ({ limit }));
  const find = jest.fn(() => ({ sort }));

  const service = new RefundRecoveryService(
    { find } as never,
    { reconcile } as unknown as RefundReconciliationService,
    {
      get: jest.fn().mockReturnValue('false'),
    } as unknown as ConfigService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    exec.mockResolvedValue(records);
    reconcile.mockResolvedValue(undefined);
  });

  it('reconciles unresolved refund records', async () => {
    const result = await service.runOnce();

    expect(result).toEqual({
      examined: 2,
      failures: 0,
      skipped: false,
    });

    expect(reconcile).toHaveBeenCalledWith('refund-1');
    expect(reconcile).toHaveBeenCalledWith('refund-2');
  });

  it('continues processing after one refund fails', async () => {
    reconcile
      .mockRejectedValueOnce(new Error('Stripe unavailable'))
      .mockResolvedValueOnce(undefined);

    const result = await service.runOnce();

    expect(result.examined).toBe(2);
    expect(result.failures).toBe(1);
    expect(reconcile).toHaveBeenCalledTimes(2);
  });
});
