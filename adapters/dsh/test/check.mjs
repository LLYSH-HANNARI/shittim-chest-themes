#!/usr/bin/env node
/**
 * Static validation for the DSH adaptation. Run from anywhere:
 *
 *   node adapters/dsh/test/check.mjs
 *
 * It validates the package manifest, bundle patch, display metadata, icon,
 * asset allowlist, client bundle shape, and the CSS scoping/token rules that
 * keep the skin from leaking into host components.
 */
import { readFileSync, existsSync, statSync } from 'node:fs'
import vm from 'node:vm'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '..', '..')
const PACKAGE_NAME = 'dsh-skin-shittim-chest'
const ROW_ID = 'ui-skin-shittim-chest'
const MAX_ICON_BYTES = 256 * 1024

/** Alias/specific/menu tokens declared by DSH 0.2.2-rc.5 theme sheets (design-platform.css plus --dsw-menu-backdrop-filter from gradient-shadow-text.css). */
const DSH_TOKENS = new Set(`--dsw-alias-bg-base --dsw-alias-bg-document-preview --dsw-alias-bg-document-selection --dsw-alias-bg-layer-1 --dsw-alias-bg-layer-2 --dsw-alias-bg-layer-3 --dsw-alias-bg-mask-1 --dsw-alias-bg-mask-2 --dsw-alias-bg-mask-3 --dsw-alias-bg-mask-drop --dsw-alias-bg-mask-photo --dsw-alias-bg-module-platform --dsw-alias-bg-multi-select --dsw-alias-bg-overlay --dsw-alias-bg-skeleton --dsw-alias-border-inverted --dsw-alias-border-inverted2 --dsw-alias-border-l1 --dsw-alias-border-l2 --dsw-alias-border-l2-darkmode-thin --dsw-alias-border-l3 --dsw-alias-border-l4 --dsw-alias-border-selected --dsw-alias-brand-primary --dsw-alias-brand-primary-invert --dsw-alias-brand-primary-new-colorprimary-new-color --dsw-alias-brand-text --dsw-alias-button-contrast-fill --dsw-alias-button-elevated-fill --dsw-alias-button-floating-fill --dsw-alias-button-floating-hover --dsw-alias-button-ghost-active-border --dsw-alias-button-ghost-active-fill --dsw-alias-button-ghost-active-hover --dsw-alias-button-info-fill --dsw-alias-button-info-hover --dsw-alias-button-primary-dimmed --dsw-alias-button-primary-fill --dsw-alias-button-primary-hover --dsw-alias-button-tool-bar-fill --dsw-alias-button-tool-bar-fill-invisible --dsw-alias-button-tool-bar-hover --dsw-alias-card-fill --dsw-alias-card-fill-hover --dsw-alias-card-tile-fill --dsw-alias-chart-messages --dsw-alias-chart-system --dsw-alias-chart-tools --dsw-alias-code-diff-added --dsw-alias-code-diff-deleted --dsw-alias-file-diff-added-bg --dsw-alias-file-diff-added-gutter --dsw-alias-file-diff-added-marker --dsw-alias-file-diff-deleted-bg --dsw-alias-file-diff-deleted-gutter --dsw-alias-file-diff-deleted-marker --dsw-alias-hovercard-bg --dsw-alias-hovercard-label-primary --dsw-alias-hovercard-label-secondary --dsw-alias-hovercard-label-tertiary --dsw-alias-hovercard-state-done --dsw-alias-hovercard-state-error --dsw-alias-illustration-background --dsw-alias-illustration-backing --dsw-alias-illustration-detail --dsw-alias-illustration-inset --dsw-alias-illustration-shadow --dsw-alias-illustration-surface --dsw-alias-interactive-bg-active --dsw-alias-interactive-bg-hover --dsw-alias-interactive-bg-hover-accent --dsw-alias-interactive-bg-hover-danger --dsw-alias-interactive-bg-hover-solid --dsw-alias-json-tree-hover --dsw-alias-json-tree-icon --dsw-alias-json-tree-keyword --dsw-alias-json-tree-number --dsw-alias-json-tree-property --dsw-alias-json-tree-punctuation --dsw-alias-json-tree-string --dsw-alias-label-caption --dsw-alias-label-deep-diving --dsw-alias-label-deep-diving-shimmer --dsw-alias-label-dimmed --dsw-alias-label-document-preview --dsw-alias-label-on-color --dsw-alias-label-primary --dsw-alias-label-primary-bluish --dsw-alias-label-primary-dimmed --dsw-alias-label-primary-foreground --dsw-alias-label-primary-inverted --dsw-alias-label-secondary --dsw-alias-label-shimmer --dsw-alias-label-tertiary --dsw-alias-link --dsw-alias-markdown-citation --dsw-alias-markdown-code-block --dsw-alias-markdown-code-block-banner --dsw-alias-markdown-code-segment-selected --dsw-alias-markdown-code-segment-unselected --dsw-alias-markdown-inline-code --dsw-alias-markdown-placeholder --dsw-alias-markdown-tag --dsw-alias-menu-group-header-fill --dsw-alias-menu-icon --dsw-alias-scrollbar-bg-l1 --dsw-alias-scrollbar-bg-l2 --dsw-alias-scrollbar-hover-l1 --dsw-alias-scrollbar-hover-l2 --dsw-alias-state-business-primary --dsw-alias-state-business-tertiary --dsw-alias-state-done-primary --dsw-alias-state-error-primary --dsw-alias-state-error-secondary --dsw-alias-state-idle-primary --dsw-alias-state-success-primary --dsw-alias-state-success-secondary --dsw-alias-state-success-tertiary --dsw-alias-state-warn-label --dsw-alias-state-warn-primary --dsw-alias-state-warn-secondary --dsw-alias-state-warn-tertiary --dsw-alias-switch-thumb --dsw-alias-toast-action --dsw-alias-toast-bg --dsw-alias-toast-label --dsw-alias-tooltip-bg --dsw-alias-tooltip-key-bg --dsw-alias-tooltip-label --dsw-alias-trajectory-accent --dsw-alias-turn-trigger-bg --dsw-alias-turn-trigger-bg-hover --dsw-menu-backdrop-filter --dsw-menu-surface-fill --dsw-radius-sm --dsw-radius-md --dsw-specific-bubble --dsw-specific-bubble-highlight --dsw-specific-file-upload-track --dsw-specific-guide-hero --dsw-specific-input-major --dsw-specific-login-input --dsw-specific-menu --dsw-specific-selector --dsw-specific-sidebar-fill --dsw-specific-sidebar-glass-collapsed-fill --dsw-specific-sidebar-glass-collapsed-hover --dsw-specific-sidebar-glass-fill --dsw-specific-sidebar-glass-hover --dsw-specific-sidebar-nav-item-active --dsw-specific-sidebar-nav-item-active-accent --dsw-specific-sidebar-right-flash --dsw-specific-sidebar-tint --dsw-specific-sidebar-wash-bottom --dsw-specific-sidebar-wash-bottom-clear --dsw-specific-sidebar-wash-top --dsw-specific-sidebar-wash-top-clear --dsw-specific-tip`.split(/\s+/))

const failures = []
const passes = []

function check(condition, message) {
  if (condition) passes.push(message)
  else failures.push(message)
}

function read(relativePath) {
  return readFileSync(path.join(PACKAGE_ROOT, relativePath), 'utf8')
}

function readJson(relativePath) {
  return JSON.parse(read(relativePath))
}

function exists(relativePath) {
  return existsSync(path.join(PACKAGE_ROOT, relativePath))
}

/* -------------------------------------------------------------------------- */
/* Manifest                                                                   */
/* -------------------------------------------------------------------------- */

const pkg = readJson('package.json')
check(pkg.name === PACKAGE_NAME, `package name is ${PACKAGE_NAME}`)
check(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(pkg.version), 'package version is semver')
check(pkg.type === 'module', 'package type is module')
check(pkg.private !== true, 'package is publishable')
check(pkg.publishConfig?.access === 'public', 'npm publish access is public')
check(pkg.publishConfig?.registry === 'https://registry.npmjs.org/', 'npm registry is public')
check(typeof pkg.repository?.url === 'string' && pkg.repository.url.includes('github.com'), 'repository metadata is declared')
check(pkg.repository?.directory === 'adapters/dsh', 'repository directory is adapters/dsh')
check(Array.isArray(pkg.files) && pkg.files.includes('core'), 'files includes the bundled core directory')
check(typeof pkg.scripts?.prepublishOnly === 'string', 'publish guard requires a staged core directory')
check(pkg.exports?.['.'] === './index.js', 'exports "." points to index.js')
check(pkg.exports?.['./client'] === './client.js', 'exports "./client" points to client.js')
check(typeof pkg.exports?.['./locale/*.json'] === 'string', 'locale JSON is exported')
check(typeof pkg.exports?.['./icon'] === 'string', 'icon is exported')
check(Array.isArray(pkg.files) && pkg.files.includes('client.js'), 'files includes client.js')
check(Array.isArray(pkg.files) && pkg.files.includes('styles'), 'files includes styles')
check(pkg.dsh?.bundle?.patch === './cordis.patch.yml', 'bundle patch is declared')
check(typeof pkg.engines?.dsh === 'string' && pkg.engines.dsh.includes('<0.5.0-0'), 'engines.dsh supports DSH 0.4.x')
check(typeof pkg.peerDependencies?.['@deepseek-ai/dsh'] === 'string' && pkg.peerDependencies['@deepseek-ai/dsh'].includes('<0.5.0-0'), 'peerDependencies supports DSH 0.4.x')
check(pkg.dsh?.client?.platform === 'web', 'client platform is web')
check(pkg.dsh?.client?.immediately === true, 'client loads immediately')
check(Array.isArray(pkg.dsh?.client?.inject), 'client inject list is an array')
check(!pkg.dependencies || Object.keys(pkg.dependencies).length === 0, 'no runtime dependencies')
for (const required of ['index.js', 'client.js', 'cordis.patch.yml', 'assets.json', 'config.defaults.json', 'README.md', 'icon.svg', 'styles/shittim-chest.css']) {
  check(exists(required), `required file exists: ${required}`)
}
check(exists('test/check.mjs'), 'check script exists')

/* -------------------------------------------------------------------------- */
/* Bundle patch                                                               */
/* -------------------------------------------------------------------------- */

const patch = read('cordis.patch.yml')
check(patch.includes(`id: ${ROW_ID}`), `patch inserts row ${ROW_ID}`)
check(patch.includes(`name: '${PACKAGE_NAME}'`) || patch.includes(`name: "${PACKAGE_NAME}"`), 'patch names the package')
check(!patch.includes('\t'), 'patch has no tab characters')
check((patch.match(/^\s*- insert:/gm) ?? []).length === 1, 'patch has one insert section')
check(!/app\.asar|loadingOverlay|loader-shim|sidecar/i.test(patch), 'patch mentions no Antigravity injection machinery')

/* -------------------------------------------------------------------------- */
/* Defaults                                                                   */
/* -------------------------------------------------------------------------- */

const EXPECTED_KEYS = [
  'bootEnabled',
  'backgroundMode', 'backgroundOpacity', 'uiPanelOpacity', 'glassLevel',
  'showThemeDecorations', 'showComposerDoodles', 'showMessageAvatars', 'showMenuDecorations',
  'sidebarAnimation',
  'cursorFxEnabled', 'cursorFxClickEnabled', 'cursorFxTrailEnabled', 'cursorFxTrailAlways',
  'cursorFxColorMode', 'cursorFxCustomColor', 'cursorFxScale', 'cursorFxOpacity',
]
const defaults = readJson('config.defaults.json')
check(JSON.stringify(Object.keys(defaults).sort()) === JSON.stringify([...EXPECTED_KEYS].sort()), 'config defaults expose the closed key set')
check(['auto', 'day', 'night', 'off'].includes(defaults.backgroundMode), 'default background mode is valid')
check(defaults.backgroundOpacity >= 0.05 && defaults.backgroundOpacity <= 1, 'default background opacity is in range')
check(['standard', 'lite'].includes(defaults.glassLevel), 'default glass level is valid')
check(['off', 'lite', 'smart', 'full', 'unleashed'].includes(defaults.sidebarAnimation), 'default sidebar animation is valid')

/* -------------------------------------------------------------------------- */
/* Locale                                                                     */
/* -------------------------------------------------------------------------- */

for (const locale of ['en', 'zh']) {
  const dictionary = readJson(`locale/${locale}.json`)
  check(typeof dictionary.meta?.title === 'string' && dictionary.meta.title.length > 0, `${locale}: meta.title exists`)
  check(typeof dictionary.meta?.description === 'string' && dictionary.meta.description.length > 0, `${locale}: meta.description exists`)
  check(!('detail' in (dictionary.meta ?? {})), `${locale}: no detail document declared`)
  check(!/template|lorem ipsum/i.test(`${dictionary.meta.title} ${dictionary.meta.description}`), `${locale}: no template copy`)
}

/* -------------------------------------------------------------------------- */
/* Icon                                                                       */
/* -------------------------------------------------------------------------- */

const iconPath = path.join(PACKAGE_ROOT, 'icon.svg')
const icon = readFileSync(iconPath, 'utf8')
const iconSize = statSync(iconPath).size
check(icon.trimStart().startsWith('<svg'), 'icon is an SVG document')
check(icon.includes('viewBox="0 0 36 36"'), 'icon uses a 36x36 viewBox')
check(iconSize <= MAX_ICON_BYTES, 'icon is under 256 KiB')
check(!/<script|<style|<image|<foreignObject|<text/is.test(icon), 'icon has no script/style/image/text')
check(!/\son[a-z]+\s*=/i.test(icon), 'icon has no event handlers')
check(icon.includes('xmlns="http://www.w3.org/2000/svg"'), 'icon declares the SVG namespace')

/* -------------------------------------------------------------------------- */
/* Asset allowlist                                                            */
/* -------------------------------------------------------------------------- */

const assets = readJson('assets.json')
const assetRoots = { core: path.join(REPO_ROOT, 'core'), dsh: PACKAGE_ROOT }
for (const [key, entry] of Object.entries(assets)) {
  check(/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(key), `asset key is safe: ${key}`)
  check(entry.source === 'core' || entry.source === 'dsh', `asset ${key} has a known source`)
  check(typeof entry.path === 'string' && !entry.path.includes('..') && !path.isAbsolute(entry.path), `asset ${key} path is relative and contained`)
  check(typeof entry.type === 'string' && /^(image\/(png|jpeg|webp|svg\+xml)|text\/(css|javascript));?/.test(entry.type), `asset ${key} has an allowed media type`)
  check(entry.cache === 'immutable' || entry.cache === 'revalidate', `asset ${key} has a bounded cache mode`)
  const root = assetRoots[entry.source]
  const resolved = path.resolve(root, entry.path)
  check(resolved.startsWith(root + path.sep) && existsSync(resolved), `asset ${key} exists inside its root`)
}
check(Object.hasOwn(assets, 'sheet.css'), 'stylesheet is served through the allowlist')
check(Object.hasOwn(assets, 'cursor-fx.js'), 'cursor runtime is served through the allowlist')

/* -------------------------------------------------------------------------- */
/* JavaScript syntax and shape                                                */
/* -------------------------------------------------------------------------- */

for (const file of ['client.js']) {
  try {
    new vm.Script(read(file), { filename: file })
    check(true, `${file} parses`)
  } catch (error) {
    check(false, `${file} parses (${error.message})`)
  }
}
try {
  await import(new URL('../index.js', import.meta.url).href)
  check(true, 'index.js loads as an ES module')
} catch (error) {
  check(false, `index.js loads as an ES module (${error.message})`)
}

const client = read('client.js')
check(client.includes(`id: '${PACKAGE_NAME}'`), 'client module id matches the package name')
check(client.includes(`const VERSION = '${pkg.version}'`), 'client asset version matches the package version')
check(client.includes('window.__ModuleLoader__.load({'), 'client registers through the module loader')
check(client.includes('inject: [\'slots\']'), 'client injects the slots service')
for (const key of EXPECTED_KEYS) {
  check(client.includes(`${key}:`), `client declares default ${key}`)
}
for (const banned of [
  'app.asar', 'loader-shim', 'loadingOverlay', 'sidecar', 'electron',
  'document.write', 'eval(', 'new Function(',
  `require('@deepseek-ai/`, `require("@deepseek-ai/`,
  'conversation.chat.node', 'tool.call.toolview', 'shell.overlay',
]) {
  check(!client.includes(banned), `client avoids ${banned}`)
}

const host = read('index.js')
for (const banned of ['app.asar', 'loader-shim', 'loadingOverlay', 'sidecar', 'electron', 'child_process']) {
  check(!host.includes(banned), `host avoids ${banned}`)
}
check(host.includes('createAssetHandler'), 'host exposes an asset handler for tests')
check(host.includes('webserver/index-inject'), 'host publishes defaults through the index injection')
check(host.includes("kind: 'prefix'"), 'host registers a prefix route')

/* -------------------------------------------------------------------------- */
/* CSS scope and tokens                                                       */
/* -------------------------------------------------------------------------- */

const css = read('styles/shittim-chest.css').replace(/\/\*[\s\S]*?\*\//g, '')
const scopedSelector = /^(?:html\[[^\]]+\]\s+)?body\[data-dsh-shittim-chest\]/

function splitSelectors(header) {
  const parts = []
  let depth = 0
  let start = 0
  for (let index = 0; index < header.length; index += 1) {
    const character = header[index]
    if (character === '(') depth += 1
    else if (character === ')') depth = Math.max(0, depth - 1)
    else if (character === ',' && depth === 0) {
      parts.push(header.slice(start, index).trim())
      start = index + 1
    }
  }
  parts.push(header.slice(start).trim())
  return parts.filter(Boolean)
}

function* styleRules(source) {
  let index = 0
  while (index < source.length) {
    const open = source.indexOf('{', index)
    if (open < 0) break
    const header = source.slice(index, open).trim()
    let depth = 1
    let cursor = open + 1
    while (cursor < source.length && depth > 0) {
      const character = source[cursor]
      if (character === '{') depth += 1
      else if (character === '}') depth -= 1
      cursor += 1
    }
    const body = source.slice(open + 1, cursor - 1)
    if (header.startsWith('@')) {
      if (/^@(media|supports|layer)\b/.test(header)) yield* styleRules(body)
    } else if (header.length > 0) {
      yield { header, body }
    }
    index = cursor
  }
}

let ruleCount = 0
for (const rule of styleRules(css)) {
  ruleCount += 1
  for (const selector of splitSelectors(rule.header)) {
    check(scopedSelector.test(selector), `CSS selector is scoped: ${selector.slice(0, 80)}`)
  }
  check(!rule.body.includes('!important'), `CSS rule avoids !important: ${rule.header.slice(0, 60)}`)
  for (const match of rule.body.matchAll(/z-index\s*:\s*(-?\d+)/g)) {
    check(Number(match[1]) <= 999, `CSS z-index stays bounded: ${rule.header.slice(0, 60)}`)
  }
}
check(ruleCount > 0, 'CSS contains scoped rules')

const usedTokens = new Set([...css.matchAll(/--dsw-[a-z0-9-]+/g)].map((match) => match[0]))
for (const token of usedTokens) {
  check(DSH_TOKENS.has(token), `CSS token exists in DSH 0.2.2-rc.5: ${token}`)
}

/* The host writes its palette on body (dark: body[data-ds-dark-theme]); both
 * selectors tie the plain skin scope. The extra data attribute keeps the skin's
 * aliases ahead of the host sheet regardless of injection order. */
check(
  /body\[data-dsh-shittim-chest\]\[data-shittim-bg\]\s*\{/.test(css),
  'alias token mapping outranks the host body palette',
)

/* DSH renders several unrelated `*frame*` classes (chat view, turn rail,
 * preview, dialogs). The caption belongs to the shell frame alone, which is the
 * one that wraps the sidebar column. */
const captionHeaders = [...css.matchAll(/html\[data-windows-titlebar\][^{]*::after\s*\{/g)].map((match) => match[0])
check(captionHeaders.length > 0, 'caption pseudo rule exists')
for (const header of captionHeaders) {
  check(
    header.includes(':has(> [class*="sidebarCol"])'),
    `caption pseudo is scoped to the shell frame: ${header.slice(0, 80)}`,
  )
}

/* -------------------------------------------------------------------------- */
/* Result                                                                     */
/* -------------------------------------------------------------------------- */

for (const message of passes) console.log(`  ok   ${message}`)
for (const message of failures) console.log(`  FAIL ${message}`)
console.log(`\n[check-dsh-adapter] ${failures.length === 0 ? 'PASS' : 'FAIL'}: ${passes.length} checks passed, ${failures.length} failed`)
if (failures.length > 0) process.exitCode = 1
