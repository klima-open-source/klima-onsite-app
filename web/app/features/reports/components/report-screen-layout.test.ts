import type { ElementNode, TemplateChildNode } from '@vue/compiler-dom'
import { readFileSync } from 'node:fs'
import { parse as parseTemplate } from '@vue/compiler-dom'
import { describe, expect, it } from 'vitest'
import { parse as parseSfc } from 'vue/compiler-sfc'

// The suite does not render components, so the layout that keeps AUDIO and
// ENVIAR on a 360×640 or a 320×568 screen is pinned by its structure: what
// scrolls holds the list and never the controls, and the controls never shrink.

function template(file: string): ElementNode[] {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8')
  const root = parseTemplate(parseSfc(source).descriptor.template?.content ?? '')
  return elementsOf(root.children)
}

function isElement(node: TemplateChildNode): node is ElementNode {
  return node.type === 1
}

/** Every element below `nodes`, in document order. */
function elementsOf(nodes: readonly TemplateChildNode[]): ElementNode[] {
  return nodes.filter(isElement).flatMap((node) => [node, ...elementsOf(node.children)])
}

function below(node: ElementNode): ElementNode[] {
  return elementsOf(node.children)
}

/** The classes of a box: the static ones and the source of a bound `:class`, so either can be matched. */
function classOf(node: ElementNode): string {
  const parts: string[] = []
  for (const prop of node.props) {
    if (prop.type === 6 && prop.name === 'class') parts.push(prop.value?.content ?? '')
    if (prop.type === 7 && prop.name === 'bind' && prop.arg && 'content' in prop.arg && prop.arg.content === 'class') {
      parts.push(prop.exp && 'content' in prop.exp ? prop.exp.content : '')
    }
  }
  return parts.join(' ')
}

function attr(node: ElementNode, name: string): string | null {
  for (const prop of node.props) {
    if (prop.type === 6 && prop.name === name) return prop.value?.content ?? ''
  }
  return null
}

/** The expression of a directive: `v-if`, `@click`, `:aria-expanded`… */
function directive(node: ElementNode, name: string, arg?: string): string | null {
  for (const prop of node.props) {
    if (prop.type !== 7 || prop.name !== name) continue
    const argument = prop.arg && 'content' in prop.arg ? prop.arg.content : undefined
    if (argument === arg) return prop.exp && 'content' in prop.exp ? prop.exp.content : ''
  }
  return null
}

const has = (node: ElementNode, tag: string) => below(node).some((item) => item.tag === tag)

describe('the report screen layout', () => {
  const elements = template('./ReportScreen.vue')
  const scroll = elements.find(
    (node) => /\boverflow-y-auto\b/.test(classOf(node)) && has(node, 'PointsList'),
  )

  it('scrolls the list area, which can shrink', () => {
    expect(scroll).toBeDefined()
    expect(classOf(scroll!)).toMatch(/\bmin-h-0\b/)
  })

  it('keeps AUDIO, FOTO and ENVIAR outside what scrolls', () => {
    const inside = below(scroll!)
    for (const control of ['RecordButton', 'PhotoButton', 'MicrophoneHelp', 'Textarea']) {
      expect(inside.map((node) => node.tag)).not.toContain(control)
    }
    expect(inside.some((node) => directive(node, 'on', 'click') === 'onSend')).toBe(false)
  })

  it('never shrinks the AUDIO block, and puts it after the list', () => {
    const controls = elements.find(
      (node) => node.tag === 'div' && has(node, 'RecordButton') && /\bshrink-0\b/.test(classOf(node)),
    )
    expect(controls).toBeDefined()
    expect(elements.indexOf(controls!)).toBeGreaterThan(elements.indexOf(scroll!))
  })

  it('has ENVIAR and FOTO in a block that does not scroll', () => {
    const send = elements.find((node) => directive(node, 'on', 'click') === 'onSend')
    const block = elements.find((node) => has(node, 'PhotoButton') && below(node).includes(send!))
    expect(block).toBeDefined()
    expect(classOf(block!)).not.toMatch(/overflow/)
  })
})

/** The elements from the root down to `target`, the target included; null when it is not below. */
function pathTo(from: ElementNode, target: ElementNode): ElementNode[] | null {
  if (from === target) return [from]
  for (const child of from.children.filter(isElement)) {
    const path = pathTo(child, target)
    if (path) return [from, ...path]
  }
  return null
}

describe('the height chain of the report screen', () => {
  const nodes = template('./ReportScreen.vue')
  const root = nodes[0]!
  const scroll = nodes.find(
    (node) => /\boverflow-y-auto\b/.test(classOf(node)) && has(node, 'PointsList'),
  )!
  const path = pathTo(root, scroll)!

  it('starts from a fixed height, not a minimum, or nothing below ever has to shrink', () => {
    expect(classOf(root)).toMatch(/(^|\s)h-dvh(\s|$)/)
    expect(classOf(root)).not.toMatch(/\bmin-h-dvh\b/)
    expect(classOf(root)).toMatch(/\bflex-col\b/)
  })

  it('lets every box between the root and the scroll area shrink, wrappers included', () => {
    // A plain wrapper in the chain would have `min-height: auto` and stop the shrinking.
    for (const node of path.slice(1)) expect(classOf(node)).toMatch(/\bmin-h-0\b/)
    for (const node of path.slice(0, -1)) {
      expect(classOf(node)).toMatch(/\bflex\b/)
      expect(classOf(node)).toMatch(/\bflex-col\b/)
    }
    expect(classOf(scroll)).toMatch(/\bshrink\b/)
  })

  it('keeps the status line out of the scroll area, between it and AUDIO, and never shrunk', () => {
    const status = nodes.find((node) => attr(node, 'role') === 'status' && /\bmin-h-12\b/.test(classOf(node)))!
    expect(status).toBeDefined()
    expect(below(scroll)).not.toContain(status)
    expect(classOf(status)).toMatch(/\bshrink-0\b/)
    expect(classOf(status)).toMatch(/\binvisible\b/)
    const audio = nodes.find((node) => node.tag === 'RecordButton')!
    expect(nodes.indexOf(status)).toBeGreaterThan(nodes.indexOf(scroll))
    expect(nodes.indexOf(status)).toBeLessThan(nodes.indexOf(audio))
  })

  it("does not scroll inside itself while today's list shows, and hints that it scrolls", () => {
    expect(classOf(scroll)).toMatch(/overflow-y-hidden/)
    expect(classOf(scroll)).toMatch(/overflow-y-auto/)
    expect(classOf(scroll)).toMatch(/scroll/)
  })

  it('does not clip the rows, and never scrolls sideways', () => {
    expect(classOf(scroll)).toMatch(/(^|[\s'])-mx-1\.5([\s']|$)/)
    expect(classOf(scroll)).toMatch(/(^|[\s'])px-1\.5([\s']|$)/)
    expect(classOf(scroll)).toMatch(/\boverflow-x-hidden\b/)
  })
})

describe('the points list', () => {
  const elements = template('./PointsList.vue')

  it("shows a line per point, and the moment's phrase only for the one opened", () => {
    const toggle = elements.find((node) => node.tag === 'button')
    expect(toggle).toBeDefined()
    expect(directive(toggle!, 'bind', 'aria-expanded')).not.toBeNull()
    // The phrase is conditional on the opened point, never always there.
    const phrase = elements.find((node) => directive(node, 'if') !== null)
    expect(directive(phrase!, 'if')).toContain('open')
  })

  it('has a target of 44 px at least and a chevron that says it opens', () => {
    const toggle = elements.find((node) => node.tag === 'button')!
    expect(classOf(toggle)).toMatch(/\bmin-h-11\b/)
    expect(below(toggle).map((node) => node.tag)).toContain('ChevronDownIcon')
  })
})
