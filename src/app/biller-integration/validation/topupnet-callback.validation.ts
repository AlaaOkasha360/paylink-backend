import { BadRequestException } from '@nestjs/common';
import type { TopUpNetCallbackDto } from '../dto/topupnet-callback.dto';

export function validateTopUpNetCallback(
  payload: unknown,
): TopUpNetCallbackDto {
  if (!payload || typeof payload !== 'object') {
    throw new BadRequestException('TopUpNet callback body must be a JSON object');
  }

  const record = payload as Record<string, unknown>;

  if (typeof record.reference !== 'string' || !record.reference.trim()) {
    throw new BadRequestException('Callback "reference" is required');
  }

  if (record.status !== 'success' && record.status !== 'failed') {
    throw new BadRequestException(
      'Callback "status" must be either "success" or "failed"',
    );
  }

  return {
    eventId:
      typeof record.eventId === 'string' && record.eventId.trim()
        ? record.eventId.trim()
        : undefined,
    reference: record.reference.trim(),
    billerReference:
      typeof record.billerReference === 'string' && record.billerReference.trim()
        ? record.billerReference.trim()
        : undefined,
    status: record.status,
    reason:
      typeof record.reason === 'string' && record.reason.trim()
        ? record.reason.trim()
        : undefined,
  };
}
