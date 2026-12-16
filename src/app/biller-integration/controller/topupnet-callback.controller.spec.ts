import { BadRequestException } from '@nestjs/common';
import { TopUpNetCallbackController } from './topupnet-callback.controller';
import type { TopUpNetCallbackService } from '../service/topupnet-callback.service';

describe('TopUpNetCallbackController', () => {
  const handleCallback = jest.fn();
  const service = {
    handleCallback,
  } as unknown as TopUpNetCallbackService;

  let controller: TopUpNetCallbackController;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new TopUpNetCallbackController(service);
  });

  it('validates and forwards valid TopUpNet callback payloads', async () => {
    handleCallback.mockResolvedValueOnce({
      acknowledged: true,
      reference: 'PAY-1',
      result: 'APPLIED',
      duplicate: false,
    });

    const res = await controller.receiveTopUpNetCallback({
      eventId: 'EVT-1',
      reference: ' PAY-1 ',
      billerReference: 'TOPUP-1',
      status: 'success',
    });

    expect(handleCallback).toHaveBeenCalledWith({
      eventId: 'EVT-1',
      reference: 'PAY-1',
      billerReference: 'TOPUP-1',
      status: 'success',
      reason: undefined,
    });
    expect(res.acknowledged).toBe(true);
  });

  it('rejects malformed payloads with BadRequestException', async () => {
    await expect(controller.receiveTopUpNetCallback(null)).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      controller.receiveTopUpNetCallback({ status: 'success' }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      controller.receiveTopUpNetCallback({
        reference: 'PAY-1',
        status: 'invalid',
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
