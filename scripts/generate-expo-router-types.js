const crypto = require('node:crypto');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const expoRoot = path.dirname(require.resolve('expo/package.json'));
const routerDirectory = path.join(projectRoot, 'src/app');
const typesDirectory = path.join(projectRoot, '.expo/types');
const outputFile = path.join(typesDirectory, 'router.d.ts');
// Records the inputs and output hash of the last generation that verifiably wrote the output.
const stampFile = path.join(typesDirectory, 'router.inputs.json');
const routeGenerationModule = path.join(
  expoRoot,
  'node_modules/@expo/cli/build/src/start/server/type-generation/routes.js',
);
const force = process.argv.includes('--force') || process.env.EXPO_ROUTER_TYPES_FORCE === '1';

if (!fs.existsSync(routeGenerationModule)) {
  throw new Error(`Expo typed-route generator not found at ${routeGenerationModule}`);
}

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

function listRouteInventory(directory, prefix = '') {
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const relative = `${prefix}${entry.name}`;
    if (entry.isDirectory()) files.push(...listRouteInventory(path.join(directory, entry.name), `${relative}/`));
    else files.push(relative);
  }
  return files.sort();
}

function packageVersion(from, name) {
  try {
    return JSON.parse(fs.readFileSync(createRequire(from).resolve(`${name}/package.json`), 'utf8')).version;
  } catch {
    return null;
  }
}

// Material inputs: the route file inventory (the generator derives types from route paths, so adds,
// deletes and renames change it), generator tool versions, and this script.
function computeInputs() {
  return {
    inventory: sha256(listRouteInventory(routerDirectory).join('\n')),
    script: sha256(fs.readFileSync(__filename)),
    versions: {
      expo: packageVersion(__filename, 'expo'),
      expoCli: packageVersion(routeGenerationModule, '@expo/cli'),
      expoRouter: packageVersion(__filename, 'expo-router'),
      routerServer: packageVersion(routeGenerationModule, '@expo/router-server'),
    },
  };
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function isFresh(inputs) {
  if (force || !fs.existsSync(outputFile)) return false;
  const stamp = readJson(stampFile);
  return (
    stamp !== null &&
    JSON.stringify(stamp.inputs) === JSON.stringify(inputs) &&
    stamp.output === sha256(fs.readFileSync(outputFile))
  );
}

// Expo's generator debounces its write by about a second and logs (rather than throws) errors, so
// wait until the output is actually rewritten before trusting the run.
async function waitForWrite(startedAt) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (fs.existsSync(outputFile) && fs.statSync(outputFile).mtimeMs >= startedAt) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return false;
}

async function main() {
  const inputs = computeInputs();
  if (isFresh(inputs)) {
    console.log('Expo Router types are up to date; skipping generation (use --force to regenerate).');
    return;
  }

  fs.mkdirSync(typesDirectory, { recursive: true });
  fs.rmSync(stampFile, { force: true }); // never leave a stamp that vouches for a run that may fail
  const startedAt = Date.now();
  const { setupTypedRoutes } = require(routeGenerationModule);
  await setupTypedRoutes({ projectRoot, routerDirectory, typesDirectory });

  if (!(await waitForWrite(startedAt))) {
    throw new Error(`Expo Router types were not written to ${outputFile}`);
  }
  fs.writeFileSync(stampFile, JSON.stringify({ inputs, output: sha256(fs.readFileSync(outputFile)) }));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
