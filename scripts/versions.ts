interface VersionFiles {
  pluginJson: unknown;
  mcpJson: unknown;
  serverJson: unknown;
}

function dig(value: unknown, ...keys: (string | number)[]): unknown {
  let current = value;
  for (const key of keys) {
    if (current === null || typeof current !== 'object') {
      return undefined;
    }
    current = (current as Record<string | number, unknown>)[key];
  }
  return current;
}

export function versionMismatches(expected: string, files: VersionFiles): string[] {
  const problems: string[] = [];
  const check = (label: string, actual: unknown) => {
    if (actual !== expected) {
      problems.push(`${label} is ${String(actual)}, expected ${expected}`);
    }
  };
  check('plugin.json version', dig(files.pluginJson, 'version'));
  const args = dig(files.mcpJson, 'mcpServers', 'jevmail', 'args');
  const spec = Array.isArray(args) ? args[1] : undefined;
  check(
    '.mcp.json package spec',
    spec === undefined ? undefined : String(spec).replace(/^jevmail@/, ''),
  );
  check('server.json version', dig(files.serverJson, 'version'));
  check('server.json packages[0].version', dig(files.serverJson, 'packages', 0, 'version'));
  return problems;
}

export function releaseProblems(
  clientId: string,
  tag: string | undefined,
  version: string,
): string[] {
  const problems: string[] = [];
  if (clientId === '') {
    problems.push('JEVMAIL_PUBLIC_CLIENT_ID is empty');
  }
  if (tag !== undefined && tag !== '' && tag !== `mcp-v${version}`) {
    problems.push(`tag ${tag} does not match mcp-v${version}`);
  }
  return problems;
}
