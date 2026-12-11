import { describe, expect, it } from 'vitest';
import {
  buildMcpPackageJson,
  findExternalImports,
  findUnresolvedSubpathImports,
  MCP_REGISTRY_NAME,
} from '../mcpPackage.ts';

const ROOT = {
  dependencies: { '@azure/msal-node': '^7.2.4', '@typesafe-ai/sdk': '^0.6.0', zod: '^4.6.7' },
  devDependencies: {
    '@modelcontextprotocol/sdk': '^1.32.2',
    '@azure/msal-node-extensions': '^5.6.4',
  },
};

describe('buildMcpPackageJson', () => {
  it('takes ranges from dependencies or devDependencies and splits optional ones', () => {
    const pkg = buildMcpPackageJson(ROOT, '0.1.0') as Record<string, Record<string, string>>;
    expect(pkg.dependencies?.['@modelcontextprotocol/sdk']).toBe('^1.32.2');
    expect(pkg.dependencies?.zod).toBe('^4.6.7');
    expect(pkg.optionalDependencies).toEqual({ '@azure/msal-node-extensions': '^5.6.4' });
    expect(pkg).toMatchObject({
      name: 'jevmail',
      version: '0.1.0',
      type: 'module',
      license: 'Apache-2.0',
      engines: { node: '>=22' },
      mcpName: MCP_REGISTRY_NAME,
      bin: { jevmail: 'bin/jevmail.js' },
      files: ['bin', 'server.js', 'README.md', 'LICENSE'],
    });
  });

  it('throws on a missing dependency', () => {
    const { zod: _zod, ...dependencies } = ROOT.dependencies;
    expect(() => buildMcpPackageJson({ ...ROOT, dependencies }, '0.1.0')).toThrow(
      'Missing dependency: zod',
    );
  });
});

describe('findExternalImports', () => {
  it('lists bare package imports only', () => {
    expect(
      findExternalImports(
        'import { a } from "zod"; import("@modelcontextprotocol/sdk/server/mcp.js"); import x from "node:fs"; import y from "./y.js";',
      ),
    ).toEqual(['zod', '@modelcontextprotocol/sdk']);
  });
});

describe('findExternalImports forms', () => {
  it('handles export-from and no-space forms', () => {
    expect(findExternalImports('export { a } from "zod";import"x";import y from\'@a/b\';')).toEqual(
      ['zod', 'x', '@a/b'],
    );
  });

  it('dedupes scoped subpaths', () => {
    expect(findExternalImports('import "@a/b/c"; import "@a/b/d"; import "@a/b";')).toEqual([
      '@a/b',
    ]);
  });

  it('excludes bare builtins and hash subpath imports', () => {
    expect(
      findExternalImports(
        'import "fs"; import "path"; import "fs/promises"; import "#common"; import "zod";',
      ),
    ).toEqual(['zod']);
  });
});

describe('findUnresolvedSubpathImports', () => {
  it('lists # specifiers', () => {
    expect(
      findUnresolvedSubpathImports('import { a } from "#common"; import("#jev"); import "zod";'),
    ).toEqual(['#common', '#jev']);
  });
});
