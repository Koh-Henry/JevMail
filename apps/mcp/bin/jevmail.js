#!/usr/bin/env node
// Checks the Node version before loading the bundle, which needs Node 22 or later.
const major = Number(process.versions.node.split('.')[0]);
if (major < 22) {
  console.error(
    `JevMail needs Node.js 22 or later (found ${process.versions.node}). Install the current LTS from https://nodejs.org, then restart your AI app.`,
  );
  process.exit(1);
}
import('../server.js');
