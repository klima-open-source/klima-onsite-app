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

function classOf(node: ElementNode): string {
  for (const prop of node.props) {
    if (prop.type === 6 && prop.name === 'class') return prop.value?.content ?? ''
  }
  return ''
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
})
