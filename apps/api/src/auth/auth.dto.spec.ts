import { validate } from 'class-validator';
import { LoginDto, RegisterDto } from './auth.dto';

describe('authentication DTO validation', () => {
  const validRegister = () => Object.assign(new RegisterDto(), {
    installationId: '00000000-0000-4000-8000-000000000001',
    username: 'chat_user',
    displayName: 'Chat User',
    password: 'correct horse battery',
  });

  it('accepts valid registration and login payloads', async () => {
    expect(await validate(validRegister())).toHaveLength(0);
    const login = Object.assign(new LoginDto(), {
      installationId: '00000000-0000-4000-8000-000000000001',
      identifier: 'chat_user',
      password: 'correct horse battery',
    });
    expect(await validate(login)).toHaveLength(0);
  });

  it('rejects whitespace-only installation labels and login identifiers', async () => {
    const register = validRegister();
    register.installationLabel = '   \t';
    const login = Object.assign(new LoginDto(), {
      installationId: '00000000-0000-4000-8000-000000000001',
      installationLabel: '  ',
      identifier: '   ',
      password: 'correct horse battery',
    });
    expect((await validate(register)).map(error => error.property)).toContain('installationLabel');
    expect((await validate(login)).map(error => error.property).sort())
      .toEqual(['identifier', 'installationLabel']);
  });

  it('rejects invalid installation identifiers and short passwords', async () => {
    const register = validRegister();
    register.installationId = 'not-a-uuid';
    register.password = 'short';
    expect((await validate(register)).map(error => error.property).sort())
      .toEqual(['installationId', 'password']);
  });
});
