import type { UserSettings } from '../types/radio';

const USER_SETTINGS_KEY = 'spotifyfm_user_settings_v1';

export const DEFAULT_USER_SETTINGS: UserSettings = {
  providers: {
    spotify: true,
    youtube: false,
  },
};

export function loadUserSettings(): UserSettings {
  try {
    const raw = localStorage.getItem(USER_SETTINGS_KEY);
    if (!raw) return { providers: { ...DEFAULT_USER_SETTINGS.providers } };
    const parsed = JSON.parse(raw) as Partial<UserSettings>;
    return {
      providers: {
        spotify: typeof parsed.providers?.spotify === 'boolean' ? parsed.providers.spotify : true,
        youtube: typeof parsed.providers?.youtube === 'boolean' ? parsed.providers.youtube : false,
      },
    };
  } catch {
    return { providers: { ...DEFAULT_USER_SETTINGS.providers } };
  }
}

export function saveUserSettings(settings: UserSettings): void {
  try {
    localStorage.setItem(USER_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export function hasAnyEnabledProvider(settings: UserSettings): boolean {
  return settings.providers.spotify || settings.providers.youtube;
}
