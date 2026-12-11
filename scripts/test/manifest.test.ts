import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildManifest,
  DEV_ORIGIN,
  findLocalUrls,
  ManifestError,
  spaRedirectUri,
  validateOrigin,
  validateVersion,
} from '../manifest.ts';

const SOURCE = readFileSync(new URL('../../manifest/manifest.xml', import.meta.url), 'utf8');
const ORIGIN = 'https://jevmail.example.com';

function manifestError(run: () => unknown): ManifestError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ManifestError);
    return error as ManifestError;
  }
  throw new Error('expected a ManifestError');
}

describe('validateOrigin', () => {
  it.each([
    ['https://jevmail.example.com', 'https://jevmail.example.com'],
    ['https://jevmail.example.com/', 'https://jevmail.example.com'],
    ['  https://JevMail.Example.com  ', 'https://jevmail.example.com'],
    ['https://jevmail.example.com:8443', 'https://jevmail.example.com:8443'],
    ['https://jevmail.example.com:443', 'https://jevmail.example.com'],
  ])('accepts %j', (input, expected) => {
    expect(validateOrigin(input)).toBe(expected);
  });

  it.each([
    [undefined, /Missing origin/],
    ['', /Missing origin/],
    ['jevmail.example.com', /valid URL/],
    ['http://jevmail.example.com', /https/],
    ['https://localhost', /localhost/],
    ['https://localhost:3000', /localhost/],
    ['https://LOCALHOST:3000', /localhost/],
    ['https://addin.localhost', /localhost/],
    ['https://127.0.0.1:3000', /localhost/],
    ['https://127.1.2.3', /localhost/],
    ['https://[::1]:3000', /localhost/],
    ['https://jevmail.example.com/addin', /path/],
    ['https://jevmail.example.com/?x=1', /path, query/],
    ['https://jevmail.example.com/#top', /fragment/],
    ['https://jevmail.example.com?', /path, query/],
    ['https://user:pw@jevmail.example.com', /credentials/],
  ])('rejects %j', (input, message) => {
    expect(manifestError(() => validateOrigin(input)).message).toMatch(message);
  });
});

describe('validateVersion', () => {
  it.each(['1.0.0.0', '0.2.0.0', '12.34.56.78'])('accepts %s', (version) => {
    expect(validateVersion(version)).toBe(version);
  });

  it.each(['1.0.0', '1.0.0.0.0', 'v1.0.0.0', '1.0.0.a', '1..0.0', ''])('rejects %j', (version) => {
    expect(() => validateVersion(version)).toThrow(ManifestError);
  });
});

describe('buildManifest', () => {
  it('replaces every development URL with the origin', () => {
    // The development header comment is replaced as a whole, so count URLs outside comments.
    const devCount = SOURCE.replace(/<!--[\s\S]*?-->/g, '').split(DEV_ORIGIN).length - 1;
    expect(devCount).toBeGreaterThan(0);
    const { xml, replaced, version } = buildManifest(SOURCE, { origin: ORIGIN });
    expect(replaced).toBe(devCount);
    expect(xml).not.toContain('localhost');
    expect(findLocalUrls(xml)).toEqual([]);
    expect(xml).toContain(`<SourceLocation DefaultValue="${ORIGIN}/taskpane.html"/>`);
    expect(xml).toContain(`DefaultValue="${ORIGIN}/assets/icon-16.png"`);
    expect(xml).toContain('Production manifest for https://jevmail.example.com');
    expect(version).toBe('0.1.0.0');
  });

  it('keeps the manifest Id', () => {
    const id = /<Id>([^<]+)<\/Id>/.exec(SOURCE)?.[1];
    expect(id).toBeTruthy();
    expect(buildManifest(SOURCE, { origin: ORIGIN }).xml).toContain(`<Id>${id}</Id>`);
  });

  it('sets the version and support URL when given', () => {
    const { xml } = buildManifest(SOURCE, {
      origin: ORIGIN,
      version: '1.2.0.0',
      supportUrl: 'https://help.example.com/jevmail?a=1&b=2',
    });
    expect(xml).toContain('<Version>1.2.0.0</Version>');
    expect(xml).toContain(
      '<SupportUrl DefaultValue="https://help.example.com/jevmail?a=1&amp;b=2"/>',
    );
  });

  it('rejects a malformed version or support URL', () => {
    expect(() => buildManifest(SOURCE, { origin: ORIGIN, version: '1.2' })).toThrow(ManifestError);
    expect(() =>
      buildManifest(SOURCE, { origin: ORIGIN, supportUrl: 'http://help.example.com' }),
    ).toThrow(ManifestError);
  });

  it('refuses to finish when another localhost URL would remain', () => {
    const source = SOURCE.replace(
      '</OfficeApp>',
      '<!-- https://localhost:4000/debug.html --></OfficeApp>',
    );
    const error = manifestError(() => buildManifest(source, { origin: ORIGIN }));
    expect(error.message).toContain('https://localhost:4000/debug.html');
    const loopback = SOURCE.replace(
      '</OfficeApp>',
      '<x a="https://127.0.0.1:3000/x"/></OfficeApp>',
    );
    expect(() => buildManifest(loopback, { origin: ORIGIN })).toThrow(/would remain/);
  });

  it('fails when the source has no development URLs', () => {
    const production = buildManifest(SOURCE, { origin: ORIGIN }).xml;
    expect(() => buildManifest(production, { origin: ORIGIN })).toThrow(/No https:\/\/localhost/);
  });
});

describe('spaRedirectUri', () => {
  it('uses the host, including a non-default port', () => {
    expect(spaRedirectUri(ORIGIN)).toBe('brk-multihub://jevmail.example.com');
    expect(spaRedirectUri('https://jevmail.example.com:8443')).toBe(
      'brk-multihub://jevmail.example.com:8443',
    );
  });
});
