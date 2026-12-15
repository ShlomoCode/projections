---
section: kit
---

- **`createGraphTransition` takes `layering` and `blocks`**. `layering: 'depth'` lays out the union by stage, as `layoutGraph` does (Before and After keep the union's layers), and `blocks: false` draws every card on its own with its own relationships rather than wrapping alike siblings into a block.
- **`layoutGraph` and `createGraphTransition` take `columns: false`** for cards of their own widths. By default cards snap to a grid of columns by their left edges, which suits cards of one width; with `columns: false` they keep ELK's placement, so a card lines up by its middle with the card it links to and their relationship runs straight between the middles.
- **The `touching` craft check measures boxes at the size their card is laid out at**, so a view fitted or zoomed far below full size is judged as designed rather than at the size it happens to draw.
