import { builtinModules } from 'node:module';

export const MCP_PACKAGE_NAME = 'jevmail';
export const MCP_REGISTRY_NAME = 'io.github.Koh-Henry/jevmail';
export const MCP_RUNTIME_DEPENDENCIES = [
  '@modelcontextprotocol/sdk',
  '@azure/msal-node',
  '@typesafe-ai/sdk',
  'zod',
] as const;
export const MCP_OPTIONAL_DEPENDENCIES = ['@azure/msal-node-extensions'] as const;

interface RootPackage {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

function pickVersions(root: RootPackage, names: readonly string[]): Record<string, string> {
  const picked: Record<string, string> = {};
  for (const name of names) {
    const range = root.dependencies?.[name] ?? root.devDependencies?.[name];
    if (range === undefined) {
      throw new Error(`Missing dependency: ${name}`);
    }
    picked[name] = range;
  }
  return picked;
}

export function buildMcpPackageJson(root: RootPackage, version: string): Record<string, unknown> {
  return {
    name: MCP_PACKAGE_NAME,
    version,
    description:
      'Triage your Outlook inbox from Claude and other AI assistants, with Jev from TypeSafe AI or built-in rules.',
    type: 'module',
    license: 'Apache-2.0',
    engines: { node: '>=22' },
    mcpName: MCP_REGISTRY_NAME,
    repository: { type: 'git', url: 'git+https://github.com/Koh-Henry/JevMail.git' },
    homepage: 'https://github.com/Koh-Henry/JevMail#readme',
    bin: { jevmail: 'bin/jevmail.js' },
    files: ['bin', 'server.js', 'README.md', 'LICENSE'],
    dependencies: pickVersions(root, MCP_RUNTIME_DEPENDENCIES),
    optionalDependencies: pickVersions(root, MCP_OPTIONAL_DEPENDENCIES),
  };
}

const IMPORT_SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*|\brequire\s*\(\s*)(["'])([^"'\n]+)\1/g;

const BUILTINS = new Set(builtinModules);

function specifiers(code: string): string[] {
  return [...code.matchAll(IMPORT_SPECIFIER)].map((match) => match[2] ?? '').filter(Boolean);
}

function isBuiltin(specifier: string): boolean {
  return (
    specifier.startsWith('node:') ||
    BUILTINS.has(specifier) ||
    BUILTINS.has(specifier.split('/')[0] ?? '')
  );
}

/** Package names of bare imports in bundled code (`from "x"`, `import("x")`), excluding Node builtins, relative paths and #subpath imports; "@scope/pkg/sub" becomes "@scope/pkg". */
export function findExternalImports(code: string): string[] {
  const found = new Set<string>();
  for (const specifier of specifiers(code)) {
    if (specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('#')) {
      continue;
    }
    if (isBuiltin(specifier)) continue;
    const parts = specifier.split('/');
    found.add(specifier.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? specifier));
  }
  return [...found];
}

/** Subpath imports (`#x`) left in bundled code; the bundle should have inlined them all. */
export function findUnresolvedSubpathImports(code: string): string[] {
  return [...new Set(specifiers(code).filter((specifier) => specifier.startsWith('#')))];
}
