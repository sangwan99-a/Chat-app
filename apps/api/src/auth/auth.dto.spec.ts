import { validate } from 'class-validator';
import { ChangePasswordDto, LoginDto, LogoutDto, RefreshTokenDto, RegisterDto } from './auth.dto';

describe('authentication DTO validation', () => {
  const validRegister = () => Object.assign(new RegisterDto(), {
    installationId: '00000000-0000-4000-8000-000000000001',
    username: 'chat_user', displayName: 'Chat User', password: 'correct horse battery',
  });

  it('accepts valid registration and login payloads', async () => {
    expect(await validate(validRegister())).toHaveLength(0);
    const login = Object.assign(new LoginDto(), {
      installationId: '00000000-0000-4000-8000-000000000001',
      identifier: 'chat_user', password: 'correct horse battery',
    });
    expect(await validate(login)).toHaveLength(0);
  });

  it('rejects whitespace-only installation labels and login identifiers', async () => {
    const register = validRegister(); register.installationLabel = '   \t';
    const login = Object.assign(new LoginDto(), {
      installationId: '00000000-0000-4000-8000-000000000001',
      installationLabel: '  ', identifier: '   ', password: 'correct horse battery',
    });
    expect((await validate(register)).map(error => error.property)).toContain('installationLabel');
    expect((await validate(login)).map(error => error.property).sort()).toEqual(['identifier', 'installationLabel']);
  });

  it('rejects invalid installation identifiers and short passwords', async () => {
    const register = validRegister(); register.installationId = 'not-a-uuid'; register.password = 'short';
    expect((await validate(register)).map(error => error.property).sort()).toEqual(['installationId', 'password']);
  });

  it('accepts only 64-character URL-safe refresh tokens for refresh and logout', async () => {
    const token = 'A'.repeat(64);
    expect(await validate(Object.assign(new RefreshTokenDto(), { refreshToken: token }))).toHaveLength(0);
    expect(await validate(Object.assign(new LogoutDto(), { refreshToken: token }))).toHaveLength(0);
    for (const invalid of ['too-short', 'A'.repeat(63), 'A'.repeat(63) + '+']) {
      expect((await validate(Object.assign(new RefreshTokenDto(), { refreshToken: invalid }))).map(error => error.property)).toContain('refreshToken');
    }
  });

  it('enforces password length limits for credential changes', async () => {
    const valid = Object.assign(new ChangePasswordDto(), {
      currentPassword: 'current-password-long', newPassword: 'replacement-password-long',
    });
    expect(await validate(valid)).toHaveLength(0);
    const invalid = Object.assign(new ChangePasswordDto(), { currentPassword: 'short', newPassword: 'also-short' });
    expect((await validate(invalid)).map(error => error.property).sort()).toEqual(['currentPassword', 'newPassword']);
  });
});
