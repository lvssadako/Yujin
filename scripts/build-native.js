#!/usr/bin/env node
// Compila y prueba los módulos nativos del bot (Rust y Go). Resultado en native/dist/.
//
// Uso:
//   pnpm native:build                    # compila lo que las herramientas instaladas permitan
//   pnpm native:test                     # vectores + cargo test + go test + pruebas de contrato en Node
//   node scripts/build-native.js build --only=rust|go
//   node scripts/build-native.js build --strict    # un compilador ausente es un error (para CI)
//
// Sin --strict, si falta cargo, go o el compilador de C que necesita cgo, el script lo explica y
// omite esa parte con código de salida 0: el bot sigue funcionando con las implementaciones JS.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { goFileName, rustFileName } = require('../src/native');

const ROOT = path.resolve(__dirname, '..');
const NATIVE = path.join(ROOT, 'native');
const DIST = path.join(NATIVE, 'dist');

function run(command, args, options = {}) {
  console.log(`$ ${[command, ...args].join(' ')}${options.cwd ? `   (en ${path.relative(ROOT, options.cwd)})` : ''}`);
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.error) {
    console.error(`No se pudo ejecutar ${command}: ${result.error.message}`);
    return false;
  }
  return result.status === 0;
}

function available(command, args) {
  const result = spawnSync(command, args, { stdio: 'ignore' });
  return !result.error && result.status === 0;
}

const hasCargo = () => available('cargo', ['--version']);
const hasGo = () => available('go', ['version']);
// cgo necesita un compilador de C (gcc/clang; en Windows, MinGW). Respeta la variable CC.
function hasCCompiler() {
  const cc = process.env.CC || (process.platform === 'darwin' ? 'clang' : 'gcc');
  return available(cc, ['--version']);
}

function rustArtifact() {
  const name = process.platform === 'win32' ? 'yujin_node.dll' : process.platform === 'darwin' ? 'libyujin_node.dylib' : 'libyujin_node.so';
  return path.join(NATIVE, 'rust', 'target', 'release', name);
}

function buildRust() {
  const cwd = path.join(NATIVE, 'rust');
  if (!run('cargo', ['build', '--release', '--locked', '-p', 'yujin-node'], { cwd })) return false;
  const artifact = rustArtifact();
  if (!fs.existsSync(artifact)) {
    console.error(`cargo terminó sin error pero falta ${path.relative(ROOT, artifact)}.`);
    return false;
  }
  fs.mkdirSync(DIST, { recursive: true });
  // Un cdylib de napi-rs es una biblioteca dinámica normal; Node la carga si se llama .node.
  fs.copyFileSync(artifact, path.join(DIST, rustFileName()));
  console.log(`→ ${path.relative(ROOT, path.join(DIST, rustFileName()))}`);
  return true;
}

function buildGo() {
  const cwd = path.join(NATIVE, 'go');
  fs.mkdirSync(DIST, { recursive: true });
  const out = path.join(DIST, goFileName());
  const env = { ...process.env, CGO_ENABLED: '1' };
  if (!run('go', ['build', '-buildmode=c-shared', '-trimpath', '-ldflags=-s -w', '-o', out, '.'], { cwd, env })) return false;
  console.log(`→ ${path.relative(ROOT, out)}`);
  return true;
}

function plan(only, strict) {
  const parts = [];
  const missing = [];
  if (!only || only === 'rust') {
    if (hasCargo()) parts.push('rust');
    else missing.push('Rust: instala la cadena de herramientas con rustup (https://rustup.rs) y vuelve a ejecutar.');
  }
  if (!only || only === 'go') {
    if (!hasGo()) missing.push('Go: instala Go 1.21 o superior (https://go.dev/dl) y vuelve a ejecutar.');
    else if (!hasCCompiler()) missing.push('Go necesita un compilador de C para cgo (gcc o clang; en Windows, MinGW-w64 en el PATH, o la variable CC).');
    else parts.push('go');
  }
  for (const message of missing) console.warn(`${strict ? 'ERROR' : 'Aviso'}: falta ${message}`);
  return { parts, missing };
}

function build({ only, strict }) {
  const { parts, missing } = plan(only, strict);
  let ok = true;
  if (parts.includes('rust')) ok = buildRust() && ok;
  if (parts.includes('go')) ok = buildGo() && ok;
  if (!ok) return 1;
  if (missing.length) {
    console.warn(strict ? 'Compilación incompleta (modo estricto).' : 'Compilación parcial: lo omitido seguirá usando la implementación JS.');
    return strict ? 1 : 0;
  }
  console.log('Módulos nativos compilados en native/dist/.');
  return 0;
}

function test({ only, strict }) {
  const { parts, missing } = plan(only, strict);
  if (strict && missing.length) return 1;
  let ok = run(process.execPath, [path.join(__dirname, 'generateContractVectors.js'), '--check']);
  if (parts.includes('rust')) ok = run('cargo', ['test', '--locked', '--workspace'], { cwd: path.join(NATIVE, 'rust') }) && ok;
  if (parts.includes('go')) {
    const cwd = path.join(NATIVE, 'go');
    // -count=1: la caché de Go no detecta cambios en los vectores, que viven fuera del módulo.
    ok = run('go', ['vet', './...'], { cwd }) && ok;
    ok = run('go', ['test', '-count=1', './...'], { cwd }) && ok;
  }
  const env = { ...process.env, ...(strict ? { YUJIN_NATIVE_TESTS: 'required' } : {}) };
  ok = run(process.execPath, ['--test', path.join(ROOT, 'src', 'native', '__tests__', 'contract.test.js')], { env }) && ok;
  return ok ? 0 : 1;
}

function main(argv) {
  const command = argv.find(arg => !arg.startsWith('--')) || 'build';
  const strict = argv.includes('--strict');
  const onlyArg = argv.find(arg => arg.startsWith('--only='));
  const only = onlyArg ? onlyArg.slice('--only='.length) : null;
  if (only && !['rust', 'go'].includes(only)) {
    console.error('--only debe ser rust o go.');
    return 2;
  }
  if (command === 'build') return build({ only, strict });
  if (command === 'test') return test({ only, strict });
  console.error(`Comando desconocido "${command}". Usa build o test.`);
  return 2;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { main, plan };
