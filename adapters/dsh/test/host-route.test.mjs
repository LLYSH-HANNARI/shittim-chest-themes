/**
 * Host half tests: route security, ETag handling, config normalization, and
 * the index-defaults injection. No DSH process is required.
 *
 *   node --test adapters/dsh/test/
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { Writable } from 'node:stream'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  ASSET_PREFIX,
  HOST_GLOBAL,
  createAssetHandler,
  normalizeConfig,
  apply,
} from '../index.js'

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const configDefaults = JSON.parse(readFileSync(path.join(PACKAGE_ROOT, 'config.defaults.json'), 'utf8'))

class MockResponse extends Writable {
  constructor() {
    super()
    this.statusCode = null
    this.headers = null
    this.chunks = []
  }

  writeHead(statusCode, headers) {
    this.statusCode = statusCode
    this.headers = headers ?? null
    return this
  }

  _write(chunk, _encoding, callback) {
    this.chunks.push(Buffer.from(chunk))
    callback()
  }

  body() {
    return Buffer.concat(this.chunks)
  }
}

async function request(handler, { method = 'GET', url = '/', headers = {} } = {}) {
  const req = { method, url, headers }
  const res = new MockResponse()
  const finished = new Promise((resolve, reject) => {
    res.on('finish', resolve)
    res.on('error', reject)
  })
  await handler(req, res)
  await finished
  return res
}

const handler = createAssetHandler()

test('serves the stylesheet from the allowlist', async () => {
  const res = await request(handler, { url: `${ASSET_PREFIX}/sheet.css` })
  assert.equal(res.statusCode, 200)
  assert.match(res.headers['Content-Type'], /^text\/css/)
  assert.equal(res.headers['X-Content-Type-Options'], 'nosniff')
  assert.match(res.body().toString('utf8'), /body\[data-dsh-shittim-chest\]/)
})

test('serves shared artwork and the cursor runtime', async () => {
  const image = await request(handler, { url: `${ASSET_PREFIX}/bg-room-day.jpg` })
  assert.equal(image.statusCode, 200)
  assert.equal(image.headers['Content-Type'], 'image/jpeg')
  assert.ok(image.body().length > 1024)

  const runtime = await request(handler, { url: `${ASSET_PREFIX}/cursor-fx.js` })
  assert.equal(runtime.statusCode, 200)
  assert.match(runtime.headers['Content-Type'], /^text\/javascript/)
  assert.match(runtime.body().toString('utf8'), /__shittimCursorFx/)
})

test('supports HEAD without a body', async () => {
  const res = await request(handler, { method: 'HEAD', url: `${ASSET_PREFIX}/sheet.css` })
  assert.equal(res.statusCode, 200)
  assert.equal(res.body().length, 0)
  assert.ok(Number(res.headers['Content-Length']) > 0)
})

test('answers unknown assets, traversal, and reserved names with 404', async () => {
  for (const url of [
    `${ASSET_PREFIX}/missing.css`,
    `${ASSET_PREFIX}/%2e%2e%2findex.js`,
    `${ASSET_PREFIX}/..%5cindex.js`,
    `${ASSET_PREFIX}/con.css`,
    `${ASSET_PREFIX}/a:b.css`,
    `${ASSET_PREFIX}`,
    `${ASSET_PREFIX}/`,
    '/other/sheet.css',
    '/',
  ]) {
    const res = await request(handler, { url })
    assert.equal(res.statusCode, 404, `expected 404 for ${url}`)
  }
})

test('rejects non-GET/HEAD methods with an Allow header', async () => {
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    const res = await request(handler, { method, url: `${ASSET_PREFIX}/sheet.css` })
    assert.equal(res.statusCode, 405)
    assert.equal(res.headers.Allow, 'GET, HEAD')
  }
})

test('revalidates with ETag', async () => {
  const first = await request(handler, { url: `${ASSET_PREFIX}/sheet.css` })
  const etag = first.headers.ETag
  assert.ok(typeof etag === 'string' && etag.length > 2)
  const second = await request(handler, {
    url: `${ASSET_PREFIX}/sheet.css`,
    headers: { 'if-none-match': etag },
  })
  assert.equal(second.statusCode, 304)
  assert.equal(second.body().length, 0)
})

test('normalizes config with closed ranges and defaults', () => {
  const empty = normalizeConfig(undefined)
  assert.deepEqual(empty, configDefaults)
  const again = normalizeConfig(empty)
  assert.deepEqual(again, empty, 'normalization is idempotent')

  const clamped = normalizeConfig({
    backgroundMode: 'nope',
    backgroundOpacity: 9,
    uiPanelOpacity: -4,
    glassLevel: 'ultra',
    cursorFxEnabled: 'yes',
    cursorFxColorMode: 'rainbow',
    cursorFxCustomColor: '#ABCDEF',
    cursorFxScale: 99,
    cursorFxOpacity: 0,
  })
  assert.equal(clamped.backgroundMode, 'auto')
  assert.equal(clamped.backgroundOpacity, 1)
  assert.equal(clamped.uiPanelOpacity, 0.3)
  assert.equal(clamped.glassLevel, 'standard')
  assert.equal(clamped.cursorFxEnabled, true)
  assert.equal(clamped.cursorFxColorMode, 'auto')
  assert.equal(clamped.cursorFxCustomColor, '#abcdef')
  assert.equal(clamped.cursorFxScale, 1.8)
  assert.equal(clamped.cursorFxOpacity, 0.2)
})

test('registers the asset route and publishes defaults to the index', () => {
  const routes = []
  const listeners = new Map()
  const ctx = {
    inject(_services, callback) {
      callback({
        get(name) {
          assert.equal(name, 'webServer')
          return {
            register(route) {
              routes.push(route)
              return () => {}
            },
          }
        },
        effect(callback) {
          return callback()
        },
      })
    },
    on(event, listener) {
      listeners.set(event, listener)
    },
  }

  apply(ctx, { backgroundOpacity: 0.42 })

  assert.equal(routes.length, 1)
  assert.equal(routes[0].kind, 'prefix')
  assert.equal(routes[0].path, ASSET_PREFIX)
  assert.equal(typeof routes[0].handler, 'function')

  const table = []
  listeners.get('webserver/index-inject')(table)
  assert.equal(table.length, 1)
  assert.equal(table[0].kind, 'global')
  assert.equal(table[0].name, HOST_GLOBAL)
  assert.equal(table[0].value.version, 1)
  assert.equal(table[0].value.defaults.backgroundOpacity, 0.42)
  assert.doesNotThrow(() => JSON.stringify(table))
})
