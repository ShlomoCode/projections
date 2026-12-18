// What a renderer draws of an entity in a layer apart from its element, which its paint samples read as its own.

/**
 * What a renderer draws of an entity in a layer apart from its element, read as the entity's own: the heading the kit
 * draws over a boundary's relationships (`data-label-of`), whose copy in the boundary is unseen, and a part painted in
 * the entity's category drawn in another layer (`data-projections-category-of`, the SDK's `categoryOf`), such as a
 * circle's name above every circle. A part inside the element, or inside another part read here, is read once. Its
 * halo (`haloGround`), the ground drawn round its letters, is left out.
 */
export function drawnApart(element: Element): Element[] {
  const id = element.getAttribute('data-entity-id')
  if (id === null) return []
  const scope = element.closest('svg') ?? element.ownerDocument
  const labels = [...scope.querySelectorAll(`[data-label-of="${CSS.escape(id)}"]`)]
  const categorical = [...scope.querySelectorAll(`[data-projections-category-of="${CSS.escape(id)}"]`)]
  const seen = (part: Element) => element.contains(part) || labels.some(label => label.contains(part))
  return [...labels, ...categorical.filter(part => !seen(part) && !categorical.some(other => other !== part && other.contains(part)))]
}
