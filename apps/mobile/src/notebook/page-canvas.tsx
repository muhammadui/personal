import { CanvasController, getClipboard, isEndless, onClipboard, PAGE_LOCAL, type CanvasFrame, type OpenDoc, type PageLike, type PenState, type View } from "@personal/client"
import { Canvas, Group, Picture, useTypeface, type SkPicture } from "@shopify/react-native-skia"
import Storage from "expo-sqlite/kv-store"
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { PixelRatio, View as RNView, type LayoutChangeEvent } from "react-native"
import { GestureDetector, usePanGesture } from "react-native-gesture-handler"
import { fontAssets } from "../theme/fonts"
import { useTheme } from "../theme/use-theme"
import { tokenReader } from "./ink-colours"
import { flip, now, perfLog, SaveTimes } from "./perf"
import { makeItemFonts, recordChrome, SkiaPage, type DrawContext } from "./skia-page"
import { viewTransform } from "./skia-geometry"
import { TouchInput } from "./touch-input"

type XY = { x: number; y: number }

/** What the screen around the canvas needs: the controller (selection actions, zoom) and the selection's place on screen. */
export type CanvasOverlay = {
  /** Selection box in screen points, or null. */
  box: { x: number; y: number; w: number; h: number } | null
  zoom: number
  /** Something was copied (Paste shows while Select is on and nothing is selected). */
  canPaste: boolean
  /** The canvas size in screen points, to keep the selection bar inside it. */
  size: { w: number; h: number }
}

export type CanvasApi = { controller: CanvasController; centre: () => XY }

type Props = {
  doc: OpenDoc["doc"]
  /** Resolves when the doc's edits so far are in the store (to time pen-up to saved). */
  saved: () => Promise<void>
  page: PageLike & { id: string }
  pen: PenState
  onPenChange: (change: Partial<PenState>) => void
  /** Accessible name, e.g. "Page 2 of 5". */
  label: string
  /** The item open for typing in the text bar. */
  editing: string | null
  onEdit: (key: string) => void
  onError: (message: string) => void
  apiRef: { current: CanvasApi | null }
  /** Draws the selection bar, zoom bar and paste button over the canvas. */
  children?: (overlay: CanvasOverlay, api: CanvasApi) => ReactNode
}

const viewKey = (pageId: string) => `personal.board-view.${pageId}`

function storedView(pageId: string): View | null {
  try {
    const v = JSON.parse(Storage.getItemSync(viewKey(pageId)) ?? "null") as View | null
    return v && typeof v === "object" ? v : null
  } catch {
    return null
  }
}

type Pictures = { paper: SkPicture | null; content: SkPicture | null; live: SkPicture | null; chrome: SkPicture | null; view: View }

/**
 * One notebook page or whiteboard you can draw on, on the phone (R1-2, R1-5..R1-8): the shared
 * CanvasController decides what each touch does and writes to the page's Yjs doc; this component
 * feeds it touches (react-native-gesture-handler, with a stylus's pressure) and draws what it
 * returns with Skia. Pinch to zoom and two fingers to pan, on pages and whiteboards; after a
 * stylus is used, one finger pans too (palm rejection).
 */
export function PageCanvas({ doc, saved, page, pen, onPenChange, label, editing, onEdit, onError, apiRef, children }: Props) {
  const t = useTheme()
  const typeface = useTypeface(fontAssets.PlusJakartaSans_500Medium)
  const fonts = useMemo(() => makeItemFonts(typeface), [typeface])
  const ctx = useMemo<DrawContext>(() => ({ token: tokenReader(t.color), dark: t.scheme === "dark", fonts }), [t.color, t.scheme, fonts])
  const [pics, setPics] = useState<Pictures>({ paper: null, content: null, live: null, chrome: null, view: { x: 0, y: 0, zoom: 1 } })
  const [overlay, setOverlay] = useState<CanvasOverlay>({ box: null, zoom: 1, canPaste: false, size: { w: 0, h: 0 } })

  // Everything the controller and the frame loop read, kept current without re-creating them.
  const props = useRef({ doc, saved, page, pen, onPenChange, onEdit, onError, ctx })
  props.current = { doc, saved, page, pen, onPenChange, onEdit, onError, ctx }

  const st = useRef({ frame: 0 as number, baseKey: "", paperKey: "", chromeKey: "", overlayKey: "", firstPaint: false, mountedAt: now(), saves: new SaveTimes(), size: { w: 0, h: 0 } })

  const controller = useMemo(() => {
    let saveTimer: ReturnType<typeof setTimeout> | null = null
    const c: CanvasController = new CanvasController({
      doc: () => props.current.doc,
      page: () => props.current.page,
      pen: () => props.current.pen,
      setPen: (change) => props.current.onPenChange(change),
      onError: (m) => props.current.onError(m),
      startEdit: (key) => props.current.onEdit(key),
      changed: () => schedule(),
      viewChanged: (v) => {
        if (!isEndless(props.current.page)) return
        if (saveTimer) clearTimeout(saveTimer)
        saveTimer = setTimeout(() => {
          try {
            Storage.setItemSync(viewKey(props.current.page.id), JSON.stringify(v))
          } catch {
            // Where you were looking is a convenience; the board still works.
          }
        }, 400)
      },
    })
    return c
    // One controller per page doc.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc])
  const renderer = useMemo(() => new SkiaPage(controller.geometry), [controller])
  const input = useMemo(() => new TouchInput(controller), [controller])

  const render = () => {
    const s = st.current
    s.frame = 0
    if (s.size.w === 0) return
    const { page: pg, ctx: c } = props.current
    const t0 = now()
    const first = !s.firstPaint
    let tModel = 0
    if (first) {
      // The budget's steps, measured once per page open: decode, then outlines.
      const geo = controller.geometry
      geo.modelOf(props.current.doc)
      tModel = now()
    }
    const f: CanvasFrame = controller.frame()
    const tShapes = now()
    const themeKey = `${t.scheme}|${typeface ? 1 : 0}`
    const next: Partial<Pictures> = { view: f.view }
    const baseKey = `${f.baseKey}|${themeKey}|${pg.paper_colour ?? ""}`
    if (baseKey !== s.baseKey) {
      s.baseKey = baseKey
      // The text bar edits an item's text where it is drawn, so no text is hidden.
      next.content = renderer.recordContent(f, pg, c, null)
    }
    const pr = PixelRatio.get()
    const paperKey = `${themeKey}|${pg.paper}|${pg.paper_spacing_pt ?? ""}|${pg.paper_colour ?? ""}|${pg.width_pt ?? ""}|${pg.height_pt ?? ""}|${f.view.zoom}|${isEndless(pg) ? `${f.view.x},${f.view.y},${s.size.w},${s.size.h}` : ""}`
    if (paperKey !== s.paperKey) {
      s.paperKey = paperKey
      next.paper = renderer.recordPaper(pg, f.view, s.size, pr, c)
    }
    next.live = renderer.recordLive(f, c)
    const box = f.selectionBox
    const chromeKey = box ? `${box.minX},${box.minY},${box.maxX},${box.maxY}|${f.rewrapWidth}|${f.view.x},${f.view.y},${f.view.zoom}|${f.selection.strokes.length}|${t.scheme}` : ""
    if (chromeKey !== s.chromeKey) {
      s.chromeKey = chromeKey
      next.chrome = recordChrome(box, f.rewrapWidth, f.selection.strokes.length >= 2, (u) => controller.toScreen(u), f.view.zoom, c.token)
    }
    setPics((p) => ({ ...p, ...next }))
    const screenBox = box
      ? (() => {
          const a = controller.toScreen({ x: box.minX, y: box.minY })
          const b = controller.toScreen({ x: box.maxX, y: box.maxY })
          return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y }
        })()
      : null
    const canPaste = Boolean(getClipboard())
    const overlayKey = `${canPaste}|${s.size.w}x${s.size.h}|${controller.busy}|${screenBox ? [screenBox.x, screenBox.y, screenBox.w, screenBox.h].map((v) => v.toFixed(1)).join() : ""}|${f.view.zoom.toFixed(3)}|${f.selection.strokes.join()}|${f.selection.items.join()}`
    if (overlayKey !== s.overlayKey) {
      s.overlayKey = overlayKey
      setOverlay({ box: controller.busy ? null : screenBox, zoom: f.view.zoom, canPaste, size: s.size })
    }
    if (first) {
      s.firstPaint = true
      const done = now()
      requestAnimationFrame(() => {
        const painted = now()
        perfLog("first-paint", painted - s.mountedAt, {
          decode: (tModel - t0).toFixed(1),
          outlines: (tShapes - tModel).toFixed(1),
          record: (done - tShapes).toFixed(1),
          strokes: f.shapes.length,
          items: f.model.items.length,
        })
        if (flip.startedAt) {
          perfLog("page-flip", painted - flip.startedAt, { strokes: f.shapes.length })
          flip.startedAt = 0
        }
      })
    }
  }
  const renderRef = useRef(render)
  renderRef.current = render
  const schedule = () => {
    if (!st.current.frame) st.current.frame = requestAnimationFrame(() => renderRef.current())
  }

  // Page edits (local or synced) redraw; local ink is timed from pen-up to saved in the log.
  useEffect(() => {
    const onUpdate = (_u: Uint8Array, origin: unknown) => {
      controller.docChanged()
      if (origin !== PAGE_LOCAL || !upAt.current) return
      const from = upAt.current
      upAt.current = 0
      void props.current.saved().then(() => st.current.saves.add(now() - from))
    }
    doc.on("update", onUpdate)
    const offClip = onClipboard(() => schedule())
    apiRef.current = { controller, centre: () => controller.centre() }
    const s = st.current
    return () => {
      doc.off("update", onUpdate)
      offClip()
      if (s.frame) cancelAnimationFrame(s.frame)
      s.frame = 0
      input.cancelAll()
      controller.dispose()
      if (apiRef.current?.controller === controller) apiRef.current = null
      const sum = s.saves.summary()
      if (sum) perfLog("pen-up-to-saved(median)", sum.median, { max: sum.max.toFixed(1), strokes: sum.n })
    }
  }, [doc, controller, input, apiRef])

  // Tool, editing, theme, fonts or paper changed: redraw (and refit a page whose size changed).
  useEffect(() => controller.toolChanged(), [controller, pen.tool])
  useEffect(() => controller.setEditing(editing), [controller, editing])
  useEffect(() => {
    st.current.baseKey = ""
    schedule()
  }, [ctx])
  const sizeKey = `${page.width_pt ?? ""}|${page.height_pt ?? ""}`
  const firstSize = useRef(sizeKey)
  useEffect(() => {
    if (firstSize.current === sizeKey) return
    firstSize.current = sizeKey
    controller.refit()
  }, [controller, sizeKey])

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout
    st.current.size = { w: width, h: height }
    controller.setSize(width, height, isEndless(page) ? storedView(page.id) : null)
  }

  // Pen-up time, for the save timing.
  const upAt = useRef(0)
  const gesture = usePanGesture({
    minDistance: 0,
    runOnJS: true,
    disableReanimated: true,
    onUpdate: (e) => input.stylusPressure(e.stylusData?.pressure),
    onTouchesDown: (e) => input.down(e),
    onTouchesMove: (e) => input.move(e),
    onTouchesUp: (e) => {
      upAt.current = now()
      input.up(e)
    },
    onTouchesCancel: (e) => input.up(e, true),
  })

  return (
    <RNView style={{ flex: 1, overflow: "hidden" }} testID="page-canvas" accessibilityLabel={`${label}. Draw with a finger or a pen.`}>
      <GestureDetector gesture={gesture}>
        <RNView style={{ flex: 1 }} onLayout={onLayout} collapsable={false} accessibilityRole="image" accessibilityLabel={label}>
          <Canvas style={{ flex: 1 }}>
            <Group transform={viewTransform(pics.view)}>
              {pics.paper ? <Picture picture={pics.paper} /> : null}
              {pics.content ? <Picture picture={pics.content} /> : null}
              {pics.live ? <Picture picture={pics.live} /> : null}
            </Group>
            {pics.chrome ? <Picture picture={pics.chrome} /> : null}
          </Canvas>
        </RNView>
      </GestureDetector>
      {children?.(overlay, { controller, centre: () => controller.centre() })}
    </RNView>
  )
}
