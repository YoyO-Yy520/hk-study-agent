export type TextNodeEntry = { node: Text; start: number; end: number }

const SKIP_SELECTOR = 'button, input, textarea, select, [data-highlight-ignore]'

export function collectTextNodes(root: HTMLElement): { nodes: TextNodeEntry[]; text: string } {
  const nodes: TextNodeEntry[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = (node as Text).parentElement
      if (parent?.closest(SKIP_SELECTOR)) {
        return NodeFilter.FILTER_REJECT
      }
      return (node.textContent || '').trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
    },
  })
  let text = ''
  let currentNode = walker.nextNode() as Text | null
  while (currentNode) {
    const value = currentNode.textContent || ''
    nodes.push({ node: currentNode, start: text.length, end: text.length + value.length })
    text += value
    currentNode = walker.nextNode() as Text | null
  }
  return { nodes, text }
}

export function buildRange(nodes: TextNodeEntry[], start: number, end: number): Range | null {
  const startNode = nodes.find((item) => start >= item.start && start < item.end)
  const endNode = nodes.find((item) => end > item.start && end <= item.end)
  if (!startNode || !endNode) return null
  const range = document.createRange()
  range.setStart(startNode.node, start - startNode.start)
  range.setEnd(endNode.node, end - endNode.start)
  return range
}

export function locateOffset(nodes: TextNodeEntry[], node: Node, offset: number): number | null {
  if (node.nodeType !== Node.TEXT_NODE) return null
  const entry = nodes.find((item) => item.node === node)
  if (!entry) return null
  const length = entry.node.textContent?.length ?? 0
  return entry.start + Math.min(Math.max(offset, 0), length)
}

export function normalizeSnippet(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}
