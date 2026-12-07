import type { CanvasTool } from "@personal/client"

/** One line of help for the chosen tool, under the toolbar (the web's hints, in touch words). */
export const TOOL_HINTS: Record<CanvasTool, string> = {
  pen: "Hold still at the end of a stroke to snap it to a line, box, circle, triangle or arrow. Scribble over ink to erase it.",
  highlighter: "Highlight over your writing. It stays see-through.",
  eraser: "Part erases what you touch. Whole erases whole strokes.",
  ruler: "Drag to draw a straight line.",
  lasso: "Draw a loop around ink, notes or stickers, or tap one. Drag to move, use the corners to resize. Double-tap a note to edit it.",
  hand: "Drag to move around. Pinch to zoom.",
  sticky: "Tap the page to add a sticky note, then type.",
  text: "Tap the page to add a text box, then type.",
  sticker: "Tap the page to place the sticker.",
}
