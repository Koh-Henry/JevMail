import { describe, expect, it } from 'vitest';
import { defaultDataDir } from '../src/paths.ts';

describe('defaultDataDir', () => {
  it('uses LOCALAPPDATA on Windows', () => {
    expect(defaultDataDir('win32', { LOCALAPPDATA: 'C:\\L' }, 'C:\\Users\\a')).toBe(
      'C:\\L\\JevMail',
    );
  });
  it('falls back to AppData/Local on Windows', () => {
    expect(defaultDataDir('win32', {}, 'C:\\Users\\a')).toBe(
      'C:\\Users\\a\\AppData\\Local\\JevMail',
    );
  });
  it('uses Application Support on macOS', () => {
    expect(defaultDataDir('darwin', {}, '/Users/a')).toBe(
      '/Users/a/Library/Application Support/JevMail',
    );
  });
  it('uses XDG_STATE_HOME or ~/.local/state elsewhere', () => {
    expect(defaultDataDir('linux', { XDG_STATE_HOME: '/s' }, '/home/a')).toBe('/s/jevmail');
    expect(defaultDataDir('linux', {}, '/home/a')).toBe('/home/a/.local/state/jevmail');
  });
});
