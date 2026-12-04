import { Tray, Menu, nativeImage, app } from 'electron'
import path from 'node:path'
import { getStore } from './store.js'
import { t, trServiceName } from '../renderer/i18n.js'

export function createTray(ctx) {
  const dir = path.join(ctx.ROOT, 'build')
  let image = nativeImage.createEmpty()

  if (process.platform === 'darwin') {
    image = nativeImage.createFromPath(path.join(dir, 'trayTemplate.png'))
    image.setTemplateMode?.(true)
    if (image.isEmpty()) image.setTemplateMode?.(false)
  } else {
    image = nativeImage.createFromPath(path.join(dir, 'tray.png'))
  }

  const tray = image.isEmpty()
    ? (() => {
        const t = new Tray(nativeImage.createEmpty())
        t.setTitle('AI')
        return t
      })()
    : new Tray(image)

  tray.setToolTip('GemDeck')

  const showMainWin = () => {
    if (!ctx.win || ctx.win.isDestroyed()) return
    if (ctx.win.isMinimized()) ctx.win.restore()
    ctx.win.show()
    ctx.win.focus()
  }

  const rebuild = () => {
    const prefs = getStore().prefs
    const lang = prefs.lang || 'zh-CN'
    const services = ctx.services()
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: t(lang, 'tray.showWindow'), click: showMainWin },
      { type: 'separator' },
      ...services.map((s) => ({
        label: t(lang, 'tray.openService', { name: trServiceName(lang, s) }),
        click: () => ctx.activate(s.id),
      })),
      { type: 'separator' },
      { label: t(lang, 'tray.globalShortcut', { shortcut: prefs.globalShortcut }), enabled: false },
      { type: 'separator' },
      { label: t(lang, 'tray.quit'), click: () => app.quit() },
    ]))
  }

  if (process.platform !== 'darwin') {
    tray.on('click', showMainWin)
  }

  rebuild()
  return { rebuild }
}
