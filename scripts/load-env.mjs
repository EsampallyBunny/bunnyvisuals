// Reads .env for local use. On Netlify the variables come from the dashboard.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

export function loadEnv(root) {
  const file = join(root, '.env');
  if (!existsSync(file)) return;
  // Variables already set in the terminal win over the file.
  for (const [key, value] of Object.entries(parseEnv(readFileSync(file, 'utf8')))) {
    process.env[key] ??= value;
  }
}
