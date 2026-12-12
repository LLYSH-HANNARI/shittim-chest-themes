#!/usr/bin/env node
/**
 * Stage a self-contained npm release for the DSH Shittim Chest skin.
 *
 * The development checkout reads artwork and the Cursor FX runtime from the
 * repository's top-level `core/` directory. An npm package has no repository
 * sibling, so this script copies the exact allowlisted core files into the
 * package's own `core/` directory before `npm pack` / `npm publish`.
 *
 * Usage:
 *   node scripts/package-dsh-plugin.mjs
 *   node scripts/package-dsh-plugin.mjs --out dist-release/dsh-package
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PROJECT_ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const PLUGIN_DIR = path.join(PROJECT_ROOT, 'adapters', 'dsh')
const CORE_DIR = path.join(PROJECT_ROOT, 'core')

const args = process.argv.slice(2)
const outIndex = args.indexOf('--out')
const OUTPUT_DIR = path.resolve(
  PROJECT_ROOT,
  outIndex === -1 ? path.join('dist-release', 'dsh-package') : args[outIndex + 1] ?? '',
)
if (outIndex !== -1 && (args[outIndex + 1] === undefined || args[outIndex + 1].startsWith('--'))) {
  console.error('[package-dsh-plugin] --out requires a path')
  process.exit(1)
}

const PACKAGE_FILES = [
  'package.json',
  'index.js',
  'client.js',
  'cordis.patch.yml',
  'assets.json',
  'config.defaults.json',
  'styles',
  'locale',
  'icon.svg',
  'README.md',
]

function copyPackageFile(relative) {
  const source = path.join(PLUGIN_DIR, relative)
  const dest = path.join(OUTPUT_DIR, relative)
  if (!existsSync(source)) throw new Error(`missing package file: ${relative}`)
  mkdirSync(path.dirname(dest), { recursive: true })
  cpSync(source, dest, { recursive: true })
}

function main() {
  const manifest = JSON.parse(readFileSync(path.join(PLUGIN_DIR, 'package.json'), 'utf8'))
  const assets = JSON.parse(readFileSync(path.join(PLUGIN_DIR, 'assets.json'), 'utf8'))

  rmSync(OUTPUT_DIR, { recursive: true, force: true })
  mkdirSync(OUTPUT_DIR, { recursive: true })

  for (const relative of PACKAGE_FILES) copyPackageFile(relative)

  let copied = 0
  for (const [key, entry] of Object.entries(assets)) {
    if (entry.source !== 'core') continue
    const source = path.resolve(CORE_DIR, entry.path)
    const dest = path.join(OUTPUT_DIR, 'core', entry.path)
    if (!source.startsWith(CORE_DIR + path.sep) || !existsSync(source)) {
      throw new Error(`missing core asset for ${key}: ${entry.path}`)
    }
    mkdirSync(path.dirname(dest), { recursive: true })
    cpSync(source, dest)
    copied += 1
  }

  const required = ['core', 'index.js', 'client.js', 'styles', 'locale', 'assets.json']
  for (const relative of required) {
    if (!existsSync(path.join(OUTPUT_DIR, relative))) {
      throw new Error(`staged package is missing ${relative}`)
    }
  }

  console.log(`[package-dsh-plugin] staged ${manifest.name}@${manifest.version}`)
  console.log(`[package-dsh-plugin] output: ${OUTPUT_DIR}`)
  console.log(`[package-dsh-plugin] core files: ${copied}`)
}

try {
  main()
} catch (error) {
  console.error(`[package-dsh-plugin] ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}
