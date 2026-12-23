/**
 * Client half contract test: runs the browser bundle in a small stub context
 * and asserts slot registration, body state, stored/host defaults, and full
 * cleanup. It does not render React components or claim visual verification.
 *
 *   node --test adapters/dsh/test/
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SOURCE = readFileSync(path.join(PACKAGE_ROOT, 'client.js'), 'utf8')

function createElement(tagName) {
  const element = {
    tagName: String(tagName).toUpperCase(),
    attributes: {},
    children: [],
    parentNode: null,
    textContent: '',
    isConnected: false,
    style: {
      values: new Map(),
      setProperty(name, value) {
        this.values.set(name, String(value))
      },
      getPropertyValue(name) {
        return this.values.get(name) ?? ''
      },
      removeProperty(name) {
        this.values.delete(name)
      },
      get zIndex() {
        return this.values.get('z-index') ?? ''
      },
      set zIndex(value) {
        this.values.set('z-index', String(value))
      },
    },
    setAttribute(name, value) {
      this.attributes[name] = String(value)
    },
    getAttribute(name) {
      return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null
    },
    hasAttribute(name) {
      return this.getAttribute(name) !== null
    },
    removeAttribute(name) {
      delete this.attributes[name]
    },
    toggleAttribute(name, force) {
      const next = force === undefined ? !this.hasAttribute(name) : Boolean(force)
      if (next) this.setAttribute(name, '')
      else this.removeAttribute(name)
      return next
    },
    appendChild(child) {
      child.parentNode = this
      this.children.push(child)
      if (this.isConnected) child.isConnected = true
      return child
    },
    remove() {
      if (this.parentNode !== null) {
        const index = this.parentNode.children.indexOf(this)
        if (index >= 0) this.parentNode.children.splice(index, 1)
      }
      this.parentNode = null
      this.isConnected = false
    },
    addEventListener() {},
    removeEventListener() {},
    querySelectorAll() {
      return []
    },
  }
  return element
}

function createContext(options = {}) {
  const head = createElement('head')
  const body = createElement('body')
  head.isConnected = true
  body.isConnected = true
  body.parentNode = head

  const listeners = new Set()
  const storage = new Map()
  if (options.stored !== undefined) storage.set('dsh.shittim-chest.settings.v1', JSON.stringify(options.stored))

  const document = {
    baseURI: 'http://127.0.0.1:50606/',
    head,
    body,
    documentElement: createElement('html'),
    title: 'DSH',
    createElement,
    querySelector() {
      return null
    },
    querySelectorAll() {
      return []
    },
    addEventListener() {},
    removeEventListener() {},
  }

  const window = {
    __ModuleLoader__: {
      load(definition) {
        window.__definition = definition
      },
    },
    localStorage: {
      getItem(key) {
        return storage.has(key) ? storage.get(key) : null
      },
      setItem(key, value) {
        storage.set(key, String(value))
      },
      removeItem(key) {
        storage.delete(key)
      },
    },
    requestIdleCallback() {
      return 1
    },
    cancelIdleCallback() {},
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    addEventListener() {},
    removeEventListener() {},
  }
  if (options.hostDefaults !== undefined) window.__SHITTIM_CHEST_HOST__ = options.hostDefaults

  const locale = options.locale ?? {
    getLocale() {
      return { active: 'en', revision: 1, locales: [] }
    },
    subscribe() {
      return () => {}
    },
    register() {
      return () => {}
    },
  }

  const sandbox = {
    window,
    document,
    navigator: { language: options.language ?? 'en-US' },
    localStorage: window.localStorage,
    URL,
    AbortController,
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    console,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    queueMicrotask,
  }
  vm.createContext(sandbox)
  vm.runInContext(SOURCE, sandbox, { filename: 'client.js' })
  return { window, document, head, body, locale, sandbox }
}

function createPluginContext(locale, theme) {
  const registered = []
  const injected = []
  const effects = []
  const disposed = []
  const handlers = new Map()

  const ctx = {
    get(name) {
      if (name === 'locale') return locale
      if (name === 'theme') return theme
      return undefined
    },
    on(event, handler) {
      handlers.set(event, handler)
      return () => handlers.delete(event)
    },
    effect(callback, label) {
      effects.push({ label, cleanup: callback() })
      return () => {}
    },
    slots: {
      inject(name, callback) {
        injected.push(name)
        const dispose = callback()
        return () => {
          if (typeof dispose === 'function') dispose()
          disposed.push(name)
        }
      },
      register(options, component) {
        registered.push({ options, component })
        return () => {
          disposed.push(options.name)
        }
      },
    },
  }
  const emit = (event, payload) => {
    const handler = handlers.get(event)
    if (typeof handler === 'function') handler(payload)
  }
  return { ctx, registered, injected, effects, disposed, emit }
}

async function loadAndApply(options = {}) {
  const environment = createContext(options)
  const definition = environment.window.__definition
  assert.equal(definition.id, 'dsh-skin-shittim-chest')
  const plugin = definition.factory((name) => {
    if (name === 'react') {
      return {
        createElement(type, props, ...children) {
          return { type, props: props ?? {}, children }
        },
        useState(initial) {
          return [typeof initial === 'function' ? initial() : initial, () => {}]
        },
        useEffect() {},
      }
    }
    throw new Error(`unexpected module request: ${name}`)
  })
  const harness = createPluginContext(environment.locale, options.theme)
  plugin.apply(harness.ctx)
  await new Promise((resolve) => setTimeout(resolve, 20))
  return { ...environment, ...harness, plugin }
}

test('registers every slot with the expected id and order', async () => {
  const { registered, injected } = await loadAndApply()
  assert.deepEqual(
    injected.sort(),
    [
      'conversation.hero.brand.mark',
      'settings.section',
      'settings.section.icon',
      'sidebar.brand.mark',
      'sidebar.brand.name',
    ].sort(),
  )
  const byName = new Map(registered.map((entry) => [entry.options.name, entry.options]))
  assert.equal(byName.get('settings.section').id, 'shittim-chest')
  assert.equal(byName.get('settings.section').order, 60)
  assert.equal(byName.get('settings.section').label(), 'Shittim Chest')
  assert.equal(byName.get('settings.section.icon').id, 'shittim-chest')
  for (const entry of registered) assert.equal(typeof entry.component, 'function')
})

test('applies the body state immediately and links the stylesheet', async () => {
  const { body, head } = await loadAndApply()
  assert.equal(body.getAttribute('data-dsh-shittim-chest'), '')
  assert.equal(body.getAttribute('data-shittim-bg'), 'auto')
  assert.equal(body.getAttribute('data-shittim-glass'), 'standard')
  assert.equal(body.getAttribute('data-shittim-sidebar-anim'), 'smart')
  assert.equal(body.style.getPropertyValue('--shittim-chrome-alpha'), '0.88')
  assert.equal(body.style.getPropertyValue('background-size'), 'cover')
  assert.match(body.style.getPropertyValue('background-image'), /bg-room-day\.jpg\?v=/)
  assert.match(body.style.getPropertyValue('background-image'), /rgba\(240, 248, 255, 0\.42\)/)
  assert.match(body.style.getPropertyValue('--shittim-avatar-art'), /avatar-arona\.png\?v=/)
  const link = head.children.find((node) => node.getAttribute('data-dsh-shittim-chest-css') === '')
  assert.ok(link !== undefined, 'stylesheet link was appended')
  assert.match(link.href, /\/shittim-chest\/assets\/sheet\.css\?v=/)
})

test('clamps panel opacity to the expanded 50% floor', async () => {
  const { body } = await loadAndApply({
    stored: { version: 1, values: { uiPanelOpacity: 0.2 } },
  })
  assert.equal(body.style.getPropertyValue('--shittim-chrome-alpha'), '0.5')
})

test('uses the theme colour at the 5% backdrop floor', async () => {
  const { body } = await loadAndApply({
    stored: { version: 1, values: { backgroundOpacity: 0.05 } },
  })
  const image = body.style.getPropertyValue('background-image')
  assert.match(image, /rgba\(240, 248, 255, 1\)/)
  assert.match(image, /rgba\(238, 247, 255, 0\)/)
})

test('uses host defaults and stored browser overrides', async () => {
  const { body } = await loadAndApply({
    hostDefaults: { version: 1, defaults: { backgroundMode: 'night', cursorFxEnabled: false } },
    stored: { version: 1, values: { backgroundOpacity: 0.3 } },
  })
  assert.equal(body.getAttribute('data-shittim-bg'), 'night')
  assert.match(body.style.getPropertyValue('background-image'), /bg-room-night\.jpg\?v=/)
  assert.match(body.style.getPropertyValue('background-image'), /rgba\(240, 248, 255, 0\.74\)/)
})

test('keeps Auto following the resolved theme without rewriting the mode', async () => {
  const theme = {
    preference: 'light',
    getTheme() {
      return {
        preference: this.preference,
        active: { colorScheme: this.preference === 'dark' ? 'dark' : 'light' },
      }
    },
    setTheme() {},
  }
  const { body, emit } = await loadAndApply({ theme })
  assert.equal(body.getAttribute('data-shittim-bg'), 'auto')
  assert.match(body.style.getPropertyValue('background-image'), /bg-room-day\.jpg\?v=/)
  theme.preference = 'dark'
  body.setAttribute('data-ds-dark-theme', '')
  emit('theme/change', theme.getTheme())
  assert.equal(body.getAttribute('data-shittim-bg'), 'auto')
  assert.match(body.style.getPropertyValue('background-image'), /bg-room-night\.jpg\?v=/)
  assert.match(body.style.getPropertyValue('--shittim-avatar-art'), /avatar-plana\.png\?v=/)
})

test('keeps an explicit backdrop artwork choice when the DSH theme changes', async () => {
  const theme = { getTheme() { return null }, setTheme() {} }
  const { body, emit } = await loadAndApply({
    theme,
    stored: { version: 1, values: { backgroundMode: 'day' } },
  })
  assert.equal(body.getAttribute('data-shittim-bg'), 'day')
  assert.match(body.style.getPropertyValue('background-image'), /bg-room-day\.jpg\?v=/)
  body.setAttribute('data-ds-dark-theme', '')
  emit('theme/change', null)
  assert.equal(body.getAttribute('data-shittim-bg'), 'day')
  assert.match(body.style.getPropertyValue('background-image'), /bg-room-day\.jpg\?v=/)
})

test('cleans up attributes, styles, slots, and listeners on dispose', async () => {
  const { body, head, effects, disposed } = await loadAndApply()
  for (const effect of [...effects].reverse()) {
    if (typeof effect.cleanup === 'function') effect.cleanup()
  }
  assert.equal(body.getAttribute('data-dsh-shittim-chest'), null)
  assert.equal(body.getAttribute('data-shittim-bg'), null)
  assert.equal(body.getAttribute('data-shittim-sidebar-anim'), null)
  assert.equal(body.getAttribute('data-shittim-anim-sleep'), null)
  assert.equal(body.getAttribute('data-shittim-glass-auto-lite'), null)
  assert.equal(body.style.getPropertyValue('background-image'), '')
  assert.equal(body.style.getPropertyValue('--shittim-avatar-art'), '')
  assert.equal(head.children.some((node) => node.getAttribute('data-dsh-shittim-chest-css') === ''), false)
  assert.ok(disposed.includes('settings.section'))
  assert.ok(disposed.includes('sidebar.brand.mark'))
})

test('supports five-tier interface animation modes and unleashed glass guard bypass', async () => {
  const rOff = await loadAndApply({ stored: { version: 1, values: { sidebarAnimation: 'off', uiPanelOpacity: 0.98 } } })
  assert.equal(rOff.body.getAttribute('data-shittim-sidebar-anim'), 'off')
  assert.equal(rOff.body.hasAttribute('data-shittim-anim-sleep'), true)
  assert.equal(rOff.body.hasAttribute('data-shittim-glass-auto-lite'), true)

  const rUnleashed = await loadAndApply({ stored: { version: 1, values: { sidebarAnimation: 'unleashed', uiPanelOpacity: 0.98 } } })
  assert.equal(rUnleashed.body.getAttribute('data-shittim-sidebar-anim'), 'unleashed')
  assert.equal(rUnleashed.body.hasAttribute('data-shittim-anim-sleep'), false)
  assert.equal(rUnleashed.body.hasAttribute('data-shittim-glass-auto-lite'), false)
})
