import { BillerServiceType, BillerStatus } from '../enum/biller-catalog.enum';
import type { BillerServiceEntity } from '../model/biller-service.entity';
import type { BillerEntity } from '../model/biller.entity';
import type { BillerServiceRepository } from '../repository/biller-service.repository';
import type { BillerRepository } from '../repository/biller.repository';
import { BillerCatalogPortService } from './biller-catalog-port.service';

function setup(biller: Partial<BillerEntity> | null, services: Array<Partial<BillerServiceEntity>>) {
  const billers = {
    findByCode: jest.fn(async (code: string) =>
      biller && code === 'electroco'
        ? ({ id: 'b1', code, isEnabled: true, status: BillerStatus.ACTIVE, ...biller } as BillerEntity)
        : null,
    ),
  } as unknown as BillerRepository;
  const findByBillerId = jest.fn(async (_billerId: string, _includeDisabled?: boolean) =>
    services.map((s) => ({ isEnabled: true, ...s }) as BillerServiceEntity),
  );
  const serviceRepo = { findByBillerId } as unknown as BillerServiceRepository;
  return { service: new BillerCatalogPortService(billers, serviceRepo), findByBillerId };
}

const electricity = { id: 's1', serviceType: BillerServiceType.ELECTRICITY };

describe('BillerCatalogPortService', () => {
  it('finds a service of an enabled biller', async () => {
    const { service } = setup({}, [electricity]);

    await expect(service.findService('electroco', 'ELECTRICITY')).resolves.toEqual({
      billerId: 'b1',
      billerCode: 'electroco',
      serviceId: 's1',
      serviceType: 'ELECTRICITY',
      enabled: true,
    });
  });

  it('ignores the case and the spaces of the code', async () => {
    const { service } = setup({}, [electricity]);

    await expect(service.findService('  ElectroCo ', 'ELECTRICITY')).resolves.toMatchObject({
      billerCode: 'electroco',
    });
  });

  it('asks for disabled services too, so that it can tell they are disabled', async () => {
    const { service, findByBillerId } = setup({}, [electricity]);

    await service.findService('electroco', 'ELECTRICITY');

    expect(findByBillerId).toHaveBeenCalledWith('b1', true);
  });

  it.each([
    ['a disabled biller', { isEnabled: false }, [electricity]],
    ['a biller with status DISABLED', { status: BillerStatus.DISABLED }, [electricity]],
    ['a disabled service', {}, [{ ...electricity, isEnabled: false }]],
  ])('reports %s as not enabled', async (_name, biller, services) => {
    const { service } = setup(biller, services);

    await expect(service.findService('electroco', 'ELECTRICITY')).resolves.toMatchObject({
      enabled: false,
    });
  });

  it('gives null for an unknown biller', async () => {
    const { service } = setup(null, []);

    await expect(service.findService('nobody', 'ELECTRICITY')).resolves.toBeNull();
  });

  it('gives null when the biller has no service of that type', async () => {
    const { service } = setup({}, [electricity]);

    await expect(service.findService('electroco', 'WATER')).resolves.toBeNull();
  });
});
