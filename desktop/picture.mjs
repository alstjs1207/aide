// What is kept of a page that was run: what the canvas needs to draw it again and point at it.
export function picture(meta, key) {
  const { nodes, below, w, h, full, cut, complete, title, state, at, shell } = meta
  return {
    nodes,
    ...(full && { below, full }),
    ...(cut && { cut }),
    ...(complete && { complete }),
    w,
    h,
    title,
    state,
    at,
    shell,
    src: 'code-' + key,
  }
}
