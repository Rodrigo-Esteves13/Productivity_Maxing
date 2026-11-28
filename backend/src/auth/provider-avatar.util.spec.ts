import {
  providerAvatarOrigin,
  shouldSyncProviderAvatar,
  trustedProviderAvatar,
} from './provider-avatar.util';

const GOOGLE_OLD = 'https://lh3.googleusercontent.com/a/OLD=s96-c';
const GOOGLE_NEW = 'https://lh3.googleusercontent.com/a/NEW=s96-c';
const GITHUB = 'https://avatars.githubusercontent.com/u/1?v=4';
const UPLOADED =
  'https://x.supabase.co/storage/v1/object/public/avatars/user/a.png';

describe('providerAvatarOrigin', () => {
  it('recognizes the hosts of each provider', () => {
    expect(providerAvatarOrigin(GOOGLE_OLD)).toBe('google');
    expect(providerAvatarOrigin(GITHUB)).toBe('github');
    expect(
      providerAvatarOrigin('https://cdn.discordapp.com/avatars/1/a.png'),
    ).toBe('discord');
  });

  it('rejeita http, hosts desconhecidos, lookalikes e lixo', () => {
    expect(
      providerAvatarOrigin('http://lh3.googleusercontent.com/a'),
    ).toBeNull();
    expect(providerAvatarOrigin(UPLOADED)).toBeNull();
    expect(
      providerAvatarOrigin('https://googleusercontent.com.evil.test/a'),
    ).toBeNull();
    expect(providerAvatarOrigin('javascript:alert(1)')).toBeNull();
    expect(providerAvatarOrigin('not a url')).toBeNull();
    expect(providerAvatarOrigin(null)).toBeNull();
  });
});

describe('trustedProviderAvatar', () => {
  it('returns the URL only when it is trusted', () => {
    expect(trustedProviderAvatar(GITHUB)).toBe(GITHUB);
    expect(trustedProviderAvatar('https://evil.test/a.png')).toBeNull();
    expect(trustedProviderAvatar(undefined)).toBeNull();
  });
});

describe('shouldSyncProviderAvatar', () => {
  it('fills it when there is no avatar', () => {
    expect(shouldSyncProviderAvatar(null, GOOGLE_NEW)).toBe(true);
  });

  it('follows a photo change on the same provider', () => {
    expect(shouldSyncProviderAvatar(GOOGLE_OLD, GOOGLE_NEW)).toBe(true);
  });

  it('does not write if the photo is the same', () => {
    expect(shouldSyncProviderAvatar(GOOGLE_OLD, GOOGLE_OLD)).toBe(false);
  });

  it('never overwrites a photo uploaded by the user', () => {
    expect(shouldSyncProviderAvatar(UPLOADED, GOOGLE_NEW)).toBe(false);
  });

  it('never overwrites the photo of another provider', () => {
    expect(shouldSyncProviderAvatar(GITHUB, GOOGLE_NEW)).toBe(false);
  });

  it('ignores new photos that are not trusted', () => {
    expect(shouldSyncProviderAvatar(GOOGLE_OLD, 'https://evil.test/a')).toBe(
      false,
    );
    expect(shouldSyncProviderAvatar(null, 'https://evil.test/a')).toBe(false);
  });
});
