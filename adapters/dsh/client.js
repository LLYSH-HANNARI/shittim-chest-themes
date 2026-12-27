/*
 * Shittim Chest — DeepSeek Harness Web client half.
 *
 * Presentation only: a scoped stylesheet fetched from this package's Host
 * route, official Slot occupants for branding/decorations/settings, and the
 * shared Cursor FX runtime loaded on demand. Every DOM/CSS/listener effect is
 * owned by this plugin's Cordis context so disabling the plugin restores the
 * stock Web client.
 */
window.__ModuleLoader__.load({
  id: 'dsh-skin-shittim-chest',
  factory(require) {
    'use strict'

    const React = require('react')
    if (React === null || typeof React !== 'object' || typeof React.createElement !== 'function') {
      throw new Error('dsh-skin-shittim-chest requires the shared React module')
    }
    const h = React.createElement
    const VERSION = '0.8.1'
    const NS = 'shittim-chest'
    const STORAGE_KEY = 'dsh.shittim-chest.settings.v1'
    const ROOT_ATTR = 'data-dsh-shittim-chest'
    const CSS_ATTR = 'data-dsh-shittim-chest-css'
    const FX_SCRIPT_ATTR = 'data-dsh-shittim-chest-fx'
    const FX_Z_INDEX = '300'

    /** Built-in defaults; keep in sync with `config.defaults.json`. */
    const DEFAULTS = Object.freeze({
      bootEnabled: true,
      backgroundMode: 'auto',
      backgroundOpacity: 0.6,
      uiPanelOpacity: 0.88,
      glassLevel: 'standard',
      showThemeDecorations: true,
      showComposerDoodles: true,
      showMessageAvatars: true,
      showMenuDecorations: true,
      sidebarAnimation: 'smart',
      cursorFxEnabled: true,
      cursorFxClickEnabled: true,
      cursorFxTrailEnabled: true,
      cursorFxTrailAlways: false,
      cursorFxColorMode: 'auto',
      cursorFxCustomColor: '#4ca7ff',
      cursorFxScale: 1,
      cursorFxOpacity: 0.9,
    })

    const BACKGROUND_MODES = ['auto', 'day', 'night', 'off']
    const GLASS_LEVELS = ['standard', 'lite']
    const SIDEBAR_ANIMATIONS = ['off', 'lite', 'smart', 'full', 'unleashed']
    const CURSOR_COLOR_MODES = ['auto', 'arona', 'plana', 'custom']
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
    const SETTING_KEYS = Object.freeze(Object.keys(DEFAULTS))
    const BODY_ATTRIBUTES = [
      ROOT_ATTR,
      'data-shittim-bg',
      'data-shittim-glass',
      'data-shittim-glass-auto-lite',
      'data-shittim-decor-off',
      'data-shittim-doodles-off',
      'data-shittim-sidebar-anim',
      'data-shittim-anim-sleep',
    ]
    const BODY_PROPERTIES = [
      '--shittim-chrome-alpha',
      '--shittim-brand-art',
      '--shittim-avatar-art',
      '--shittim-new-session-art',
      '--shittim-cat-wink',
      '--shittim-cat-happy',
      '--shittim-cat-love',
      '--shittim-cat-sleep',
      'background-image',
      'background-size',
      'background-attachment',
      'background-position',
      'background-repeat',
    ]

    const DICT = {
      en: {
        'brand.name': 'Shittim Chest',
        'section.label': 'Shittim Chest',
        'section.hint': 'Backdrop, decorations, and cursor effects for this browser.',
        'appearance.title': 'Backdrop & panels',
        'appearance.hint': 'The page palette follows the active DSH theme; Day/Night also switches it. These controls tune the artwork and surface materials.',
        'boot.title': 'Startup animation',
        'boot.hint': 'Plays once after the page loads; press Esc to skip.',
        'boot.enabled': 'Play startup animation',
        'background.mode': 'Backdrop artwork',
        'background.modeHint': 'Follow uses the artwork for the current DSH Appearance. Day art / Night art only choose the classroom artwork; they never change the UI theme.',
        'background.auto': 'Follow',
        'background.day': 'Day art',
        'background.night': 'Night art',
        'background.off': 'Off',
        'background.opacity': 'Backdrop opacity',
        'ui.opacity': 'Panel opacity',
        'glass.level': 'Glass',
        'glass.standard': 'Standard',
        'glass.lite': 'Lite',
        'decor.title': 'Decorations',
        'decor.hint': 'Small hand-drawn artwork rendered through DSH slots.',
        'decor.theme': 'Theme decorations',
        'decor.composer': 'Composer decorations',
        'decor.avatars': 'Message avatars',
        'decor.avatarsHint': 'Arona by day, Plana at night, beside each answer.',
        'decor.menus': 'Menu stickers',
        'decor.menusHint': 'Crayon stickers on menus and dialogs.',
        'sidebar.anim': 'Interface animation & performance',
        'sidebar.animHint.off': 'Disables continuous drift and hero glow animations, keeping static artwork (0% idle GPU).',
        'sidebar.animHint.lite': 'Drifts the sidebar only while hovered; hero stays static (0% idle GPU).',
        'sidebar.animHint.smart': 'Plays smoothly while active; sleeps on blur and after 5s idle (recommended).',
        'sidebar.animHint.full': 'Plays continuously in foreground; pauses when unfocused or hidden.',
        'sidebar.animHint.unleashed': 'Lift all limits and display every effect.',
        'sidebar.off': 'Static off',
        'sidebar.lite': 'Hover only',
        'sidebar.smart': 'Smart sleep',
        'sidebar.full': 'Blur sleep',
        'sidebar.unleashed': 'Unleashed',
        'cursor.title': 'Cursor effects',
        'cursor.hint': 'Click bursts and pointer trails. The runtime loads after the page settles.',
        'cursor.enabled': 'Enable cursor effects',
        'cursor.click': 'Click burst',
        'cursor.trail': 'Pointer trail',
        'cursor.trailAlways': 'Keep the trail visible',
        'cursor.colorMode': 'Color',
        'cursor.auto': 'Auto',
        'cursor.arona': 'Arona',
        'cursor.plana': 'Plana',
        'cursor.custom': 'Custom',
        'cursor.color': 'Custom color',
        'cursor.scale': 'Effect size',
        'cursor.opacity': 'Effect opacity',
        'status.fx.loading': 'Loading the effect runtime…',
        'status.fx.ready': 'Effect runtime ready.',
        'status.fx.disabled': 'Effect runtime disabled.',
        'status.fx.error': 'The effect runtime could not load.',
        'status.style.loading': 'Loading styles…',
        'status.style.ready': 'Styles loaded',
        'status.style.error': 'Styles failed',
        'warning.styleFailed': 'The skin stylesheet did not load. Cursor effects and saved values still work, but backdrop, glass, and decoration settings need the stylesheet.',
        'warning.storage': 'This browser refused local storage, so changes apply only until the page is reloaded.',
        'reset': 'Reset to defaults',
        'reset.done': 'Defaults restored.',
        'footnote': 'Defaults come from the plugin configuration. Changes on this page are stored in this browser only.',
      },
      zh: {
        'brand.name': '什亭之匣',
        'section.label': '什亭之匣',
        'section.hint': '为当前浏览器提供背景、装饰与光标特效。',
        'appearance.title': '背景与面板',
        'appearance.hint': '页面配色跟随当前 DSH 主题；白天/黑夜会同时切换主题。这里调整背景插画与表面材质。',
        'boot.title': '启动动画',
        'boot.hint': '页面加载后播放一次；按 Esc 跳过。',
        'boot.enabled': '播放启动动画',
        'background.mode': '背景插画',
        'background.modeHint': '「跟随」使用当前 DSH 外观对应的插画；「白天图 / 夜晚图」只选择插画，不再改动 DSH 外观。',
        'background.auto': '跟随',
        'background.day': '白天图',
        'background.night': '夜晚图',
        'background.off': '关闭',
        'background.opacity': '背景不透明度',
        'ui.opacity': '面板不透明度',
        'glass.level': '磨砂',
        'glass.standard': '标准',
        'glass.lite': '轻量',
        'decor.title': '装饰',
        'decor.hint': '通过 DSH 槽位渲染的小型手绘装饰。',
        'decor.theme': '主题装饰',
        'decor.composer': '输入框装饰',
        'decor.avatars': '对话头像',
        'decor.avatarsHint': '每条回答旁显示阿罗娜（白天）/ 普拉娜（夜晚）。',
        'decor.menus': '菜单贴纸',
        'decor.menusHint': '给菜单与弹窗加上蜡笔贴纸。',
        'sidebar.anim': '界面动效与性能',
        'sidebar.animHint.off': '关闭侧栏漂移与首页徽标呼吸动效，保留静态装饰（常态 0% GPU）。',
        'sidebar.animHint.lite': '侧栏仅指针悬停时播放漂移，首页徽标静态显示（非悬停 0% GPU）。',
        'sidebar.animHint.smart': '前台活跃时完整播放，失焦立即休眠且无操作 5 秒后自动休眠（推荐）。',
        'sidebar.animHint.full': '前台全时流畅播放，仅窗口失焦或隐藏时暂停休眠。',
        'sidebar.animHint.unleashed': '完全解除所有限制，展示所有效果',
        'sidebar.off': '静态关闭',
        'sidebar.lite': '仅悬停',
        'sidebar.smart': '智能休眠',
        'sidebar.full': '仅后台休眠',
        'sidebar.unleashed': '制约解除',
        'cursor.title': '光标特效',
        'cursor.hint': '点击波纹与指针拖尾；运行时会在页面稳定后加载。',
        'cursor.enabled': '启用光标特效',
        'cursor.click': '点击波纹',
        'cursor.trail': '指针拖尾',
        'cursor.trailAlways': '常驻拖尾',
        'cursor.colorMode': '颜色',
        'cursor.auto': '自动',
        'cursor.arona': '阿罗娜',
        'cursor.plana': '普拉娜',
        'cursor.custom': '自定义',
        'cursor.color': '自定义颜色',
        'cursor.scale': '特效尺寸',
        'cursor.opacity': '特效不透明度',
        'status.fx.loading': '正在加载特效运行时…',
        'status.fx.ready': '特效运行时已就绪。',
        'status.fx.disabled': '特效运行时已关闭。',
        'status.fx.error': '特效运行时加载失败。',
        'status.style.loading': '样式加载中…',
        'status.style.ready': '样式已加载',
        'status.style.error': '样式加载失败',
        'warning.styleFailed': '皮肤样式加载失败。光标特效与设置保存仍可用，但背景、磨砂与装饰设置需要样式表。',
        'warning.storage': '当前浏览器拒绝了本地存储，设置只在本次页面会话内生效。',
        'reset': '恢复默认',
        'reset.done': '已恢复默认。',
        'footnote': '默认值来自插件配置；本页改动只保存在当前浏览器。',
      },
      ja: {
        'brand.name': 'シッテムの箱',
        'section.label': 'シッテムの箱',
        'section.hint': 'このブラウザ向けに背景・装飾・カーソルエフェクトを提供します。',
        'appearance.title': '背景とパネル',
        'appearance.hint': '配色は現在の DSH テーマに連動します（昼／夜もテーマを切り替えます）。ここでは背景イラストと表面の質感を調整できます。',
        'boot.title': '起動アニメーション',
        'boot.hint': 'ページ読み込み後に一度再生します。Esc キーでスキップできます。',
        'boot.enabled': '起動アニメーションを再生',
        'background.mode': '背景イラスト',
        'background.modeHint': '「自動」は現在の DSH 外観に合わせたイラストを使用します。「昼のイラスト / 夜のイラスト」は教室イラストのみを切り替え、DSH テーマ自体は変更しません。',
        'background.auto': '自動',
        'background.day': '昼のイラスト',
        'background.night': '夜のイラスト',
        'background.off': 'オフ',
        'background.opacity': '背景の不透明度',
        'ui.opacity': 'パネルの不透明度',
        'glass.level': 'すりガラス',
        'glass.standard': '標準',
        'glass.lite': '軽量',
        'decor.title': '装飾',
        'decor.hint': 'DSH スロット経由で表示される手描き風のワンポイント装飾です。',
        'decor.theme': 'テーマ装飾',
        'decor.composer': '入力欄の装飾',
        'decor.avatars': 'メッセージアイコン',
        'decor.avatarsHint': '各回答の横にアロナ（昼）／プラナ（夜）を表示します。',
        'decor.menus': 'メニューステッカー',
        'decor.menusHint': 'メニューやダイアログにクレヨン風のステッカーを添えます。',
        'sidebar.anim': 'UI アニメーションとパフォーマンス',
        'sidebar.animHint.off': 'サイドバーの漂流演出とホームロゴの呼吸アニメを停止し、静止画のみ表示します（待機時 GPU 0%）。',
        'sidebar.animHint.lite': 'サイドバーにカーソルを合わせた時のみ漂流演出を再生し、ホームロゴは静止表示します（非ホバー時 GPU 0%）。',
        'sidebar.animHint.smart': '操作中は滑らかに再生し、非フォーカス時や 5 秒間無操作で自動休止します（推奨）。',
        'sidebar.animHint.full': 'フォアグラウンド中は常時再生し、非フォーカス・非表示時のみ休止します。',
        'sidebar.animHint.unleashed': 'すべての制限を解除し、全エフェクトを表示します。',
        'sidebar.off': '静止オフ',
        'sidebar.lite': 'ホバー時のみ',
        'sidebar.smart': 'スマート休止',
        'sidebar.full': 'バック時休止',
        'sidebar.unleashed': '制約解除',
        'cursor.title': 'カーソルエフェクト',
        'cursor.hint': 'クリック波紋とカーソル軌跡を表示します。ページ安定後にランタイムを読み込みます。',
        'cursor.enabled': 'カーソルエフェクトを有効化',
        'cursor.click': 'クリック波紋',
        'cursor.trail': 'カーソル軌跡',
        'cursor.trailAlways': '軌跡を常時表示',
        'cursor.colorMode': 'カラー',
        'cursor.auto': '自動',
        'cursor.arona': 'アロナ',
        'cursor.plana': 'プラナ',
        'cursor.custom': 'カスタム',
        'cursor.color': 'カスタムカラー',
        'cursor.scale': 'エフェクトサイズ',
        'cursor.opacity': 'エフェクト不透明度',
        'status.fx.loading': 'エフェクトランタイムを読み込み中…',
        'status.fx.ready': 'エフェクトランタイム準備完了。',
        'status.fx.disabled': 'エフェクトランタイムは無効です。',
        'status.fx.error': 'エフェクトランタイムの読み込みに失敗しました。',
        'status.style.loading': 'スタイルを読み込み中…',
        'status.style.ready': 'スタイル読み込み済み',
        'status.style.error': 'スタイルの読み込みに失敗',
        'warning.styleFailed': 'スキン用スタイルシートの読み込みに失敗しました。カーソルエフェクトや設定の保存は利用できますが、背景・すりガラス・装飾にはスタイルシートが必要です。',
        'warning.storage': 'このブラウザではローカルストレージが拒否されたため、設定変更はページを再読み込みするまでのみ有効です。',
        'reset': 'デフォルトに戻す',
        'reset.done': 'デフォルトに戻しました。',
        'footnote': '初期値はプラグイン設定に由来します。このページでの変更はこのブラウザ内にのみ保存されます。',
      },
    }

    let activeSettings = null
    let activeRuntime = null
    let localeService = null

    /* ------------------------------------------------------------------ */
    /* Small utilities                                                     */
    /* ------------------------------------------------------------------ */

    function isObject(value) {
      return value !== null && typeof value === 'object' && !Array.isArray(value)
    }

    function clampNumber(value, fallback, min, max, digits) {
      const number = Number(value)
      if (!Number.isFinite(number)) return fallback
      const factor = 10 ** digits
      return Math.round(Math.min(max, Math.max(min, number)) * factor) / factor
    }

    function readBoolean(value, fallback) {
      return typeof value === 'boolean' ? value : fallback
    }

    function readEnum(value, allowed, fallback) {
      return typeof value === 'string' && allowed.includes(value) ? value : fallback
    }

    function normalizeSettings(raw) {
      const source = isObject(raw) ? raw : {}
      const settings = {
        backgroundMode: readEnum(source.backgroundMode, BACKGROUND_MODES, DEFAULTS.backgroundMode),
        backgroundOpacity: clampNumber(source.backgroundOpacity, DEFAULTS.backgroundOpacity, 0.05, 1, 2),
        uiPanelOpacity: clampNumber(source.uiPanelOpacity, DEFAULTS.uiPanelOpacity, 0.5, 1, 2),
        glassLevel: readEnum(source.glassLevel, GLASS_LEVELS, DEFAULTS.glassLevel),
        sidebarAnimation: readEnum(source.sidebarAnimation, SIDEBAR_ANIMATIONS, DEFAULTS.sidebarAnimation),
      }
      for (const key of BOOLEAN_KEYS) settings[key] = readBoolean(source[key], DEFAULTS[key])
      settings.cursorFxColorMode = readEnum(source.cursorFxColorMode, CURSOR_COLOR_MODES, DEFAULTS.cursorFxColorMode)
      settings.cursorFxCustomColor = typeof source.cursorFxCustomColor === 'string'
        && /^#[0-9a-fA-F]{6}$/.test(source.cursorFxCustomColor.trim())
        ? source.cursorFxCustomColor.trim().toLowerCase()
        : DEFAULTS.cursorFxCustomColor
      settings.cursorFxScale = clampNumber(source.cursorFxScale, DEFAULTS.cursorFxScale, 0.5, 1.8, 2)
      settings.cursorFxOpacity = clampNumber(source.cursorFxOpacity, DEFAULTS.cursorFxOpacity, 0.2, 1, 2)
      return settings
    }

    function createStore(initial) {
      let state = initial
      const listeners = new Set()
      return {
        getSnapshot() {
          return state
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => {
            listeners.delete(listener)
          }
        },
        set(next) {
          if (next === state) return
          state = next
          for (const listener of [...listeners]) listener()
        },
        update(patch) {
          const next = { ...state, ...patch }
          if (next === state) return
          state = next
          for (const listener of [...listeners]) listener()
        },
      }
    }

    function createSettingsStore(defaults, storedValues, storageError) {
      const base = normalizeSettings(defaults)
      let overrides = {}
      if (isObject(storedValues)) {
        for (const key of SETTING_KEYS) {
          if (Object.prototype.hasOwnProperty.call(storedValues, key)) overrides[key] = storedValues[key]
        }
      }
      let state = normalizeSettings({ ...base, ...overrides })
      const store = createStore(state)
      const runtime = activeRuntime
      let persistTimer = null

      function persistNow() {
        if (persistTimer !== null) {
          window.clearTimeout(persistTimer)
          persistTimer = null
        }
        try {
          if (Object.keys(overrides).length === 0) window.localStorage.removeItem(STORAGE_KEY)
          else window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, values: overrides }))
          if (runtime !== null) runtime.update({ storage: 'ok' })
          return true
        } catch (error) {
          console.warn('[ShittimChest] settings could not be stored:', error)
          if (runtime !== null) runtime.update({ storage: 'error' })
          return false
        }
      }

      function schedulePersist(defer) {
        if (!defer) {
          persistNow()
          return
        }
        if (persistTimer !== null) window.clearTimeout(persistTimer)
        persistTimer = window.setTimeout(persistNow, 160)
      }

      function publish(next, nextOverrides, deferPersist = false) {
        overrides = nextOverrides
        state = next
        store.set(state)
        schedulePersist(deferPersist)
      }

      return {
        getSnapshot: store.getSnapshot,
        subscribe: store.subscribe,
        flushPersist: persistNow,
        set(key, value) {
          if (!SETTING_KEYS.includes(key)) return
          const candidate = normalizeSettings({ ...state, [key]: value })
          if (candidate[key] === state[key]) return
          const isContinuousSlider = key === 'backgroundOpacity' || key === 'uiPanelOpacity'
            || key === 'cursorFxScale' || key === 'cursorFxOpacity'
          publish(candidate, { ...overrides, [key]: candidate[key] }, isContinuousSlider)
        },
        reset() {
          publish(normalizeSettings(base), {}, false)
        },
      }
    }

    function readStoredSettings() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY)
        if (raw === null || raw === '') return { values: {}, error: false }
        const parsed = JSON.parse(raw)
        if (!isObject(parsed) || parsed.version !== 1 || !isObject(parsed.values)) {
          return { values: {}, error: false }
        }
        return { values: parsed.values, error: false }
      } catch (error) {
        console.warn('[ShittimChest] stored settings could not be read:', error)
        return { values: {}, error: true }
      }
    }

    function readHostDefaults() {
      try {
        const host = window.__SHITTIM_CHEST_HOST__
        if (isObject(host) && host.version === 1 && isObject(host.defaults)) return host.defaults
      } catch {
        // Ignore a malformed injected global and fall back to built-ins.
      }
      return null
    }

    function normalizeLocaleId(raw) {
      const tag = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
      if (tag.startsWith('zh')) return 'zh'
      if (tag.startsWith('ja')) return 'ja'
      return 'en'
    }

    function currentLocaleId() {
      // 严格跟随操作系统/浏览器语言，不跟随 DSH 内部语言设置
      const language = typeof navigator !== 'undefined'
        ? ((Array.isArray(navigator.languages) && typeof navigator.languages[0] === 'string' && navigator.languages[0])
          || (typeof navigator.language === 'string' ? navigator.language : 'en'))
        : 'en'
      return normalizeLocaleId(language)
    }

    function t(key) {
      const dictionary = DICT[currentLocaleId()] ?? DICT.en
      return dictionary[key] ?? DICT.en[key] ?? key
    }

    function assetUrl(name) {
      const url = new URL('shittim-chest/assets/' + name, document.baseURI)
      url.searchParams.set('v', VERSION)
      return url.href
    }

    /** Re-read the resolved DSH scheme and repaint the artwork/surfaces. */
    function repaintFromTheme() {
      if (activeSettings !== null) applyBodyState(activeSettings.getSnapshot())
    }

    function useSettings() {
      const store = activeSettings
      const [snapshot, setSnapshot] = React.useState(() => store === null ? DEFAULTS : store.getSnapshot())
      React.useEffect(() => {
        if (store === null) return undefined
        setSnapshot(store.getSnapshot())
        return store.subscribe(() => setSnapshot(store.getSnapshot()))
      }, [store])
      return snapshot
    }

    function useRuntime() {
      const store = activeRuntime
      const [snapshot, setSnapshot] = React.useState(() => store === null
        ? { style: 'loading', fx: 'idle', storage: 'ok' }
        : store.getSnapshot())
      React.useEffect(() => {
        if (store === null) return undefined
        setSnapshot(store.getSnapshot())
        return store.subscribe(() => setSnapshot(store.getSnapshot()))
      }, [store])
      return snapshot
    }

    function useLocaleTick() {
      const [, setTick] = React.useState(0)
      React.useEffect(() => {
        const service = localeService
        if (service === null || typeof service.subscribe !== 'function') return undefined
        return service.subscribe(() => setTick((value) => value + 1))
      }, [])
    }

    /* ------------------------------------------------------------------ */
    /* Slot components                                                     */
    /* ------------------------------------------------------------------ */

    function BrandMark(props) {
      const requested = isObject(props) && Number.isFinite(Number(props.size)) ? Number(props.size) : 20
      const height = Math.max(14, Math.min(40, Math.round(requested)))
      const width = Math.max(10, Math.round(height * 0.68))
      return h('span', {
        className: 'dsh-sc-brand',
        'aria-hidden': 'true',
        style: { width: `${width}px`, height: `${height}px` },
      })
    }

    function BrandName() {
      useLocaleTick()
      return h('span', { className: 'dsh-sc-brand-name' }, t('brand.name'))
    }

    /** Track the DSH dark attribute for persona-aware slot content. */
    function useDarkTheme() {
      const [dark, setDark] = React.useState(() => typeof document !== 'undefined'
        && document.body !== null && document.body.hasAttribute('data-ds-dark-theme'))
      React.useEffect(() => {
        if (typeof document === 'undefined' || document.body === null) return undefined
        const observer = new MutationObserver(() => setDark(document.body.hasAttribute('data-ds-dark-theme')))
        observer.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] })
        return () => observer.disconnect()
      }, [])
      return dark
    }

    function HeroMark(props) {
      const requested = isObject(props) && Number.isFinite(Number(props.size)) ? Number(props.size) : 40
      const size = Math.max(24, Math.min(96, Math.round(requested)))
      const hostClassName = isObject(props) && typeof props.className === 'string' ? props.className : ''
      const isDark = useDarkTheme()
      return h('span', {
        className: hostClassName === '' ? 'dsh-sc-hero' : `dsh-sc-hero ${hostClassName}`,
        'data-dsh-persona': isDark ? 'plana' : 'arona',
        'aria-hidden': 'true',
        style: { width: `${size}px`, height: `${size}px` },
      },
        h('img', {
          className: 'dsh-sc-hero-img',
          src: assetUrl(isDark ? 'avatar-plana.png' : 'avatar-arona.png'),
          alt: '',
          draggable: false,
          loading: 'lazy',
          style: { width: `${size}px`, height: `${size}px`, objectFit: 'cover', objectPosition: 'center 30%', borderRadius: '12px' },
        }))
    }

    const DOODLE_SHEET_WIDTH = 1662
    const DOODLE_SHEET_HEIGHT = 929

    /* The 15 crayon sprites laid around the composer card in the Antigravity
     * skin: sheet rect, display height, card-relative position, and the width
     * tier below which the sprite is hidden. */
    const COMPOSER_DOODLES = [
      { id: 'popperL', sx: 38, sy: 0, sw: 236, sh: 178, h: 34, pos: 'top:-17px;left:-12px;', tier: '' },
      { id: 'topFlowers', sx: 284, sy: 72, sw: 152, sh: 94, h: 19, pos: 'top:-9px;left:46px;', tier: 'sm' },
      { id: 'topHearts', sx: 888, sy: 108, sw: 96, sh: 76, h: 18, pos: 'top:-10px;left:50%;transform:translateX(-50%);', tier: 'xs' },
      { id: 'topStars', sx: 1240, sy: 108, sw: 120, sh: 68, h: 17, pos: 'top:-8px;right:48px;', tier: 'sm' },
      { id: 'popperR', sx: 1408, sy: 0, sw: 236, sh: 176, h: 34, pos: 'top:-17px;right:-12px;', tier: '' },
      { id: 'shootingStar', sx: 16, sy: 440, sw: 136, sh: 276, h: 40, pos: 'top:50%;left:-20px;transform:translateY(-50%);', tier: 'short' },
      { id: 'rightHearts', sx: 1612, sy: 328, sw: 50, sh: 88, h: 20, pos: 'bottom:-11px;right:-14px;', tier: 'short' },
      { id: 'plana', sx: 1448, sy: 556, sw: 214, sh: 216, h: 42, pos: 'top:18px;right:-22px;', tier: '' },
      { id: 'gun', sx: 64, sy: 740, sw: 178, sh: 178, h: 30, pos: 'bottom:-13px;left:-16px;', tier: 'sm' },
      { id: 'peroro', sx: 252, sy: 808, sw: 108, sh: 120, h: 24, pos: 'bottom:-12px;left:30%;', tier: 'md' },
      { id: 'peach', sx: 384, sy: 824, sw: 104, sh: 105, h: 21, pos: 'bottom:-11px;left:37%;', tier: 'lg' },
      { id: 'notes', sx: 536, sy: 788, sw: 160, sh: 132, h: 24, pos: 'bottom:-12px;left:43%;', tier: 'md' },
      { id: 'botFlowers', sx: 848, sy: 824, sw: 148, sh: 88, h: 17, pos: 'bottom:-10px;left:51%;', tier: 'md' },
      { id: 'arona', sx: 1080, sy: 736, sw: 216, sh: 193, h: 38, pos: 'bottom:-12px;right:196px;', tier: '' },
      { id: 'whale', sx: 1364, sy: 772, sw: 180, sh: 124, h: 24, pos: 'bottom:-12px;left:59%;', tier: 'lg' },
    ]

    function installComposerDoodles() {
      const settingsStore = activeSettings
      const cards = new Map()
      let observer = null
      let timer = null
      let enabled = false

      const widthTier = (width) => width < 360 ? 'xs' : width < 480 ? 'sm' : width < 620 ? 'md' : width < 760 ? 'lg' : 'xl'

      const syncTier = (card, entry) => {
        let boxWidth = NaN
        let boxHeight = NaN
        // ResizeObserver 优先消费 borderBoxSize（兼容数组与单对象两种规范形态），避免触发同步重排
        if (entry !== undefined && entry.borderBoxSize !== undefined && entry.borderBoxSize !== null) {
          const box = Array.isArray(entry.borderBoxSize) ? entry.borderBoxSize[0] : entry.borderBoxSize
          if (box !== undefined && box !== null
            && typeof box.inlineSize === 'number' && typeof box.blockSize === 'number'
            && Number.isFinite(box.inlineSize) && Number.isFinite(box.blockSize)) {
            boxWidth = box.inlineSize
            boxHeight = box.blockSize
          }
        }
        if (!Number.isFinite(boxWidth) || !Number.isFinite(boxHeight)) {
          if (typeof card.getBoundingClientRect !== 'function') return
          const rect = card.getBoundingClientRect()
          boxWidth = rect.width
          boxHeight = rect.height
        }
        const width = widthTier(boxWidth)
        const height = boxHeight < 96 ? 'short' : 'tall'
        if (card.getAttribute('data-dsh-doodle-w') !== width) card.setAttribute('data-dsh-doodle-w', width)
        if (card.getAttribute('data-dsh-doodle-h') !== height) card.setAttribute('data-dsh-doodle-h', height)
      }

      const attach = (card) => {
        if (!card.isConnected || cards.has(card)) return
        if (card.querySelector(':scope > .dsh-sc-doodles') !== null) return
        const layer = document.createElement('div')
        layer.className = 'dsh-sc-doodles'
        layer.setAttribute('aria-hidden', 'true')
        const spriteUrl = assetUrl('composer-doodles.png')
        for (const spec of COMPOSER_DOODLES) {
          const scale = spec.h / spec.sh
          const width = Math.max(8, Math.round(spec.sw * scale))
          const item = document.createElement('div')
          item.className = 'dsh-sc-doodle-item dsh-sc-doodle-' + spec.id
            + (spec.tier === '' ? '' : ' dsh-sc-doodle-tier-' + spec.tier)
          item.style.cssText = spec.pos
            + 'width:' + width + 'px;height:' + spec.h + 'px;'
            + 'background-image:url("' + spriteUrl + '");'
            + 'background-size:' + (DOODLE_SHEET_WIDTH * scale).toFixed(2) + 'px ' + (DOODLE_SHEET_HEIGHT * scale).toFixed(2) + 'px;'
            + 'background-position:' + (-spec.sx * scale).toFixed(2) + 'px ' + (-spec.sy * scale).toFixed(2) + 'px;'
          layer.appendChild(item)
        }
        const previousPosition = card.style.position
        if (previousPosition === ''
          && typeof getComputedStyle === 'function'
          && getComputedStyle(card).position === 'static') {
          card.style.position = 'relative'
        }
        card.appendChild(layer)
        const resizeObserver = typeof ResizeObserver === 'function'
          ? new ResizeObserver((entries) => {
              const entry = entries !== undefined && entries.length > 0 ? entries[entries.length - 1] : undefined
              syncTier(card, entry)
            })
          : null
        if (resizeObserver !== null) resizeObserver.observe(card)
        syncTier(card)
        cards.set(card, {
          layer,
          cleanup: () => {
            if (resizeObserver !== null) resizeObserver.disconnect()
            layer.remove()
            card.removeAttribute('data-dsh-doodle-w')
            card.removeAttribute('data-dsh-doodle-h')
            if (card.style.position !== previousPosition) card.style.position = previousPosition
          },
        })
      }

      const clearAll = () => {
        for (const rec of cards.values()) rec.cleanup()
        cards.clear()
      }

      const scan = () => {
        timer = null
        if (!enabled) return
        for (const [card, rec] of Array.from(cards)) {
          if (!card.isConnected || rec.layer.parentNode !== card) {
            rec.cleanup()
            cards.delete(card)
          }
        }
        document.querySelectorAll('[data-composer-card]').forEach(attach)
      }

      const schedule = () => {
        if (timer !== null || !enabled) return
        timer = window.setTimeout(scan, 80)
      }

      const onMutations = (mutations) => {
        if (!enabled || timer !== null) return
        // 跳过涂鸦自身及流式代码块内部变更，仅在输入框卡片增删或脱离时节流重扫
        let needScan = false
        let checkedCards = false
        for (let i = 0; i < mutations.length; i += 1) {
          const m = mutations[i]
          const targetEl = m.target && m.target.nodeType === 1 ? m.target : null
          if (targetEl !== null && targetEl.closest('.dsh-sc-doodles, pre, code') !== null) continue
          const added = m.addedNodes
          if (added && added.length > 0) {
            for (let j = 0; j < added.length; j += 1) {
              const n = added[j]
              if (!n || n.nodeType !== 1) continue
              if (n.classList && n.classList.contains('dsh-sc-doodles')) continue
              if (n.hasAttribute('data-composer-card')
                || (n.firstElementChild !== null && n.querySelector('[data-composer-card]') !== null)) {
                needScan = true
                break
              }
            }
          }
          if (!needScan && cards.size > 0 && m.removedNodes && m.removedNodes.length > 0 && !checkedCards) {
            checkedCards = true
            for (const [card, rec] of cards) {
              if (!card.isConnected || rec.layer.parentNode !== card) {
                needScan = true
                break
              }
            }
          }
          if (needScan) break
        }
        if (needScan) schedule()
      }

      const connect = () => {
        if (observer !== null) return
        observer = new MutationObserver(onMutations)
        observer.observe(document.body, { childList: true, subtree: true })
      }

      const disconnect = () => {
        if (observer !== null) {
          observer.disconnect()
          observer = null
        }
        if (timer !== null) {
          window.clearTimeout(timer)
          timer = null
        }
      }

      const applyEnabled = (next) => {
        if (next === enabled) return
        enabled = next
        if (enabled) {
          connect()
          scan()
        } else {
          disconnect()
          clearAll()
        }
      }

      const unsubscribe = settingsStore.subscribe(() => {
        applyEnabled(settingsStore.getSnapshot().showComposerDoodles)
      })
      applyEnabled(settingsStore.getSnapshot().showComposerDoodles)

      return () => {
        unsubscribe()
        disconnect()
        clearAll()
      }
    }

    /* ------------------------------------------------------------------ */
    /* Startup animation                                                   */
    /* ------------------------------------------------------------------ */

    /**
     * A Web-layer approximation of the Antigravity boot screen. The real
     * Antigravity build paints before the first app frame from the Electron
     * main process; a client plugin can only cover the page after activation,
     * so this runs once, blocks for ~1.5s, and can be skipped with Esc/click.
     */
    function installBootAnimation() {
      if (typeof document === 'undefined' || document.body === null) return undefined
      if (typeof document.createElementNS !== 'function') return undefined
      if (activeSettings === null || !activeSettings.getSnapshot().bootEnabled) return undefined
      if (window.__shittimChestBootShown === true) return undefined
      window.__shittimChestBootShown = true

      const reducedMotion = typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches === true
      const now = () => (typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now())
      const duration = milliseconds => (reducedMotion ? Math.round(milliseconds * 0.5) : milliseconds)
      const make = (tagName, className) => {
        const element = document.createElement(tagName)
        if (className !== undefined) element.className = className
        return element
      }
      const makeSvg = tagName => document.createElementNS('http://www.w3.org/2000/svg', tagName)
      const timerHandles = new Set()
      const intervalHandles = new Set()
      let cancelled = false
      let exiting = false
      let glitchTimer = null

      const later = (callback, delay) => {
        const handle = window.setTimeout(() => {
          timerHandles.delete(handle)
          callback()
        }, delay)
        timerHandles.add(handle)
        return handle
      }

      const overlay = make('div', 'dsh-sc-boot')
      overlay.setAttribute('aria-hidden', 'true')
      overlay.style.cssText = 'position:fixed;inset:0;z-index:900;background:#000;'

      // GradientTriangleBackground: gradient, three triangle layers, stars, glow.
      const bgLayer = make('div', 'dsh-sc-boot-bg')
      const gradient = make('div', 'dsh-sc-boot-gradient')
      bgLayer.appendChild(gradient)
      const triWraps = []
      for (let index = 0; index < 3; index += 1) {
        const clip = make('div', 'dsh-sc-boot-clip')
        const wrap = make('div', `dsh-sc-boot-oversize dsh-sc-boot-tri-${index}`)
        clip.appendChild(wrap)
        bgLayer.appendChild(clip)
        triWraps.push(wrap)
      }
      const starWrap = make('div', 'dsh-sc-boot-stars')
      const glowWrap = make('div', 'dsh-sc-boot-glow')
      starWrap.style.inset = '0'
      starWrap.style.width = '100%'
      starWrap.style.height = '100%'
      glowWrap.style.inset = '0'
      glowWrap.style.width = '100%'
      glowWrap.style.height = '100%'
      bgLayer.append(starWrap, glowWrap)

      const makeRand = seed => {
        let value = seed
        return () => {
          value = (Math.imul(value, 1103515245) + 12345) & 0x7fffffff
          return value / 0x7fffffff
        }
      }
      const triPath = (cx, cy, size, dir) => {
        const height = size * 0.866
        if (dir === 0) return `M${cx - size / 2},${cy + height / 2} L${cx},${cy - height / 2} L${cx + size / 2},${cy + height / 2} Z`
        if (dir === 2) return `M${cx - size / 2},${cy - height / 2} L${cx},${cy + height / 2} L${cx + size / 2},${cy - height / 2} Z`
        if (dir === 1) return `M${cx - height / 2},${cy - size / 2} L${cx + height / 2},${cy} L${cx - height / 2},${cy + size / 2} Z`
        return `M${cx + height / 2},${cy - size / 2} L${cx - height / 2},${cy} L${cx + height / 2},${cy + size / 2} Z`
      }
      const makePatternTile = (group, index) => {
        const rand = makeRand(group.seed)
        const shapes = Array.from({ length: group.perCell }, () => ({
          cx: rand() * group.cellSize,
          cy: rand() * group.cellSize,
          size: group.sizeRange[0] + rand() * (group.sizeRange[1] - group.sizeRange[0]),
          dir: Math.floor(rand() * 4),
          tier: Math.floor(rand() * group.tiers.length),
        }))
        const tiers = group.tiers.map(() => '')
        for (const shape of shapes) {
          const half = shape.size * 0.6
          const dx = [0]
          const dy = [0]
          if (shape.cx - half < 0) dx.push(group.cellSize)
          if (shape.cx + half > group.cellSize) dx.push(-group.cellSize)
          if (shape.cy - half < 0) dy.push(group.cellSize)
          if (shape.cy + half > group.cellSize) dy.push(-group.cellSize)
          for (const x of dx) {
            for (const y of dy) {
              tiers[shape.tier] += `${triPath(shape.cx + x, shape.cy + y, shape.size, shape.dir)} `
            }
          }
        }
        const paths = tiers
          .map((path, tierIndex) => (path === '' ? '' : `<path d="${path}" fill="#ffffff" fill-opacity="${group.tiers[tierIndex]}" />`))
          .join('')
        return `<svg width="100%" height="100%" xmlns="http://www.w3.org/2000/svg"><defs><pattern id="dsh-sc-tri-${index}" width="${group.cellSize}" height="${group.cellSize}" patternUnits="userSpaceOnUse">${paths}</pattern></defs><rect x="0" y="0" width="100%" height="100%" fill="url(#dsh-sc-tri-${index})" /></svg>`
      }
      const triangleGroups = [
        { seed: 7, cellSize: 480, perCell: 8, sizeRange: [60, 100], tiers: [0.04, 0.07, 0.11] },
        { seed: 23, cellSize: 400, perCell: 7, sizeRange: [40, 68], tiers: [0.05, 0.08, 0.12] },
        { seed: 61, cellSize: 320, perCell: 6, sizeRange: [26, 46], tiers: [0.06, 0.1, 0.15] },
      ]

      // 三角层尺寸改由 CSS 按各自位移动画方向精准单向 inset 裁剪，避免固定 5120x5120 合成纹理
      triangleGroups.forEach((group, index) => {
        triWraps[index].innerHTML = makePatternTile(group, index)
      })
      const viewWidth = Math.max(window.innerWidth || 1400, 1400)
      const viewHeight = Math.max(window.innerHeight || 900, 900)
      const starRand = makeRand(42)
      let stars = ''
      for (let index = 0; index < 36; index += 1) {
        const x = starRand() * viewWidth
        const y = starRand() * viewHeight
        const radius = 0.6 + starRand() * 1.6
        const opacity = 0.15 + starRand() * 0.45
        stars += `<circle cx="${x}" cy="${y}" r="${radius}" fill="#ffffff" fill-opacity="${opacity}" />`
      }
      starWrap.innerHTML = `<svg width="100%" height="100%" viewBox="0 0 ${viewWidth} ${viewHeight}" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">${stars}</svg>`
      glowWrap.innerHTML = '<svg width="100%" height="100%" viewBox="0 0 1000 1000" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg"><defs><radialGradient id="dsh-sc-boot-glow" cx="150" cy="830" r="450" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ffd9c2" stop-opacity="0.35" /><stop offset="1" stop-color="#ffd9c2" stop-opacity="0" /></radialGradient></defs><rect x="0" y="0" width="1000" height="1000" fill="url(#dsh-sc-boot-glow)" /></svg>'

      // Loader group: 180px progress ring with Arona halo -> heart and Complete!
      const loader = make('div', 'dsh-sc-boot-loader')
      const iconGroup = make('div', 'dsh-sc-boot-icon')
      const ring = make('div', 'dsh-sc-boot-ring')
      const ringSvg = makeSvg('svg')
      ringSvg.setAttribute('width', '180')
      ringSvg.setAttribute('height', '180')
      ringSvg.setAttribute('viewBox', '0 0 180 180')
      const track = makeSvg('circle')
      for (const [name, value] of Object.entries({ cx: '90', cy: '90', r: '86.5', 'stroke-width': '7', fill: 'none' })) track.setAttribute(name, value)
      track.setAttribute('class', 'dsh-sc-boot-ring-track')
      const progressGroup = makeSvg('g')
      progressGroup.setAttribute('transform', 'rotate(-90 90 90)')
      const progressCircle = makeSvg('circle')
      for (const [name, value] of Object.entries({ cx: '90', cy: '90', r: '86.5', 'stroke-width': '7', fill: 'none', 'stroke-linecap': 'round' })) progressCircle.setAttribute(name, value)
      progressCircle.setAttribute('class', 'dsh-sc-boot-ring-value')
      const circumference = 2 * Math.PI * 86.5
      progressCircle.setAttribute('stroke-dasharray', String(circumference))
      progressCircle.setAttribute('stroke-dashoffset', String(circumference))
      progressGroup.appendChild(progressCircle)
      ringSvg.append(track, progressGroup)
      const ringContent = make('div', 'dsh-sc-boot-ring-content')
      const arona = make('img', 'dsh-sc-boot-arona')
      arona.src = assetUrl('boot-halo.png')
      arona.alt = ''
      arona.draggable = false
      const percent = make('div', 'dsh-sc-boot-percent')
      percent.textContent = '0%'
      const complete = make('div', 'dsh-sc-boot-complete')
      complete.textContent = 'Complete!'
      ringContent.append(arona, percent, complete)
      ring.append(ringSvg, ringContent)
      iconGroup.appendChild(ring)
      loader.appendChild(iconGroup)

      // Logo group: Schale mark, dual spin rings, glitch subtitles.
      const logo = make('div', 'dsh-sc-boot-logo')
      const logoStack = make('div', 'dsh-sc-boot-logo-stack')
      const spinOuter = make('div', 'dsh-sc-boot-spin dsh-sc-boot-spin-outer')
      const spinInner = make('div', 'dsh-sc-boot-spin dsh-sc-boot-spin-inner')
      const schale = make('img', 'dsh-sc-boot-schale')
      schale.src = assetUrl('brand-schale.png')
      schale.alt = ''
      schale.draggable = false
      logoStack.append(spinOuter, spinInner, schale)
      const subtitles = make('div', 'dsh-sc-boot-subtitles')
      const subtitleOne = make('div', 'dsh-sc-boot-subtitle')
      subtitleOne.textContent = 'WE THIRST FOR IMAGININGS'
      const subtitleTwo = make('div', 'dsh-sc-boot-subtitle')
      subtitleTwo.textContent = 'WE ARE THE KOAN OF JERICHO'
      subtitles.append(subtitleOne, subtitleTwo)
      logo.append(logoStack, subtitles)

      const blackout = make('div', 'dsh-sc-boot-blackout')
      const hint = make('div', 'dsh-sc-boot-hint')
      hint.textContent = 'ESC TO SKIP'
      overlay.append(bgLayer, loader, logo, blackout, hint)
      document.body.appendChild(overlay)

      const preloadHeart = new Image()
      preloadHeart.src = assetUrl('boot-heart.png')

      const setProgress = value => {
        const clamped = Math.max(0, Math.min(100, value))
        progressCircle.setAttribute('stroke-dashoffset', String(circumference * (1 - clamped / 100)))
        percent.textContent = `${Math.round(clamped)}%`
      }

      const glitchCharacters = '/^¬↓♥⊳×∴⧗⌐░▒▓'
      const stopGlitch = () => {
        if (glitchTimer !== null) {
          window.clearInterval(glitchTimer)
          glitchTimer = null
        }
        subtitleOne.textContent = 'WE THIRST FOR IMAGININGS'
        subtitleTwo.textContent = 'WE ARE THE KOAN OF JERICHO'
      }
      const startGlitch = () => {
        if (reducedMotion) return
        const glitch = source => source.split('').map(char => (
          char === ' ' ? char : (Math.random() < 0.08
            ? glitchCharacters[Math.floor(Math.random() * glitchCharacters.length)]
            : char)
        )).join('')
        glitchTimer = window.setInterval(() => {
          subtitleOne.textContent = glitch('WE THIRST FOR IMAGININGS')
          subtitleTwo.textContent = glitch('WE ARE THE KOAN OF JERICHO')
        }, 130)
      }

      const remove = () => {
        for (const handle of intervalHandles) window.clearInterval(handle)
        intervalHandles.clear()
        for (const handle of timerHandles) window.clearTimeout(handle)
        timerHandles.clear()
        stopGlitch()
        window.removeEventListener('keydown', onKey, true)
        overlay.remove()
      }

      const startFadeOut = () => {
        if (exiting) return
        exiting = true
        stopGlitch()
        overlay.classList.add('is-removing')
        later(remove, 340)
      }

      const skip = () => {
        if (cancelled) return
        cancelled = true
        stopGlitch()
        startFadeOut()
      }

      const onKey = event => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        skip()
      }

      const wait = milliseconds => new Promise(resolve => {
        later(resolve, duration(milliseconds))
      })

      const animateValue = (from, to, milliseconds, onUpdate) => new Promise(resolve => {
        const total = duration(milliseconds)
        if (cancelled || total <= 0) {
          onUpdate(to)
          resolve()
          return
        }
        const started = now()
        let handle = null
        const step = () => {
          if (cancelled) {
            if (handle !== null) window.clearInterval(handle)
            resolve()
            return
          }
          const raw = Math.min(1, (now() - started) / total)
          const eased = 1 - (1 - raw) ** 3
          onUpdate(from + (to - from) * eased)
          if (raw >= 1) {
            if (handle !== null) window.clearInterval(handle)
            resolve()
          }
        }
        handle = window.setInterval(step, 16)
        intervalHandles.add(handle)
        step()
      })

      window.addEventListener('keydown', onKey, true)

      const runSequence = async () => {
        await animateValue(0, 1, 280, value => { iconGroup.style.opacity = String(value) })
        await wait(80)
        if (cancelled) return

        animateValue(0, 1, 550, value => { bgLayer.style.opacity = String(value) })
        await animateValue(0, 20, 260, value => { setProgress(value) })
        if (cancelled) return

        await wait(220)
        if (cancelled) return
        await animateValue(20, 100, 220, value => { setProgress(value) })
        if (cancelled) return

        arona.src = assetUrl('boot-heart.png')
        percent.style.display = 'none'
        complete.style.display = 'block'
        await animateValue(0, 1, 200, value => { complete.style.opacity = String(value) })
        await wait(240)
        if (cancelled) return

        await animateValue(1, 0, 260, value => { loader.style.opacity = String(value) })
        await wait(80)
        if (cancelled) return

        startGlitch()
        // 保留 setInterval(16ms) 确保后台/无 rAF 环境按时收尾，同阶段三路过渡合并为单定时器驱动
        await animateValue(0, 1, 360, value => {
          logo.style.opacity = String(value)
          logo.style.transform = `scale(${0.85 + 0.15 * value})`
          subtitles.style.opacity = String(value)
        })
        if (cancelled) return

        await wait(reducedMotion ? 250 : 700)
        if (cancelled) return
        await animateValue(0, 1, 280, value => { blackout.style.opacity = String(value) })
        if (!cancelled) startFadeOut()
      }

      runSequence()

      return remove
    }

    /* ------------------------------------------------------------------ */
    /* Composer / chat decorations                                         */
    /* ------------------------------------------------------------------ */

    /** Current composer model id, used by the assistant-turn header. */
    function currentModelLabel() {
      const model = document.querySelector('[data-composer-card] [data-model-id]')
      const id = model === null ? '' : (model.getAttribute('data-model-id') ?? '').trim()
      if (id !== '') return id.toUpperCase()
      const trigger = document.querySelector('[data-composer-card] [aria-haspopup="menu"][title]')
      const title = trigger === null ? '' : (trigger.getAttribute('title') ?? '').trim()
      const label = title.split('·')[0].trim()
      return label === '' ? 'DSH' : label.toUpperCase()
    }

    /**
     * Add the Antigravity-style assistant header (halo avatar + speaker name +
     * skewed model chip) to each Turn's response row. The row's stable data
     * attributes come from the host chat renderer; the header is real DOM so
     * the halo and the two-line label can be styled independently, and the
     * scan re-adds it after React reconciliation.
     */
    function installMessageAvatars() {
      const settingsStore = activeSettings
      const decorated = new Map()
      let observer = null
      let themeObserver = null
      let timer = null
      let enabled = false

      const personaFor = () => (document.body.hasAttribute('data-ds-dark-theme') ? 'PLANA' : 'ARONA')

      const modelFor = (row, currentModel) => {
        const stored = row.getAttribute('data-dsh-sc-model')
        const missing = stored === null || stored === '' || stored === 'DSH'
        const model = missing ? currentModel : stored
        if (missing && stored !== model) row.setAttribute('data-dsh-sc-model', model)
        return model
      }

      const ensureHeader = (row, currentModel, persona) => {
        let rec = decorated.get(row)
        if (rec === undefined || rec.header.parentNode !== row) {
          let header = null
          for (const child of row.children) {
            if (child.classList !== undefined && child.classList.contains('dsh-sc-turn-head')) {
              header = child
              break
            }
          }
          let nameEl = null
          let modelEl = null
          if (header === null) {
            header = document.createElement('div')
            header.className = 'dsh-sc-turn-head'
            header.setAttribute('aria-hidden', 'true')
            const avatar = document.createElement('span')
            avatar.className = 'dsh-sc-turn-avatar'
            const meta = document.createElement('span')
            meta.className = 'dsh-sc-turn-meta'
            nameEl = document.createElement('span')
            nameEl.className = 'dsh-sc-turn-name'
            modelEl = document.createElement('span')
            modelEl.className = 'dsh-sc-turn-model'
            meta.append(nameEl, modelEl)
            header.append(avatar, meta)
            row.prepend(header)
          } else {
            nameEl = header.querySelector('.dsh-sc-turn-name')
            modelEl = header.querySelector('.dsh-sc-turn-model')
          }
          rec = { header, nameEl, modelEl }
          decorated.set(row, rec)
        }
        const modelText = modelFor(row, currentModel)
        if (rec.nameEl !== null && rec.nameEl.textContent !== persona) rec.nameEl.textContent = persona
        if (rec.modelEl !== null && rec.modelEl.textContent !== modelText) rec.modelEl.textContent = modelText
        return rec.header
      }

      const decorate = (row, currentModel, persona) => {
        if (!row.isConnected) return
        if (row.getAttribute('data-dsh-sc-head') !== '1') row.setAttribute('data-dsh-sc-head', '1')
        ensureHeader(row, currentModel, persona)
      }

      const clearRow = (row) => {
        row.removeAttribute('data-dsh-sc-head')
        row.removeAttribute('data-dsh-sc-model')
        const rec = decorated.get(row)
        if (rec !== undefined) {
          decorated.delete(row)
          if (rec.header.parentNode === row) {
            rec.header.remove()
            return
          }
          rec.header.remove()
        }
        for (const child of row.children) {
          if (child.classList !== undefined && child.classList.contains('dsh-sc-turn-head')) {
            child.remove()
            break
          }
        }
      }

      const clearAll = () => {
        for (const row of [...decorated.keys()]) clearRow(row)
        decorated.clear()
      }

      const syncLabels = () => {
        const currentModel = currentModelLabel()
        const persona = personaFor()
        for (const row of [...decorated.keys()]) {
          if (!row.isConnected) {
            clearRow(row)
            continue
          }
          ensureHeader(row, currentModel, persona)
        }
      }

      const scan = () => {
        timer = null
        if (!enabled) return
        const currentModel = currentModelLabel()
        const persona = personaFor()
        const seen = new Map()
        for (const row of document.querySelectorAll('[data-chat-group-part="response"]')) {
          if (!row.isConnected) continue
          const kind = row.getAttribute('data-chat-flow-kind')
          if (kind !== null && kind !== 'assistant-step') continue
          const root = row.closest('[data-chat-flow]') ?? document.body
          let turns = seen.get(root)
          if (turns === undefined) {
            turns = new Set()
            seen.set(root, turns)
          }
          const turn = row.getAttribute('data-chat-turn') ?? row.getAttribute('data-chat-node-key') ?? ''
          if (turns.has(turn)) {
            clearRow(row)
            continue
          }
          turns.add(turn)
          decorate(row, currentModel, persona)
        }
        for (const row of [...decorated.keys()]) {
          if (!row.isConnected || row.getAttribute('data-chat-group-part') !== 'response') clearRow(row)
        }
      }

      const schedule = () => {
        if (timer !== null || !enabled) return
        timer = window.setTimeout(scan, 90)
      }

      const onMutations = (mutations) => {
        if (!enabled || timer !== null) return
        // O(1) 流式输出过滤：跳过纯文本与代码块变更，非叶子增删均保留回答行查询以防会话切换泄漏
        let needScan = false
        for (let i = 0; i < mutations.length; i += 1) {
          const m = mutations[i]
          const targetEl = m.target && m.target.nodeType === 1 ? m.target : null
          if (targetEl && targetEl.closest('.dsh-sc-turn-head, pre, code')) continue
          const added = m.addedNodes
          if (added && added.length > 0) {
            for (let j = 0; j < added.length; j += 1) {
              const n = added[j]
              if (!n || n.nodeType !== 1) continue
              if (n.classList && n.classList.contains('dsh-sc-turn-head')) continue
              if (n.getAttribute('data-chat-group-part') === 'response'
                || (n.firstElementChild !== null && n.querySelector('[data-chat-group-part="response"]') !== null)) {
                needScan = true
                break
              }
            }
          }
          if (!needScan && m.removedNodes && m.removedNodes.length > 0) {
            for (let j = 0; j < m.removedNodes.length; j += 1) {
              const n = m.removedNodes[j]
              if (!n || n.nodeType !== 1) continue
              if ((n.classList && n.classList.contains('dsh-sc-turn-head'))
                || n.getAttribute('data-chat-group-part') === 'response'
                || (n.firstElementChild !== null && n.querySelector('[data-chat-group-part="response"]') !== null)) {
                needScan = true
                break
              }
            }
          }
          if (needScan) break
        }
        if (needScan) schedule()
      }

      const connect = () => {
        if (observer !== null) return
        observer = new MutationObserver(onMutations)
        observer.observe(document.body, { childList: true, subtree: true })
        themeObserver = new MutationObserver(() => {
          syncLabels()
          schedule()
        })
        themeObserver.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] })
      }

      const disconnect = () => {
        if (observer !== null) {
          observer.disconnect()
          observer = null
        }
        if (themeObserver !== null) {
          themeObserver.disconnect()
          themeObserver = null
        }
        if (timer !== null) {
          window.clearTimeout(timer)
          timer = null
        }
      }

      const applyEnabled = (next) => {
        if (next === enabled) return
        enabled = next
        if (enabled) {
          connect()
          scan()
        } else {
          disconnect()
          clearAll()
        }
      }

      const unsubscribe = settingsStore.subscribe(() => {
        applyEnabled(settingsStore.getSnapshot().showMessageAvatars)
      })
      applyEnabled(settingsStore.getSnapshot().showMessageAvatars)

      return () => {
        unsubscribe()
        disconnect()
        clearAll()
      }
    }

    /* Crayon stickers for menus and dialogs. The assets are the same crayon
     * decorations used by the Antigravity skin; the host is a portalled menu or
     * dialog, so every decoration is removed as soon as its surface closes. */
    const MENU_CRAYON_STICKERS = [
      'crayon-cat-wink.png',
      'crayon-cat-smile.png',
      'crayon-cat-happy.png',
      'crayon-cat-love.png',
      'crayon-cat-sleep.png',
      'crayon-chick-notes.png',
      'crayon-cherry-cone.png',
    ]

    function crayonHash(value) {
      let hash = 5381
      for (let index = 0; index < value.length; index += 1) {
        hash = ((hash << 5) + hash + value.charCodeAt(index)) >>> 0
      }
      return hash
    }

    function menuSurfaceIsClosed(node) {
      if (node.getAttribute('data-state') === 'closed' || node.hasAttribute('hidden')
        || node.getAttribute('aria-hidden') === 'true' || node.hasAttribute('data-closed')) return true
      if (typeof window.getComputedStyle !== 'function') return false
      const style = window.getComputedStyle(node)
      return style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) <= 0.02
    }

    function installMenuDecorations() {
      const settingsStore = activeSettings
      const MENU_ROLE_SELECTOR = '[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [data-menu-material]'
      const decorated = new Map()
      let observer = null
      let timer = null
      let enabled = false

      const hasMenuRole = (node) =>
        typeof node.matches === 'function'
        && (node.matches(MENU_ROLE_SELECTOR)
          || (node.firstElementChild !== null && node.querySelector(MENU_ROLE_SELECTOR) !== null))

      const clearHost = (host) => {
        const record = decorated.get(host)
        if (record === undefined) return
        record.layer.remove()
        if (record.previousPosition === '') host.style.removeProperty('position')
        else host.style.position = record.previousPosition
        host.removeAttribute('data-dsh-sc-crayon-host')
        decorated.delete(host)
      }

      const clearAll = () => {
        for (const host of [...decorated.keys()]) clearHost(host)
      }

      const decorate = (host, large) => {
        if (!host.isConnected) return
        if (host.closest('[data-shortcut-modal="settings"]') !== null) {
          clearHost(host)
          return
        }
        if (host.parentElement !== null && host.parentElement.closest('[data-dsh-sc-crayon-host]') !== null) {
          clearHost(host)
          return
        }
        if (menuSurfaceIsClosed(host)) {
          clearHost(host)
          return
        }
        const rect = host.getBoundingClientRect()
        if (rect.width < (large ? 240 : 140) || rect.height < (large ? 130 : 56)) {
          clearHost(host)
          return
        }
        if (large && rect.width >= (window.innerWidth || 1280) * 0.9
          && rect.height >= (window.innerHeight || 800) * 0.85) {
          clearHost(host)
          return
        }
        const existing = decorated.get(host)
        if (existing !== undefined && existing.layer.parentNode === host) return
        if (host.hasAttribute('data-dsh-sc-crayon-host')) clearHost(host)
        const style = window.getComputedStyle(host)
        if (style.position === 'static') host.style.position = 'relative'
        const previousPosition = style.position === 'static' ? '' : host.style.position
        const seed = `${host.getAttribute('aria-label') ?? ''}|${(host.textContent ?? '').slice(0, 160)}`
        const hash = crayonHash(seed === '|' ? 'shittim' : seed)
        const layer = document.createElement('div')
        layer.className = 'dsh-sc-menu-crayon'
        layer.setAttribute('aria-hidden', 'true')
        layer.setAttribute('data-scale', large ? 'large' : 'small')
        layer.style.right = large ? 'auto' : '8px'
        layer.style.left = large ? '12px' : 'auto'
        layer.style.bottom = large ? '10px' : '6px'
        layer.style.transform = `rotate(${(hash % 7) - 3}deg)`
        const image = document.createElement('img')
        image.alt = ''
        image.draggable = false
        image.src = assetUrl(MENU_CRAYON_STICKERS[hash % MENU_CRAYON_STICKERS.length])
        layer.appendChild(image)
        host.appendChild(layer)
        host.setAttribute('data-dsh-sc-crayon-host', '')
        decorated.set(host, { layer, previousPosition })
      }

      const isCandidate = (node) => {
        if (node.nodeType !== 1) return false
        if (node.matches('[role="tooltip"]')) return false
        const isMenu = node.matches('[role="menu"], [role="listbox"], [data-menu-material]')
        const isDialog = node.matches('[role="dialog"], [role="alertdialog"]')
        if (!isMenu && !isDialog && node.querySelector('[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"]') !== null) {
          return false
        }
        if (!isMenu && !isDialog) return false
        if (isMenu && node.querySelector('[role="menuitem"], [role="option"], [role="menuitemradio"], [role="menuitemcheckbox"], button, a, input') === null) {
          return false
        }
        return true
      }

      const scan = () => {
        timer = null
        if (!enabled) return
        const current = new Set()
        for (const node of document.querySelectorAll(MENU_ROLE_SELECTOR)) {
          if (!isCandidate(node)) continue
          const large = node.matches('[role="dialog"], [role="alertdialog"]')
          const before = decorated.size
          decorate(node, large)
          if (decorated.size !== before || node.hasAttribute('data-dsh-sc-crayon-host')) current.add(node)
        }
        for (const host of [...decorated.keys()]) {
          if (!host.isConnected || !current.has(host)) clearHost(host)
        }
      }

      const schedule = () => {
        if (timer !== null || !enabled) return
        timer = window.setTimeout(scan, 80)
      }

      const onMutations = (mutations) => {
        if (!enabled || timer !== null) return
        // 跳过流式代码块与自注入贴纸节点，覆盖菜单显隐、内部子项增删撑大/清空与宿主卸载全路径
        let needScan = false
        let checkedDecorated = false
        for (let i = 0; i < mutations.length; i += 1) {
          const m = mutations[i]
          const targetEl = m.target && m.target.nodeType === 1 ? m.target : null
          if (targetEl !== null && targetEl.closest('.dsh-sc-menu-crayon, pre, code') !== null) continue
          if (m.type === 'attributes') {
            if (decorated.size > 0
              || (targetEl !== null && (targetEl.closest(MENU_ROLE_SELECTOR) !== null
                || (targetEl.firstElementChild !== null && targetEl.querySelector(MENU_ROLE_SELECTOR) !== null)))) {
              needScan = true
              break
            }
            continue
          }
          const added = m.addedNodes
          if (added && added.length > 0) {
            const insideMenu = targetEl !== null && targetEl.closest(MENU_ROLE_SELECTOR) !== null
            for (let j = 0; j < added.length; j += 1) {
              const n = added[j]
              if (!n || n.nodeType !== 1) continue
              if (n.classList && n.classList.contains('dsh-sc-menu-crayon')) continue
              if (insideMenu || hasMenuRole(n)) {
                needScan = true
                break
              }
            }
          }
          if (!needScan && decorated.size > 0 && m.removedNodes && m.removedNodes.length > 0) {
            if (targetEl !== null && targetEl.closest('[data-dsh-sc-crayon-host]') !== null) {
              needScan = true
            } else if (!checkedDecorated) {
              checkedDecorated = true
              for (const [host, rec] of decorated) {
                if (!host.isConnected || rec.layer.parentNode !== host) {
                  needScan = true
                  break
                }
              }
            }
          }
          if (needScan) break
        }
        if (needScan) schedule()
      }

      const connect = () => {
        if (observer !== null) return
        observer = new MutationObserver(onMutations)
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['data-state', 'aria-expanded', 'hidden', 'data-closed'],
        })
      }

      const disconnect = () => {
        if (observer !== null) {
          observer.disconnect()
          observer = null
        }
        if (timer !== null) {
          window.clearTimeout(timer)
          timer = null
        }
      }

      const applyEnabled = (next) => {
        if (next === enabled) return
        enabled = next
        if (enabled) {
          connect()
          scan()
        } else {
          disconnect()
          clearAll()
        }
      }

      const unsubscribe = settingsStore.subscribe(() => {
        applyEnabled(settingsStore.getSnapshot().showMenuDecorations)
      })
      applyEnabled(settingsStore.getSnapshot().showMenuDecorations)

      return () => {
        unsubscribe()
        disconnect()
        clearAll()
      }
    }

    function SettingsIcon(props) {
      const size = isObject(props) && Number.isFinite(Number(props.size)) ? Number(props.size) : 18
      const active = isObject(props) && props.active === true
      return h('svg', {
        className: 'dsh-sc-settings-icon',
        'data-active': active ? 'true' : 'false',
        width: size,
        height: size,
        viewBox: '0 0 36 36',
        'aria-hidden': 'true',
        focusable: 'false',
      },
        h('ellipse', { cx: 18, cy: 8, rx: 7, ry: 2.4, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6 }),
        h('rect', { x: 9, y: 13, width: 18, height: 14, rx: 3, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8 }),
        h('path', { d: 'M9 18h18M18 18v9', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6 }),
        h('circle', { cx: 18, cy: 21.5, r: 1.4, fill: 'currentColor' }))
    }

    function card(title, hint, ...children) {
      return h('section', { className: 'dsh-sc-card' },
        h('div', { className: 'dsh-sc-card-head' },
          h('div', { className: 'dsh-sc-card-title' }, title),
          hint ? h('div', { className: 'dsh-sc-card-hint' }, hint) : null),
        ...children)
    }

    function row(label, description, ...controls) {
      return h('div', { className: 'dsh-sc-row' },
        h('div', { className: 'dsh-sc-row-text' },
          h('div', { className: 'dsh-sc-row-label' }, label),
          description ? h('div', { className: 'dsh-sc-row-desc' }, description) : null),
        h('div', { className: 'dsh-sc-row-control' }, ...controls))
    }

    function switchControl(label, checked, onChange, disabled) {
      return h('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': checked ? 'true' : 'false',
        'aria-label': label,
        className: 'dsh-sc-switch',
        disabled: disabled === true,
        onClick: () => onChange(!checked),
      }, h('span', { className: 'dsh-sc-switch-thumb' }))
    }

    function segmentedControl(label, options, value, onChange, disabled) {
      return h('div', { className: 'dsh-sc-seg', role: 'group', 'aria-label': label },
        options.map((option) => h('button', {
          key: option.value,
          type: 'button',
          className: 'dsh-sc-seg-btn',
          'aria-pressed': value === option.value ? 'true' : 'false',
          disabled: disabled === true,
          onClick: () => onChange(option.value),
        }, option.label)))
    }

    function warnTriangleIcon() {
      return h('svg', {
        className: 'dsh-sc-warn-icon',
        viewBox: '0 0 16 16',
        fill: 'none',
        'aria-hidden': 'true',
      },
      h('path', { d: 'M8 1.6L14.8 13.8H1.2L8 1.6Z', stroke: 'currentColor', strokeWidth: '1.45', strokeLinejoin: 'round' }),
      h('path', { d: 'M8 5.6V9.3', stroke: 'currentColor', strokeWidth: '1.5', strokeLinecap: 'round' }),
      h('circle', { cx: '8', cy: '11.7', r: '0.85', fill: 'currentColor' }))
    }

    function rangeControl(label, value, min, max, step, format, onChange, disabled) {
      return [
        h('input', {
          key: 'range',
          type: 'range',
          className: 'dsh-sc-range',
          min,
          max,
          step,
          value,
          'aria-label': label,
          'aria-valuetext': format(value),
          disabled: disabled === true,
          onChange: (event) => onChange(Number(event.target.value)),
        }),
        h('span', { key: 'value', className: 'dsh-sc-value' }, format(value)),
      ]
    }

    function SettingsSection() {
      useLocaleTick()
      const settings = useSettings()
      const runtime = useRuntime()
      const store = activeSettings
      const [resetNotice, setResetNotice] = React.useState(false)
      const fxDisabled = !settings.cursorFxEnabled
      const trailDisabled = fxDisabled || !settings.cursorFxTrailEnabled

      React.useEffect(() => {
        if (!resetNotice) return undefined
        const timer = window.setTimeout(() => setResetNotice(false), 2200)
        return () => window.clearTimeout(timer)
      }, [resetNotice])

      const set = (key) => (value) => {
        if (store !== null) store.set(key, value)
      }

      const fxStatus = runtime.fx === 'ready'
        ? t('status.fx.ready')
        : runtime.fx === 'loading'
          ? t('status.fx.loading')
          : runtime.fx === 'disabled'
            ? t('status.fx.disabled')
            : runtime.fx === 'error'
              ? t('status.fx.error')
              : ''

      return h('div', { className: 'dsh-sc-settings' },
        h('div', { className: 'dsh-sc-intro' }, t('section.hint')),
        runtime.style === 'error' ? h('div', { className: 'dsh-sc-warning' }, t('warning.styleFailed')) : null,
        runtime.storage === 'error' ? h('div', { className: 'dsh-sc-warning' }, t('warning.storage')) : null,
        card(t('appearance.title'), t('appearance.hint'),
          row(t('background.mode'), t('background.modeHint'), segmentedControl(t('background.mode'), [
            { value: 'auto', label: t('background.auto') },
            { value: 'day', label: t('background.day') },
            { value: 'night', label: t('background.night') },
            { value: 'off', label: t('background.off') },
          ], settings.backgroundMode, set('backgroundMode'))),
          row(t('background.opacity'), null, ...rangeControl(
            t('background.opacity'), settings.backgroundOpacity, 0.05, 1, 0.01,
            (value) => `${Math.round(value * 100)}%`, set('backgroundOpacity'),
          )),
          row(t('ui.opacity'), null, ...rangeControl(
            t('ui.opacity'), settings.uiPanelOpacity, 0.5, 1, 0.01,
            (value) => `${Math.round(value * 100)}%`, set('uiPanelOpacity'),
          )),
          row(t('glass.level'), null, segmentedControl(t('glass.level'), [
            { value: 'standard', label: t('glass.standard') },
            { value: 'lite', label: t('glass.lite') },
          ], settings.glassLevel, set('glassLevel')))),
        card(t('boot.title'), t('boot.hint'),
          row(t('boot.enabled'), null, switchControl(
            t('boot.enabled'), settings.bootEnabled, set('bootEnabled'),
          ))),
        card(t('decor.title'), t('decor.hint'),
          row(t('decor.theme'), null, switchControl(
            t('decor.theme'), settings.showThemeDecorations, set('showThemeDecorations'),
          )),
          row(t('decor.composer'), null, switchControl(
            t('decor.composer'), settings.showComposerDoodles, set('showComposerDoodles'),
          )),
          row(t('decor.avatars'), t('decor.avatarsHint'), switchControl(
            t('decor.avatars'), settings.showMessageAvatars, set('showMessageAvatars'),
          )),
          row(t('decor.menus'), t('decor.menusHint'), switchControl(
            t('decor.menus'), settings.showMenuDecorations, set('showMenuDecorations'),
          )),
          h('div', { className: 'dsh-sc-perf-block' },
            h('div', { className: 'dsh-sc-row-text' },
              h('div', { className: 'dsh-sc-row-label' }, t('sidebar.anim')),
              settings.sidebarAnimation === 'unleashed'
                ? h('div', { className: 'dsh-sc-row-desc dsh-sc-warn-desc' },
                  warnTriangleIcon(),
                  h('span', null, t('sidebar.animHint.unleashed')))
                : h('div', { className: 'dsh-sc-row-desc' }, t('sidebar.animHint.' + settings.sidebarAnimation))),
            h('div', { className: 'dsh-sc-perf-grid', role: 'group', 'aria-label': t('sidebar.anim') },
              [
                { value: 'off', label: t('sidebar.off') },
                { value: 'lite', label: t('sidebar.lite') },
                { value: 'smart', label: t('sidebar.smart') },
                { value: 'full', label: t('sidebar.full') },
              ].map((option) => h('button', {
                key: option.value,
                type: 'button',
                className: 'dsh-sc-seg-btn',
                'aria-pressed': settings.sidebarAnimation === option.value ? 'true' : 'false',
                onClick: () => set('sidebarAnimation')(option.value),
              }, option.label)),
              h('button', {
                key: 'unleashed',
                type: 'button',
                className: 'dsh-sc-seg-btn dsh-sc-seg-btn-unleashed',
                'aria-pressed': settings.sidebarAnimation === 'unleashed' ? 'true' : 'false',
                onClick: () => set('sidebarAnimation')('unleashed'),
              }, warnTriangleIcon(), h('span', null, t('sidebar.unleashed')))))),
        card(t('cursor.title'), fxStatus ? `${t('cursor.hint')} ${fxStatus}` : t('cursor.hint'),
          row(t('cursor.enabled'), null, switchControl(
            t('cursor.enabled'), settings.cursorFxEnabled, set('cursorFxEnabled'),
          )),
          row(t('cursor.click'), null, switchControl(
            t('cursor.click'), settings.cursorFxClickEnabled, set('cursorFxClickEnabled'), fxDisabled,
          )),
          row(t('cursor.trail'), null, switchControl(
            t('cursor.trail'), settings.cursorFxTrailEnabled, set('cursorFxTrailEnabled'), fxDisabled,
          )),
          row(t('cursor.trailAlways'), null, switchControl(
            t('cursor.trailAlways'), settings.cursorFxTrailAlways, set('cursorFxTrailAlways'), trailDisabled,
          )),
          row(t('cursor.colorMode'), null, segmentedControl(t('cursor.colorMode'), [
            { value: 'auto', label: t('cursor.auto') },
            { value: 'arona', label: t('cursor.arona') },
            { value: 'plana', label: t('cursor.plana') },
            { value: 'custom', label: t('cursor.custom') },
          ], settings.cursorFxColorMode, set('cursorFxColorMode'), fxDisabled)),
          settings.cursorFxColorMode === 'custom'
            ? row(t('cursor.color'), null, h('input', {
              type: 'color',
              className: 'dsh-sc-color',
              value: settings.cursorFxCustomColor,
              'aria-label': t('cursor.color'),
              disabled: fxDisabled,
              onChange: (event) => set('cursorFxCustomColor')(event.target.value),
            }))
            : null,
          row(t('cursor.scale'), null, ...rangeControl(
            t('cursor.scale'), settings.cursorFxScale, 0.5, 1.8, 0.05,
            (value) => `${value.toFixed(2)}×`, set('cursorFxScale'), fxDisabled,
          )),
          row(t('cursor.opacity'), null, ...rangeControl(
            t('cursor.opacity'), settings.cursorFxOpacity, 0.2, 1, 0.05,
            (value) => `${Math.round(value * 100)}%`, set('cursorFxOpacity'), fxDisabled,
          ))),
        h('div', { className: 'dsh-sc-footer' },
          h('div', { className: 'dsh-sc-footnote' },
            resetNotice ? h('span', { className: 'dsh-sc-reset-note' }, t('reset.done')) : t('footnote'),
            h('span', { className: 'dsh-sc-version' }, `v${VERSION} · ${t('status.style.' + runtime.style)}`)),
          h('button', {
            type: 'button',
            className: 'dsh-sc-reset',
            disabled: store === null,
            onClick: () => {
              if (store === null) return
              store.reset()
              setResetNotice(true)
            },
          }, t('reset'))))
    }

    /* ------------------------------------------------------------------ */
    /* Body state                                                          */
    /* ------------------------------------------------------------------ */

    let previousBodyAttributes = null
    let previousBodyProperties = null
    let lastStaticAssetKey = ''
    let lastBackdropKey = ''

    function captureBodyState() {
      if (typeof document === 'undefined' || document.body === null) return
      lastStaticAssetKey = ''
      lastBackdropKey = ''
      previousBodyAttributes = new Map(BODY_ATTRIBUTES.map((name) => [name, document.body.getAttribute(name)]))
      previousBodyProperties = new Map(BODY_PROPERTIES.map((name) => [name, document.body.style.getPropertyValue(name)]))
    }

    function applyBodyState(settings) {
      if (typeof document === 'undefined' || document.body === null) return
      const body = document.body
      const isUnleashed = settings.sidebarAnimation === 'unleashed'
      const autoLiteGlass = !isUnleashed && settings.uiPanelOpacity >= 0.95

      if (!body.hasAttribute(ROOT_ATTR)) body.setAttribute(ROOT_ATTR, '')
      if (body.getAttribute('data-shittim-bg') !== settings.backgroundMode) {
        body.setAttribute('data-shittim-bg', settings.backgroundMode)
      }
      if (body.getAttribute('data-shittim-glass') !== settings.glassLevel) {
        body.setAttribute('data-shittim-glass', settings.glassLevel)
      }
      body.toggleAttribute('data-shittim-glass-auto-lite', autoLiteGlass)
      if (body.getAttribute('data-shittim-sidebar-anim') !== settings.sidebarAnimation) {
        body.setAttribute('data-shittim-sidebar-anim', settings.sidebarAnimation)
      }
      body.toggleAttribute('data-shittim-decor-off', !settings.showThemeDecorations)
      body.toggleAttribute('data-shittim-doodles-off', !settings.showComposerDoodles)

      const nextAlphaStr = String(settings.uiPanelOpacity)
      if (body.style.getPropertyValue('--shittim-chrome-alpha') !== nextAlphaStr) {
        body.style.setProperty('--shittim-chrome-alpha', nextAlphaStr)
      }

      const isDark = body.hasAttribute('data-ds-dark-theme')
      const assetKey = isDark ? 'dark' : 'light'
      if (lastStaticAssetKey !== assetKey) {
        lastStaticAssetKey = assetKey
        body.style.setProperty('--shittim-brand-art', `url("${assetUrl('brand-schale.png')}")`)
        for (const [property, file] of [
          ['--shittim-cat-wink', 'crayon-cat-wink.png'],
          ['--shittim-cat-happy', 'crayon-cat-happy.png'],
          ['--shittim-cat-love', 'crayon-cat-love.png'],
          ['--shittim-cat-sleep', 'crayon-cat-sleep.png'],
        ]) body.style.setProperty(property, `url("${assetUrl(file)}")`)
        body.style.setProperty('--shittim-avatar-art', `url("${assetUrl(isDark ? 'avatar-plana.png' : 'avatar-arona.png')}")`)
        body.style.setProperty('--shittim-new-session-art', `url("${assetUrl(isDark ? 'new-session-night.png' : 'new-session-day.png')}")`)
      }

      const nextBackdropKey = `${settings.backgroundMode}|${settings.backgroundOpacity}|${assetKey}`
      if (lastBackdropKey !== nextBackdropKey) {
        lastBackdropKey = nextBackdropKey
        const useNightArt = settings.backgroundMode === 'night'
          || (settings.backgroundMode === 'auto' && isDark)
        const art = settings.backgroundMode === 'off'
          ? null
          : assetUrl(useNightArt ? 'bg-room-night.jpg' : 'bg-room-day.jpg')
        const artVisibility = Math.max(0, Math.min(1, (settings.backgroundOpacity - 0.05) / 0.95))
        const veilAlpha = Math.round(Math.max(0, Math.min(1, 1 - artVisibility)) * 100) / 100
        const veil = isDark
          ? `linear-gradient(rgba(13, 16, 38, ${veilAlpha}), rgba(13, 16, 38, ${veilAlpha}))`
          : `linear-gradient(rgba(240, 248, 255, ${veilAlpha}), rgba(240, 248, 255, ${veilAlpha}))`
        const scrimStrength = Math.round(artVisibility * 100) / 100
        const scrim = isDark
          ? `linear-gradient(180deg, rgba(6, 8, 22, ${0.25 * scrimStrength}), rgba(10, 12, 30, ${0.15 * scrimStrength}))`
          : `linear-gradient(180deg, rgba(238, 247, 255, ${0.08 * scrimStrength}), rgba(255, 255, 255, ${0.18 * scrimStrength}))`
        const layers = [veil, scrim]
        if (art !== null) layers.push(`url("${art}")`)
        body.style.setProperty('background-image', layers.join(', '))
        body.style.setProperty('background-size', 'cover')
        body.style.setProperty('background-attachment', 'fixed')
        body.style.setProperty('background-position', 'center')
        body.style.setProperty('background-repeat', 'no-repeat')
      }
    }

    function installAnimSleepController() {
      const settingsStore = activeSettings
      if (settingsStore === null || typeof document === 'undefined' || document.body === null) return undefined
      const IDLE_SLEEP_MS = 5000
      const ACTIVITY_THROTTLE_MS = 500
      let mode = settingsStore.getSnapshot().sidebarAnimation
      let isHidden = Boolean(document.hidden)
      let isFocused = typeof document.hasFocus === 'function' ? Boolean(document.hasFocus()) : true
      let isIdle = false
      let sleeping = null
      let idleTimer = null
      let lastActivityAt = 0

      const clearIdleTimer = () => {
        if (idleTimer !== null) {
          window.clearTimeout(idleTimer)
          idleTimer = null
        }
      }

      const computeSleeping = () => {
        if (mode === 'unleashed') return false
        if (isHidden || mode === 'off' || !isFocused) return true
        if (mode === 'smart' && isIdle) return true
        return false
      }

      const syncAttr = () => {
        const next = computeSleeping()
        if (next === sleeping) return
        sleeping = next
        if (document.body !== null) {
          document.body.toggleAttribute('data-shittim-anim-sleep', next)
        }
      }

      const armIdleTimer = () => {
        clearIdleTimer()
        if (mode !== 'smart' || isHidden || !isFocused) return
        idleTimer = window.setTimeout(() => {
          idleTimer = null
          if (mode === 'smart' && !isHidden && isFocused) {
            isIdle = true
            syncAttr()
          }
        }, IDLE_SLEEP_MS)
      }

      const onVisibility = () => {
        isHidden = Boolean(document.hidden)
        if (isHidden) {
          clearIdleTimer()
        } else if (isFocused) {
          isIdle = false
          armIdleTimer()
        }
        syncAttr()
      }

      const onBlur = () => {
        isFocused = false
        clearIdleTimer()
        syncAttr()
      }

      const onFocus = () => {
        isFocused = true
        isIdle = false
        lastActivityAt = Date.now()
        syncAttr()
        armIdleTimer()
      }

      const onActivity = () => {
        if (mode !== 'smart' || isHidden) return
        if (!isFocused) {
          if (typeof document.hasFocus === 'function' && document.hasFocus()) {
            isFocused = true
          } else {
            return
          }
        }
        const now = Date.now()
        if (isIdle) {
          isIdle = false
          lastActivityAt = now
          syncAttr()
          armIdleTimer()
          return
        }
        if (now - lastActivityAt < ACTIVITY_THROTTLE_MS) return
        lastActivityAt = now
        armIdleTimer()
      }

      const syncMode = () => {
        const nextMode = settingsStore.getSnapshot().sidebarAnimation
        const changed = nextMode !== mode
        mode = nextMode
        if (mode === 'smart') {
          if (!isHidden && isFocused) {
            if (changed || (!isIdle && idleTimer === null)) {
              isIdle = false
              lastActivityAt = Date.now()
              armIdleTimer()
            }
          } else {
            clearIdleTimer()
          }
        } else {
          clearIdleTimer()
          isIdle = false
        }
        syncAttr()
      }

      const unsubscribe = settingsStore.subscribe(syncMode)
      const activityOpts = { capture: true, passive: true }
      document.addEventListener('visibilitychange', onVisibility)
      window.addEventListener('blur', onBlur)
      window.addEventListener('focus', onFocus)
      document.addEventListener('pointermove', onActivity, activityOpts)
      document.addEventListener('pointerdown', onActivity, activityOpts)
      document.addEventListener('wheel', onActivity, activityOpts)
      document.addEventListener('keydown', onActivity, activityOpts)
      syncMode()

      return () => {
        clearIdleTimer()
        unsubscribe()
        document.removeEventListener('visibilitychange', onVisibility)
        window.removeEventListener('blur', onBlur)
        window.removeEventListener('focus', onFocus)
        document.removeEventListener('pointermove', onActivity, activityOpts)
        document.removeEventListener('pointerdown', onActivity, activityOpts)
        document.removeEventListener('wheel', onActivity, activityOpts)
        document.removeEventListener('keydown', onActivity, activityOpts)
        if (document.body !== null) {
          document.body.removeAttribute('data-shittim-anim-sleep')
        }
      }
    }

    function restoreBodyState() {
      if (typeof document === 'undefined' || document.body === null) return
      const body = document.body
      if (previousBodyAttributes !== null) {
        for (const [name, value] of previousBodyAttributes) {
          if (value === null) body.removeAttribute(name)
          else body.setAttribute(name, value)
        }
      } else {
        for (const name of BODY_ATTRIBUTES) body.removeAttribute(name)
      }
      if (previousBodyProperties !== null) {
        for (const [name, value] of previousBodyProperties) {
          if (value === '') body.style.removeProperty(name)
          else body.style.setProperty(name, value)
        }
      } else {
        for (const name of BODY_PROPERTIES) body.style.removeProperty(name)
      }
    }

    /* ------------------------------------------------------------------ */
    /* Cursor FX                                                           */
    /* ------------------------------------------------------------------ */

    function getFxRoot() {
      const controller = window.__shittimCursorFx
      if (controller === null || typeof controller !== 'object' || typeof controller.getInstance !== 'function') return null
      let instance = null
      try {
        instance = controller.getInstance()
      } catch {
        return null
      }
      const root = instance === null || typeof instance !== 'object' ? null : instance.overlayRoot
      return root !== null && root !== undefined && root.isConnected === true ? root : null
    }

    function buildFxPayload(settings) {
      return {
        enabled: true,
        clickEnabled: settings.cursorFxClickEnabled,
        trailEnabled: settings.cursorFxTrailEnabled,
        trailAlways: settings.cursorFxTrailAlways,
        colorMode: settings.cursorFxColorMode,
        customColor: settings.cursorFxCustomColor,
        scale: settings.cursorFxScale,
        opacity: settings.cursorFxOpacity,
        isNight: document.body.hasAttribute('data-ds-dark-theme'),
        lazy: true,
        zIndex: Number(FX_Z_INDEX),
      }
    }

    function installCursorFx() {
      const settingsStore = activeSettings
      const runtime = activeRuntime
      let script = null
      let loaded = false
      let destroyed = false
      let idleHandle = null
      let idleUsesCallback = false
      let applyTimer = null
      let clampTimer = null
      let clampAttempts = 0
      let pointerCheckTimer = null
      let clampedRoot = null

      const unsubscribe = settingsStore.subscribe(() => {
        if (destroyed) return
        const settings = settingsStore.getSnapshot()
        if (!settings.cursorFxEnabled) {
          cancelIdleLoad()
          stopClamp()
          if (typeof window.__shittimCursorFx === 'object' && window.__shittimCursorFx !== null) {
            try {
              window.__shittimCursorFx.apply({ enabled: false })
            } catch (error) {
              console.warn('[ShittimChest] failed to disable cursor effects:', error)
            }
          }
          runtime.update({ fx: 'disabled' })
          return
        }
        if (!loaded) {
          scheduleIdleLoad()
          return
        }
        scheduleApply()
      })

      const darkObserver = new MutationObserver(() => {
        if (!destroyed && loaded) scheduleApply(0)
      })
      darkObserver.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] })

      function cancelIdleLoad() {
        if (idleHandle === null) return
        if (idleUsesCallback && typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idleHandle)
        else window.clearTimeout(idleHandle)
        idleHandle = null
      }

      function scheduleIdleLoad() {
        if (destroyed || loaded || idleHandle !== null) return
        if (!settingsStore.getSnapshot().cursorFxEnabled) {
          runtime.update({ fx: 'disabled' })
          return
        }
        const start = () => {
          idleHandle = null
          loadScript()
        }
        if (typeof window.requestIdleCallback === 'function') {
          idleUsesCallback = true
          idleHandle = window.requestIdleCallback(start, { timeout: 2500 })
        } else {
          idleUsesCallback = false
          idleHandle = window.setTimeout(start, 1200)
        }
      }

      function loadScript() {
        if (destroyed || loaded) return
        if (!settingsStore.getSnapshot().cursorFxEnabled) {
          runtime.update({ fx: 'disabled' })
          return
        }
        loaded = true
        runtime.update({ fx: 'loading' })
        const element = document.createElement('script')
        element.src = assetUrl('cursor-fx.js')
        element.async = true
        element.setAttribute(FX_SCRIPT_ATTR, '')
        element.addEventListener('load', () => {
          if (destroyed) return
          if (!settingsStore.getSnapshot().cursorFxEnabled) {
            runtime.update({ fx: 'disabled' })
            return
          }
          runtime.update({ fx: 'ready' })
          applyNow()
          armClamp()
        }, { once: true })
        element.addEventListener('error', () => {
          if (destroyed) return
          loaded = false
          script = null
          element.remove()
          runtime.update({ fx: 'error' })
          console.warn('[ShittimChest] cursor FX runtime failed to load')
        }, { once: true })
        script = element
        document.head.appendChild(element)
      }

      function scheduleApply(delay = 150) {
        if (destroyed) return
        if (applyTimer !== null) window.clearTimeout(applyTimer)
        applyTimer = window.setTimeout(() => {
          applyTimer = null
          applyNow()
        }, delay)
      }

      function applyNow() {
        if (destroyed) return
        const settings = settingsStore.getSnapshot()
        if (!settings.cursorFxEnabled) return
        const controller = window.__shittimCursorFx
        if (controller === null || typeof controller !== 'object' || typeof controller.apply !== 'function') return
        try {
          controller.apply(buildFxPayload(settings))
        } catch (error) {
          console.warn('[ShittimChest] cursor FX configuration failed:', error)
          runtime.update({ fx: 'error' })
        }
      }

      function stopClamp() {
        if (clampTimer !== null) {
          window.clearTimeout(clampTimer)
          clampTimer = null
        }
        clampAttempts = 0
      }

      function clampFxLayer() {
        const root = getFxRoot()
        if (root === null) return false
        root.style.zIndex = FX_Z_INDEX
        clampedRoot = root
        return true
      }

      function probeClamp() {
        if (destroyed) return
        if (clampFxLayer()) {
          stopClamp()
          return
        }
        clampAttempts += 1
        if (clampAttempts >= 60) {
          stopClamp()
          return
        }
        clampTimer = window.setTimeout(probeClamp, 500)
      }

      function armClamp() {
        stopClamp()
        probeClamp()
        window.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true })
      }

      function onPointerDown() {
        if (destroyed || pointerCheckTimer !== null) return
        pointerCheckTimer = window.setTimeout(() => {
          pointerCheckTimer = null
          clampFxLayer()
        }, 80)
      }

      const initial = settingsStore.getSnapshot()
      if (initial.cursorFxEnabled) scheduleIdleLoad()
      else runtime.update({ fx: 'disabled' })

      return () => {
        destroyed = true
        unsubscribe()
        darkObserver.disconnect()
        cancelIdleLoad()
        stopClamp()
        if (applyTimer !== null) window.clearTimeout(applyTimer)
        if (pointerCheckTimer !== null) window.clearTimeout(pointerCheckTimer)
        window.removeEventListener('pointerdown', onPointerDown, { capture: true })
        if (script !== null) {
          script.remove()
          script = null
        }
        const controller = window.__shittimCursorFx
        if (controller !== null && typeof controller === 'object' && typeof controller.destroy === 'function') {
          try {
            controller.destroy()
          } catch (error) {
            console.warn('[ShittimChest] cursor FX cleanup failed:', error)
          }
        }
        try {
          delete window.__shittimCursorFx
          delete window.__shittimCursorFxVersion
        } catch {
          // Non-configurable globals are left to the runtime.
        }
        const layer = clampedRoot
        if (layer !== null && layer.isConnected) layer.remove()
        clampedRoot = null
        runtime.update({ fx: 'idle' })
      }
    }

    /* ------------------------------------------------------------------ */
    /* Windows caption menu decoration                                     */
    /* ------------------------------------------------------------------ */

    /**
     * The Windows caption menu is a preload-owned open shadow root. The native
     * dropdown it opens cannot be styled by a web plugin, but the menubar it
     * renders is reachable: add a themed accent and perch the wink cat on the
     * application button. Decoration only; the menu's behavior is untouched.
     */
    function installWindowsMenuDecoration() {
      let host = null
      let shadow = null
      let style = null
      let cat = null
      let button = null
      let previousPosition = ''
      let observer = null

      const install = () => {
        if (shadow !== null) return true
        const candidate = document.querySelector('[data-windows-menu]')
        if (candidate === null || candidate.shadowRoot === null) return false
        const menuBar = candidate.shadowRoot.querySelector('[role="menubar"]')
        if (menuBar === null) return false
        const firstButton = menuBar.querySelector('button')
        if (firstButton === null) return false
        host = candidate
        shadow = candidate.shadowRoot
        button = firstButton
        style = document.createElement('style')
        style.setAttribute('data-dsh-shittim-menu', '')
        style.textContent = [
          '[role="menubar"] { gap: 4px; }',
          'button { border-radius: 8px; }',
          'button:hover, button[aria-expanded="true"] { box-shadow: inset 0 -2px 0 var(--dsw-alias-brand-primary); }',
        ].join('\n')
        previousPosition = button.style.position
        button.style.position = 'relative'
        cat = document.createElement('span')
        cat.setAttribute('data-dsh-shittim-cat', '')
        cat.setAttribute('aria-hidden', 'true')
        cat.style.cssText = [
          'position:absolute',
          'right:1px',
          'bottom:-6px',
          'width:15px',
          'height:15px',
          'pointer-events:none',
          'background:var(--shittim-cat-wink, none) center / contain no-repeat',
        ].join(';')
        button.appendChild(cat)
        shadow.appendChild(style)
        if (observer !== null) {
          observer.disconnect()
          observer = null
        }
        return true
      }

      if (!install()) {
        observer = new MutationObserver(() => {
          install()
        })
        observer.observe(document.body, { childList: true })
      }

      return () => {
        if (observer !== null) observer.disconnect()
        if (cat !== null) cat.remove()
        if (style !== null) style.remove()
        if (button !== null) button.style.position = previousPosition
        host = null
        shadow = null
        style = null
        cat = null
        button = null
      }
    }

    /* ------------------------------------------------------------------ */
    /* Registration                                                        */
    /* ------------------------------------------------------------------ */

    function registerSlots(ctx) {
      const disposers = []
      const register = (slotName, options, Component) => {
        try {
          const dispose = ctx.slots.inject(slotName, () => {
            const registration = Object.assign({ name: slotName }, options)
            if (localeService !== null) registration.locale = NS
            return ctx.slots.register(registration, Component)
          })
          if (typeof dispose === 'function') disposers.push(dispose)
        } catch (error) {
          console.warn(`[ShittimChest] slot ${slotName} could not be registered:`, error)
        }
      }

      register('sidebar.brand.mark', {}, BrandMark)
      register('sidebar.brand.name', {}, BrandName)
      register('conversation.hero.brand.mark', {}, HeroMark)
      register('settings.section', {
        id: 'shittim-chest',
        order: 60,
        label: () => t('section.label'),
      }, SettingsSection)
      register('settings.section.icon', { id: 'shittim-chest' }, SettingsIcon)

      return () => {
        for (const dispose of disposers) {
          try {
            dispose()
          } catch (error) {
            console.warn('[ShittimChest] slot cleanup failed:', error)
          }
        }
      }
    }

    function apply(ctx) {
      if (typeof document === 'undefined' || document.body === null) return

      const hostDefaults = readHostDefaults()
      const stored = readStoredSettings()
      const reducedMotion = typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches === true
      const hasStoredFx = isObject(stored.values) && Object.hasOwn(stored.values, 'cursorFxEnabled')
      const hasStoredSidebarAnim = isObject(stored.values) && Object.hasOwn(stored.values, 'sidebarAnimation')
      let defaults = normalizeSettings({ ...DEFAULTS, ...(isObject(hostDefaults) ? hostDefaults : {}) })
      if (reducedMotion && !hasStoredFx) {
        defaults = { ...defaults, cursorFxEnabled: false, cursorFxTrailAlways: false }
      }
      if (reducedMotion && !hasStoredSidebarAnim) {
        defaults = { ...defaults, sidebarAnimation: 'lite' }
      }
      activeRuntime = createStore({ style: 'loading', fx: 'idle', storage: stored.error ? 'error' : 'ok' })
      activeSettings = createSettingsStore(defaults, stored.values, stored.error)
      captureBodyState()

      ctx.effect(() => {
        const service = typeof ctx.get === 'function' ? ctx.get('locale') : undefined
        localeService = service === undefined ? null : service
        if (localeService === null || typeof localeService.register !== 'function') return undefined
        const dictionaries = []
        for (const [locale, dictionary] of Object.entries(DICT)) {
          try {
            dictionaries.push(localeService.register(NS, locale, dictionary))
          } catch (error) {
            console.warn(`[ShittimChest] locale ${locale} could not be registered:`, error)
          }
        }
        return () => {
          for (const dispose of dictionaries) {
            try {
              dispose()
            } catch (error) {
              console.warn('[ShittimChest] locale cleanup failed:', error)
            }
          }
          localeService = null
        }
      }, 'dsh-skin-shittim-chest: locale dictionaries')

      ctx.effect(() => {
        if (typeof ctx.get !== 'function' || typeof ctx.on !== 'function') return undefined
        const service = ctx.get('theme')
        if (service === undefined) return undefined
        return ctx.on('theme/change', () => repaintFromTheme())
      }, 'dsh-skin-shittim-chest: DSH theme repaint')

      ctx.effect(() => {
        const sync = () => applyBodyState(activeSettings.getSnapshot())
        const unsubscribe = activeSettings.subscribe(sync)
        const themeObserver = new MutationObserver(sync)
        themeObserver.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] })
        sync()
        return () => {
          unsubscribe()
          themeObserver.disconnect()
          if (activeSettings !== null && typeof activeSettings.flushPersist === 'function') {
            activeSettings.flushPersist()
          }
          restoreBodyState()
        }
      }, 'dsh-skin-shittim-chest: body state')

      ctx.effect(() => installAnimSleepController(), 'dsh-skin-shittim-chest: animation sleep controller')

      ctx.effect(() => {
        const link = document.createElement('link')
        link.rel = 'stylesheet'
        link.href = assetUrl('sheet.css')
        link.setAttribute(CSS_ATTR, '')
        const onLoad = () => activeRuntime.update({ style: 'ready' })
        const onError = () => {
          console.warn('[ShittimChest] stylesheet failed to load')
          activeRuntime.update({ style: 'error' })
        }
        link.addEventListener('load', onLoad, { once: true })
        link.addEventListener('error', onError, { once: true })
        document.head.appendChild(link)
        return () => {
          link.removeEventListener('load', onLoad)
          link.removeEventListener('error', onError)
          link.remove()
        }
      }, 'dsh-skin-shittim-chest: stylesheet')

      ctx.effect(() => installBootAnimation(), 'dsh-skin-shittim-chest: startup animation')
      ctx.effect(() => installCursorFx(), 'dsh-skin-shittim-chest: cursor effects')
      ctx.effect(() => installComposerDoodles(), 'dsh-skin-shittim-chest: composer doodles')
      ctx.effect(() => installMessageAvatars(), 'dsh-skin-shittim-chest: assistant turn avatars')
      ctx.effect(() => installMenuDecorations(), 'dsh-skin-shittim-chest: menu crayon stickers')
      ctx.effect(() => installWindowsMenuDecoration(), 'dsh-skin-shittim-chest: Windows caption menu')
      ctx.effect(() => registerSlots(ctx), 'dsh-skin-shittim-chest: slot occupants')
    }

    return { inject: ['slots'], apply }
  },
})
