import { validate } from 'class-validator';
import {
  OneTimePreKeyDto,
  RegisterDeviceDto,
  RotateSignedPreKeyDto,
} from './device.dto';

describe('device key DTO validation', () => {
  it('rejects empty or undersized public key material', async () => {
    const registration = Object.assign(new RegisterDeviceDto(), {
      identityKey: '',
      signedPreKey: 'AA=',
      signedPreKeyId: 1,
      signedPreKeySignature: 'AQ==',
      oneTimePreKeys: [{ keyId: 1, publicKey: 'Ag==' }],
    });
    const errors = await validate(registration);
    expect(errors.map((error) => error.property)).toContain('identityKey');
    expect(errors.map((error) => error.property)).toContain('signedPreKey');
  });

  it('rejects empty one-time prekey public material', async () => {
    const key = Object.assign(new OneTimePreKeyDto(), {
      keyId: 1,
      publicKey: '',
    });
    const errors = await validate(key);
    expect(errors.map((error) => error.property)).toContain('publicKey');
  });

  it('rejects undersized expected identity and rotated key material', async () => {
    const rotation = Object.assign(new RotateSignedPreKeyDto(), {
      expectedIdentityKey: 'AA=',
      expectedSignedPreKeyId: 1,
      signedPreKeyId: 2,
      signedPreKey: 'AA=',
      signedPreKeySignature: 'AQ=',
    });
    const errors = await validate(rotation);
    expect(errors.map((error) => error.property)).toContain('expectedIdentityKey');
  });
  it('rejects non-canonical Base64 for every registered device key field', async () => {
    const registration = Object.assign(new RegisterDeviceDto(), {
      identityKey: 'AQ!D',
      signedPreKey: 'AQID',
      signedPreKeyId: 1,
      signedPreKeySignature: 'AQID',
      oneTimePreKeys: [{ keyId: 1, publicKey: 'AQID' }],
    });
    expect((await validate(registration)).map((error) => error.property)).toContain('identityKey');

    const rotation = Object.assign(new RotateSignedPreKeyDto(), {
      expectedIdentityKey: 'AQID',
      expectedSignedPreKeyId: 1,
      signedPreKeyId: 2,
      signedPreKey: 'AQID',
      signedPreKeySignature: 'AQ!D',
    });
    expect((await validate(rotation)).map((error) => error.property)).toContain('signedPreKeySignature');
  });

  it('rejects non-canonical one-time prekey bytes', async () => {
    const key = Object.assign(new OneTimePreKeyDto(), { keyId: 1, publicKey: 'AQ' });
    expect((await validate(key)).map((error) => error.property)).toContain('publicKey');
  });

});
