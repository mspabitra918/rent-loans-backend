import { waitUntil } from '@vercel/functions';
import { JobsService } from './jobs.service';

jest.mock('@vercel/functions', () => ({ waitUntil: jest.fn() }));

describe('JobsService.kick', () => {
  const build = () => {
    const service = new JobsService({} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any) as any;
    const queue: { id: string }[] = [];
    const delivered: string[] = [];
    service.claim = jest.fn(async () => queue.splice(0));
    service.deliver = jest.fn(async (job: { id: string }) => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      delivered.push(job.id);
    });
    return { service, queue, delivered };
  };

  beforeEach(() => jest.mocked(waitUntil).mockClear());

  it('hands the platform a promise that ends only after delivery', async () => {
    const { service, queue, delivered } = build();
    queue.push({ id: 'a' });
    service.kick();
    expect(delivered).toEqual([]);
    await jest.mocked(waitUntil).mock.calls[0][0];
    expect(delivered).toEqual(['a']);
  });

  it('delivers a job added after the current run made its last claim', async () => {
    const { service, queue, delivered } = build();
    service.claim.mockImplementationOnce(async () => {
      // Nothing was queued when this claim ran, but another request kicks before it returns.
      queue.push({ id: 'b' });
      service.kick();
      return [];
    });
    service.kick();
    await jest.mocked(waitUntil).mock.calls[0][0];
    expect(delivered).toEqual(['b']);
  });
});
