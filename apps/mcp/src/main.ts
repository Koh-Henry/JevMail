import readline from 'node:readline';
import { type CliIo, runCli } from './cli.ts';

function readLine(prompt: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  return new Promise((resolve) => {
    rl.question(prompt, (answer) => {
      rl.close();
      resolve(answer);
    });
    rl.once('close', () => resolve(''));
  });
}

const nodeIo: CliIo = {
  stdout: (text) => void process.stdout.write(text),
  stderr: (text) => void process.stderr.write(text),
  readLine,
  env: process.env,
};

function drain(stream: NodeJS.WriteStream): Promise<void> {
  return new Promise((resolve) => stream.write('', () => resolve()));
}

const code = await runCli(process.argv.slice(2), nodeIo);
process.exitCode = code;
// MSAL's loopback listener can keep the process alive after a failed sign-in, so end it here.
await Promise.all([drain(process.stdout), drain(process.stderr)]);
process.exit(code);
