import { validate } from 'class-validator';
import { ClaimMlsKeyPackageDto, PublishMlsKeyPackagesDto } from './mls-key-package.dto';

describe('MLS KeyPackage DTO validation', () => {
  it('accepts a bounded canonical package batch', async () => {
    const dto = Object.assign(new PublishMlsKeyPackagesDto(), { keyPackages: ['AQID', 'BAUG'] });
    expect(await validate(dto)).toHaveLength(0);
  });
  it('rejects an empty package list', async () => {
    const dto = Object.assign(new PublishMlsKeyPackagesDto(), { keyPackages: [] });
    expect((await validate(dto)).map(e => e.property)).toContain('keyPackages');
  });
  it('rejects more than twenty packages', async () => {
    const dto = Object.assign(new PublishMlsKeyPackagesDto(), { keyPackages: Array(21).fill('AQID') });
    expect((await validate(dto)).map(e => e.property)).toContain('keyPackages');
  });
  it('rejects non-string package entries', async () => {
    const dto = Object.assign(new PublishMlsKeyPackagesDto(), { keyPackages: ['AQID', 42] });
    expect((await validate(dto)).map(e => e.property)).toContain('keyPackages');
  });
  it('rejects non-canonical package Base64', async () => {
    const dto = Object.assign(new PublishMlsKeyPackagesDto(), { keyPackages: ['AQI'] });
    expect((await validate(dto)).map(e => e.property)).toContain('keyPackages');
  });
  it('rejects packages above 24 KiB', async () => {
    const dto = Object.assign(new PublishMlsKeyPackagesDto(), { keyPackages: [Buffer.alloc(24 * 1024 + 1).toString('base64')] });
    expect((await validate(dto)).map(e => e.property)).toContain('keyPackages');
  });
  it('accepts a valid stable claim identifier', async () => {
    const dto = Object.assign(new ClaimMlsKeyPackageDto(), { claimId: 'claim_token_01' });
    expect(await validate(dto)).toHaveLength(0);
  });
  it('rejects missing, short, long, and unsafe claim identifiers', async () => {
    for (const claimId of ['', 'short', 'x'.repeat(65), 'claim/id-01']) {
      const dto = Object.assign(new ClaimMlsKeyPackageDto(), { claimId });
      expect((await validate(dto)).map(e => e.property)).toContain('claimId');
    }
  });
});
