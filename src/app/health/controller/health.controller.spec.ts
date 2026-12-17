// src/app/health/controller/health.controller.spec.ts
import { HealthController } from './health.controller';
import { HealthCheckService, TypeOrmHealthIndicator } from '@nestjs/terminus';
import { BrokerHealthIndicator } from '../indicator/broker.health-indicator';

describe('HealthController', () => {
  let controller: HealthController;

  const healthCheckResult = {
    status: 'ok',
    info: {
      database: {
        status: 'up',
      },
    },
    error: {},
    details: {
      database: {
        status: 'up',
      },
    },
  };

  const healthCheckService = {
    check: jest.fn().mockResolvedValue(healthCheckResult),
  };

  const typeOrmHealthIndicator = {
    pingCheck: jest.fn().mockResolvedValue({
      database: {
        status: 'up',
      },
    }),
  };

  const brokerHealthIndicator = {
    isHealthy: jest.fn().mockReturnValue({ broker: { status: 'up' } }),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    healthCheckService.check.mockResolvedValue(healthCheckResult);

    controller = new HealthController(
      healthCheckService as unknown as HealthCheckService,
      typeOrmHealthIndicator as unknown as TypeOrmHealthIndicator,
      brokerHealthIndicator as unknown as BrokerHealthIndicator,
    );
  });

  it('should run the database and broker checks and return the result', async () => {
    const result = await controller.check();

    expect(healthCheckService.check).toHaveBeenCalledTimes(1);
    expect(healthCheckService.check).toHaveBeenCalledWith([
      expect.any(Function),
      expect.any(Function),
    ]);
    expect(result).toEqual(healthCheckResult);

    const checks = healthCheckService.check.mock.calls[0][0];
    await checks[0]();

    expect(typeOrmHealthIndicator.pingCheck).toHaveBeenCalledWith('database');

    await checks[1]();
    expect(brokerHealthIndicator.isHealthy).toHaveBeenCalledTimes(1);
  });
});
