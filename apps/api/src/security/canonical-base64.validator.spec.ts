import { validate } from 'class-validator';
import { IsCanonicalBase64 } from './canonical-base64.validator';

class CanonicalBase64Fixture {
  @IsCanonicalBase64()
  value!: string;
}

describe('IsCanonicalBase64', () => {
  const check = async (value: string) => validate(Object.assign(new CanonicalBase64Fixture(), { value }));

  it('accepts canonical padded Base64', async () => {
    expect(await check('AQID')).toHaveLength(0);
    expect(await check('AQ==')).toHaveLength(0);
  });

  it('rejects missing padding', async () => {
    expect(await check('AQ')).not.toHaveLength(0);
  });

  it('rejects non-alphabet characters and whitespace', async () => {
    expect(await check('AQ!D')).not.toHaveLength(0);
    expect(await check('AQID\\n')).not.toHaveLength(0);
  });

  it('rejects non-canonical pad bits', async () => {
    expect(await check('AB==')).not.toHaveLength(0);
  });

  it('rejects empty and non-string values', async () => {
    expect(await check('')).not.toHaveLength(0);
    expect(await validate(Object.assign(new CanonicalBase64Fixture(), { value: 123 }))).not.toHaveLength(0);
  });
});
