/**
 * Two-finger pinch and pan for the PDF reader that feels like the browser's own (the comic reader's): while the
 * fingers are down the pages are only stretched and moved on the GPU (a CSS transform on #viewer), and pdf.js is
 * given the final zoom once, on lift.
 *
 * pdf.js's own pinch re-lays out and redraws every page for each pixel the finger gap changes - about 60 times a
 * second - and a drag whose gap drifts ~15px (any real hand) zooms back and forth; far down a book each step moved the
 * page ~100px (measured on Sean's phone, 2026-12-14). Its two-finger touches are kept from it here (its listener is
 * on window, after this one on #viewerContainer).
 *
 * The lift must not jump: the transform comes off, pdf.js takes the new zoom (it lays out and scrolls synchronously)
 * and the scroll is corrected so the spot under the fingers stays put, all in one event, so the screen is painted
 * only after. The spot is measured on its page's content, not predicted from the zoom, because the gaps between pages
 * do not grow with it. pdf.js then swaps each page's stretched image for a sharp one in place.
 *
 * Only touches inside #viewerContainer are seen: in page-at-a-time mode a pinch that starts on the reader's tap-to-turn
 * strips (.left / .right, outside it) still gets pdf.js's own pinch.
 */

const MIN_SCALE = 0.25;
const MAX_SCALE = 10;

interface FingerPosition {x: number, y: number, gap: number}

interface ZoomGesture {
  start: FingerPosition;
  last: FingerPosition;
  startScale: number;
  /** #viewer's untransformed position when the fingers came down */
  viewerLeft: number;
  viewerTop: number;
  factor: number;
}

/** The part of pdf.js's viewer this needs */
export interface ScalablePdfViewer {
  currentScale: number;
  isInPresentationMode: boolean;
}

/** Midpoint of and gap between the two touching fingers, or null unless exactly two are down */
function fingerPosition(touches: TouchList): FingerPosition | null {
  if (touches.length !== 2) return null;
  const [a, b] = [touches[0], touches[1]];
  return {
    x: (a.clientX + b.clientX) / 2,
    y: (a.clientY + b.clientY) / 2,
    gap: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
  };
}

export class TwoFingerZoom {
  private gesture: ZoomGesture | null = null;

  /**
   * @param container #viewerContainer, the element that scrolls
   * @param viewer #viewer, the element holding the pages
   * @param pdfViewer pdf.js's viewer, once it exists
   */
  constructor(private readonly container: HTMLElement,
              private readonly viewer: HTMLElement,
              private readonly pdfViewer: () => ScalablePdfViewer | undefined) {}

  attach(signal: AbortSignal) {
    const options = {passive: false, signal};
    this.container.addEventListener('touchstart', (event) => this.handleTouchStart(event), options);
    this.container.addEventListener('touchmove', (event) => this.handleTouchMove(event), options);
    this.container.addEventListener('touchend', (event) => this.handleTouchEnd(event), options);
    this.container.addEventListener('touchcancel', (event) => this.handleTouchEnd(event), options);
  }

  private handleTouchStart(event: TouchEvent) {
    // One finger stays with the browser and pdf.js: scrolling, tapping, selecting text
    if (event.touches.length < 2) return;
    if (!this.gesture && !this.startGesture(event.touches)) return;
    event.preventDefault();
    event.stopPropagation();
  }

  private handleTouchMove(event: TouchEvent) {
    if (!this.gesture) return;
    event.preventDefault();
    event.stopPropagation();

    const fingers = fingerPosition(event.touches);
    if (!fingers) return;
    const gesture = this.gesture;
    gesture.factor = Math.min(Math.max(fingers.gap / gesture.start.gap, MIN_SCALE / gesture.startScale),
      MAX_SCALE / gesture.startScale);
    gesture.last = fingers;

    // The spot that was under the fingers' midpoint follows it, stretched by the factor (transform origin 0 0)
    const translateX = fingers.x - gesture.viewerLeft - gesture.factor * (gesture.start.x - gesture.viewerLeft);
    const translateY = fingers.y - gesture.viewerTop - gesture.factor * (gesture.start.y - gesture.viewerTop);
    this.viewer.style.transform = `translate(${translateX}px, ${translateY}px) scale(${gesture.factor})`;
  }

  private handleTouchEnd(event: TouchEvent) {
    if (!this.gesture) return;
    event.stopPropagation();
    // A third finger lifting leaves the two-finger gesture going
    if (event.touches.length >= 2) return;
    this.commitGesture();
  }

  private startGesture(touches: TouchList) {
    const pdfViewer = this.pdfViewer();
    const fingers = fingerPosition(touches);
    // Presentation mode has no zoom; pdf.js skips its pinch there too
    if (!pdfViewer || pdfViewer.isInPresentationMode || !fingers || fingers.gap === 0) return false;

    const viewerRect = this.viewer.getBoundingClientRect();
    this.gesture = {
      start: fingers,
      last: fingers,
      startScale: pdfViewer.currentScale,
      viewerLeft: viewerRect.left,
      viewerTop: viewerRect.top,
      factor: 1,
    };
    this.viewer.style.transformOrigin = '0 0';
    this.viewer.style.willChange = 'transform';
    return true;
  }

  private commitGesture() {
    const gesture = this.gesture!;
    this.gesture = null;
    const {x, y} = gesture.last;
    const anchor = this.pageSpotAt(x, y);

    this.viewer.style.transform = '';
    this.viewer.style.willChange = '';
    this.viewer.style.transformOrigin = '';

    // Rounded to what pdf.js snaps to: it re-rounds an unrounded zoom on a timer, without keeping the scroll
    const pdfViewer = this.pdfViewer();
    if (pdfViewer && gesture.factor !== 1) {
      pdfViewer.currentScale = Math.round(gesture.startScale * gesture.factor * 100) / 100;
    }

    if (!anchor) return;
    const pageRect = anchor.content.getBoundingClientRect();
    this.container.scrollLeft += pageRect.left + anchor.fractionX * pageRect.width - x;
    this.container.scrollTop += pageRect.top + anchor.fractionY * pageRect.height - y;
  }

  /**
   * The page content nearest the point, and where on it the point is as a fraction of its size (beyond 0-1 in a gap).
   * Measured on the content (.canvasWrapper), not the .page box: the page's border keeps its width at every zoom but
   * shrinks with the stretch, which put a big zoom-out ~6px off on lift (screen recording, 2026-12-14).
   */
  private pageSpotAt(x: number, y: number) {
    let best: {content: HTMLElement, fractionX: number, fractionY: number} | null = null;
    let bestDistance = Infinity;
    for (const page of Array.from(this.viewer.querySelectorAll<HTMLElement>('.page'))) {
      const content = page.querySelector<HTMLElement>('.canvasWrapper') ?? page;
      const rect = content.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const distance = Math.hypot(Math.max(rect.left - x, 0, x - rect.right), Math.max(rect.top - y, 0, y - rect.bottom));
      if (distance < bestDistance) {
        bestDistance = distance;
        best = {content, fractionX: (x - rect.left) / rect.width, fractionY: (y - rect.top) / rect.height};
      }
      if (distance === 0) break;
    }
    return best;
  }
}
