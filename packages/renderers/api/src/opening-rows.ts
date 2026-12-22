// A long list's first drawing: the rows its frame opens on, then the whole list once they have been painted, so a list
// of hundreds of rows shows as soon as a short one does.
import {startTransition, useEffect, useState} from 'react'
import type {RendererFocus, RendererEnvironment} from '@githubnext/projections-renderer-sdk/protocol'
import {afterPaint} from '@githubnext/projections-renderer-sdk/client'
import {openingRows, restDelayMs} from './constants.js'

/** What decides whether a list may open on its first rows alone. */
export interface Opening {
  /** How many rows and folds the whole list draws. */
  length: number
  environment: Pick<RendererEnvironment, 'medium' | 'sizing'>
  focusRequest: RendererFocus | undefined
  selectedId: string | null
}

/**
 * Whether a list opens on its first `openingRows` alone: only one much longer than that, in a live frame of a set
 * height, which the rest then extends out of sight. An image is drawn once, a frame as tall as its content would grow
 * under the reader, and an item the view opens on may be further down.
 */
export function opensInPart({length, environment, focusRequest, selectedId}: Opening): boolean {
  return (
    length > 2 * openingRows &&
    environment.medium !== 'static' &&
    environment.sizing === 'fill' &&
    focusRequest?.id === undefined &&
    selectedId === null
  )
}

/**
 * How many of its rows and folds a list draws now: its first `openingRows` when it `opensInPart`, until they have been
 * painted and shown, then all of them, for as long as the view lasts.
 */
export function useOpeningRows(opening: Opening): number {
  const [whole, setWhole] = useState(false)
  const inPart = !whole && opensInPart(opening)
  useEffect(() => {
    if (whole) return undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const cancel = afterPaint(() => {
      timer = setTimeout(() => startTransition(() => setWhole(true)), restDelayMs)
    })
    return () => {
      cancel()
      clearTimeout(timer)
    }
  }, [whole])
  return inPart ? openingRows : opening.length
}
