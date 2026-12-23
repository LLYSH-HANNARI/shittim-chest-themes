/**
 * Shittim Chest skin — Host half.
 *
 * Serves the skin's public artwork and the shared Cursor FX runtime from an
 * explicit allowlist, and publishes the plugin's normalized defaults to the
 * browser through the Web index injection table. It never writes profile
 * files, never touches the client application archive, and never serves a
 * path outside the two allowlisted roots.
 */
import { existsSync, readFileSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** Route prefix shared with `client.js`. */
export const ASSET_PREFIX = '/shittim-chest/assets'
/** Global name the browser half reads; absent means "use built-in defaults". */
export const HOST_GLOBAL = '__SHITTIM_CHEST_HOST__'
const GLOBAL_VERSION = 1
const MAX_KEY_LENGTH = 128
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const RESERVED_DEVICE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i
const CACHE_MODES = new Set(['immutable', 'revalidate'])
const LOCAL_CORE_ROOT = new URL('./core/', import.meta.url)
const REPO_CORE_ROOT = new URL('../../core/', import.meta.url)
const CORE_ROOT = existsSync(fileURLToPath(LOCAL_CORE_ROOT)) ? LOCAL_CORE_ROOT : REPO_CORE_ROOT
const SOURCE_ROOTS = {
  core: CORE_ROOT,
  dsh: new URL('./', import.meta.url),
}

/** The artwork allowlist. Keys are logical request names; paths are relative. */
export const ASSETS = buildAssets(
  JSON.parse(readFileSync(new URL('./assets.json', import.meta.url), 'utf8')),
)

/** Validated defaults used when the Loader row carries no config. */
const DEFAULTS = JSON.parse(readFileSync(new URL('./config.defaults.json', import.meta.url), 'utf8'))

const BOOLEAN_KEYS = [
  'bootEnabled',
  'showThemeDecorations',
  'showComposerDoodles',
  'showMessageAvatars',
  'showMenuDecorations',
  'cursorFxEnabled',
  'cursorFxClickEnabled',
  'cursorFxTrailEnabled',
  'cursorFxTrailAlways',
]
const BACKGROUND_MODES = new Set(['auto', 'day', 'night', 'off'])
const GLASS_LEVELS = new Set(['standard', 'lite'])
const SIDEBAR_ANIMATIONS = new Set(['off', 'lite', 'smart', 'full', 'unleashed'])
const CURSOR_COLOR_MODES = new Set(['auto', 'arona', 'plana', 'custom'])

function buildAssets(manifest) {
  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new TypeError('dsh-skin-shittim-chest: assets.json must be an object')
  }
  const assets = new Map()
  for (const [key, entry] of Object.entries(manifest)) {
    if (!KEY_PATTERN.test(key) || key.length > MAX_KEY_LENGTH) {
      throw new TypeError(`dsh-skin-shittim-chest: invalid asset key ${JSON.stringify(key)}`)
    }
    if (RESERVED_DEVICE.test(key.split('.')[0])) {
      throw new TypeError(`dsh-skin-shittim-chest: reserved asset key ${JSON.stringify(key)}`)
    }
    if (entry === null || typeof entry !== 'object') {
      throw new TypeError(`dsh-skin-shittim-chest: asset ${key} must be an object`)
    }
    const { source, path: relativePath, type, cache } = entry
    if (!(source in SOURCE_ROOTS)) {
      throw new TypeError(`dsh-skin-shittim-chest: asset ${key} has unknown source ${JSON.stringify(source)}`)
    }
    if (typeof relativePath !== 'string' || relativePath.length === 0
      || relativePath.includes('..') || relativePath.includes('\\') || relativePath.includes(':')
      || path.isAbsolute(relativePath)) {
      throw new TypeError(`dsh-skin-shittim-chest: asset ${key} has an unsafe path`)
    }
    if (typeof type !== 'string' || !type) {
      throw new TypeError(`dsh-skin-shittim-chest: asset ${key} has no content type`)
    }
    if (!CACHE_MODES.has(cache)) {
      throw new TypeError(`dsh-skin-shittim-chest: asset ${key} has an unknown cache mode`)
    }
    const root = SOURCE_ROOTS[source]
    const base = path.resolve(fileURLToPath(root))
    const file = path.resolve(base, relativePath)
    if (!file.startsWith(base + path.sep)) {
      throw new TypeError(`dsh-skin-shittim-chest: asset ${key} escapes its root`)
    }
    assets.set(key, Object.freeze({ key, file, type, cache }))
  }
  return assets
}

function clampNumber(value, fallback, min, max, digits) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  const clamped = Math.min(max, Math.max(min, number))
  const factor = 10 ** digits
  return Math.round(clamped * factor) / factor
}

function readBoolean(value, fallback) {
  return typeof value === 'boolean' ? value : fallback
}

function readEnum(value, allowed, fallback) {
  return typeof value === 'string' && allowed.has(value) ? value : fallback
}

/**
 * Normalize a Loader row config into the closed shape the browser half expects.
 * Idempotent and total: any malformed field falls back to the shipped default.
 * @param {unknown} raw
 * @returns {Readonly<Record<string, unknown>>}
 */
export function normalizeConfig(raw) {
  const incoming = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const config = {
    backgroundMode: readEnum(incoming.backgroundMode, BACKGROUND_MODES, DEFAULTS.backgroundMode),
    backgroundOpacity: clampNumber(incoming.backgroundOpacity, DEFAULTS.backgroundOpacity, 0.05, 1, 2),
    uiPanelOpacity: clampNumber(incoming.uiPanelOpacity, DEFAULTS.uiPanelOpacity, 0.5, 1, 2),
    glassLevel: readEnum(incoming.glassLevel, GLASS_LEVELS, DEFAULTS.glassLevel),
    sidebarAnimation: readEnum(incoming.sidebarAnimation, SIDEBAR_ANIMATIONS, DEFAULTS.sidebarAnimation),
  }
  for (const key of BOOLEAN_KEYS) config[key] = readBoolean(incoming[key], DEFAULTS[key])
  config.cursorFxColorMode = readEnum(incoming.cursorFxColorMode, CURSOR_COLOR_MODES, DEFAULTS.cursorFxColorMode)
  config.cursorFxCustomColor = typeof incoming.cursorFxCustomColor === 'string'
    && /^#[0-9a-fA-F]{6}$/.test(incoming.cursorFxCustomColor.trim())
    ? incoming.cursorFxCustomColor.trim().toLowerCase()
    : DEFAULTS.cursorFxCustomColor
  config.cursorFxScale = clampNumber(incoming.cursorFxScale, DEFAULTS.cursorFxScale, 0.5, 1.8, 2)
  config.cursorFxOpacity = clampNumber(incoming.cursorFxOpacity, DEFAULTS.cursorFxOpacity, 0.2, 1, 2)
  return Object.freeze(config)
}

function sendNotFound(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' })
  res.end('Not found')
}

function sendMethodNotAllowed(res) {
  res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' })
  res.end('Method not allowed')
}

function hasMatchingEtag(header, etag) {
  if (typeof header !== 'string' || header.length === 0) return false
  return header.split(',').some((value) => {
    const trimmed = value.trim()
    return trimmed === '*' || trimmed.replace(/^W\//, '') === etag
  })
}

function cacheControl(mode) {
  return mode === 'immutable' ? 'public, max-age=31536000, immutable' : 'no-cache'
}

function isSafeRequestKey(raw) {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_KEY_LENGTH) return false
  if (raw.includes('/') || raw.includes('\\') || raw.includes(':') || raw.includes('\0')) return false
  if (!KEY_PATTERN.test(raw)) return false
  return !RESERVED_DEVICE.test(raw.split('.')[0])
}

/**
 * Build the HTTP handler for one asset map. Exported for tests; the real route
 * uses the module-level allowlist.
 * @param {ReadonlyMap<string, {key: string, file: string, type: string, cache: string}>} assets
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>}
 */
export function createAssetHandler(assets = ASSETS) {
  return async function assetHandler(req, res) {
    const method = typeof req.method === 'string' ? req.method.toUpperCase() : ''
    if (method !== 'GET' && method !== 'HEAD') {
      sendMethodNotAllowed(res)
      return
    }
    let pathname
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname
    } catch {
      sendNotFound(res)
      return
    }
    if (!pathname.startsWith(`${ASSET_PREFIX}/`)) {
      sendNotFound(res)
      return
    }
    let key
    try {
      key = decodeURIComponent(pathname.slice(ASSET_PREFIX.length + 1))
    } catch {
      sendNotFound(res)
      return
    }
    if (!isSafeRequestKey(key)) {
      sendNotFound(res)
      return
    }
    const entry = assets.get(key)
    if (entry === undefined) {
      sendNotFound(res)
      return
    }
    let info
    try {
      info = await stat(entry.file)
    } catch {
      sendNotFound(res)
      return
    }
    if (!info.isFile()) {
      sendNotFound(res)
      return
    }
    const etag = `"${entry.key}-${info.size}-${Math.trunc(info.mtimeMs)}"`
    const headers = {
      'Content-Type': entry.type,
      'Cache-Control': cacheControl(entry.cache),
      'X-Content-Type-Options': 'nosniff',
      ETag: etag,
    }
    if (entry.type.startsWith('image/svg')) headers['Content-Security-Policy'] = "script-src 'none'"
    if (hasMatchingEtag(req.headers?.['if-none-match'], etag)) {
      res.writeHead(304, headers)
      res.end()
      return
    }
    headers['Content-Length'] = String(info.size)
    res.writeHead(200, headers)
    if (method === 'HEAD') {
      res.end()
      return
    }
    const stream = createReadStream(entry.file)
    stream.on('error', () => {
      if (!res.headersSent) res.writeHead(404)
      res.destroy()
    })
    stream.pipe(res)
  }
}

/**
 * Register the asset route and publish defaults to the Web index.
 * @param {import('@deepseek-ai/cordis').Context} ctx Host plugin context.
 * @param {unknown} config Loader row config, normalized here.
 */
export function apply(ctx, config) {
  const defaults = normalizeConfig(config)
  const handler = createAssetHandler(ASSETS)
  ctx.inject(['webServer'], (webCtx) => {
    const server = webCtx.get('webServer')
    if (server === undefined) return
    webCtx.effect(
      () => server.register({ kind: 'prefix', path: ASSET_PREFIX, handler }),
      'dsh-skin-shittim-chest: artwork and runtime route',
    )
  })
  ctx.on('webserver/index-inject', (table) => {
    if (!Array.isArray(table)) return
    table.push({
      kind: 'global',
      name: HOST_GLOBAL,
      value: { version: GLOBAL_VERSION, defaults },
    })
  })
}
