import { validate } from 'class-validator';
import { SearchUsersDto, UpdateProfileDto, UpdatePrivacySettingsDto } from './users.dto';

describe('user DTO validation', () => {
  it('accepts a non-empty display name and user search query', async () => {
    expect(await validate(Object.assign(new UpdateProfileDto(), { displayName: 'Sahil' }))).toHaveLength(0);
    expect(await validate(Object.assign(new SearchUsersDto(), { query: 'sah' }))).toHaveLength(0);
  });

  it('rejects whitespace-only display names and search queries', async () => {
    const profile = Object.assign(new UpdateProfileDto(), { displayName: '   \\t' });
    const search = Object.assign(new SearchUsersDto(), { query: '   ' });
    expect((await validate(profile)).map(error => error.property)).toContain('displayName');
    expect((await validate(search)).map(error => error.property)).toContain('query');
  });

  it('accepts boolean privacy preferences and rejects non-booleans', async () => {
    const valid = Object.assign(new UpdatePrivacySettingsDto(), {
      readReceiptsEnabled: false, showOnlineStatus: true,
    });
    expect(await validate(valid)).toHaveLength(0);
    const invalid = Object.assign(new UpdatePrivacySettingsDto(), {
      readReceiptsEnabled: 'false', showOnlineStatus: 1,
    });
    expect((await validate(invalid)).map(error => error.property).sort())
      .toEqual(['readReceiptsEnabled', 'showOnlineStatus']);
  });
});
