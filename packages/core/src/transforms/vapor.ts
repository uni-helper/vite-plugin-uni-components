import type { Context } from '../context'
import { dirname, isAbsolute, relative } from 'node:path'
import process from 'node:process'
import { slash } from '@antfu/utils'
import { pascalCase, stringifyComponentImport } from '../utils'

const SCRIPT_RE = /<script\b[^>]*>([\s\S]*?)<\/script>/g
const SCRIPT_OPEN_RE = /<script\b[^>]*>/g
const COMPONENT_TAG_RE = /<[A-Z][\w.]*/g
const COMMENT_RE = /<!--[\s\S]*?-->/g

/**
 * Adds component imports to the `<script setup>` block of a uni-app-x single-file
 * component (`UNI_APP_X_DOM2`).
 *
 * Vapor compiles the template to bytecode. The compiler resolves a component tag from
 * the setup bindings only. The compiled output has no `_resolveComponent` call to
 * replace. An import turns the component into a setup binding. A manual import does
 * the same.
 *
 * The function imports PascalCase tags only. A lowercase tag can name a built-in
 * element. An import for that tag would change the rendered output.
 */
export default async function transformVaporSFC(code: string, sfcPath: string, ctx: Context): Promise<string | null> {
  if (!/\.u?vue$/.test(sfcPath))
    return null
  sfcPath = ctx.normalizePath(sfcPath)

  const templateStart = code.search(/^[ \t]*<template\b/m)
  const templateEnd = code.lastIndexOf('</template>')
  if (templateStart < 0 || templateEnd <= templateStart)
    return null

  const scriptCode = Array.from(code.matchAll(SCRIPT_RE), match => match[1]).join('\n')
  const templateCode = code.slice(templateStart, templateEnd).replace(COMMENT_RE, '')

  ctx.searchGlob()

  const imports: string[] = []
  for (const name of new Set(Array.from(templateCode.matchAll(COMPONENT_TAG_RE), match => pascalCase(match[0].slice(1))))) {
    // The developer already imported or declared this name.
    if (new RegExp(`\\b${name}\\b`).test(scriptCode))
      continue

    const component = await ctx.findComponent(name, 'component', [sfcPath])
    if (!component)
      continue

    ctx.updateUsageMap(sfcPath, [name])
    imports.push(stringifyComponentImport({
      ...component,
      as: name,
      from: toImportSpecifier(component.from, sfcPath),
    }, ctx))
  }

  if (!imports.length)
    return null

  const declarations = imports.join('\n')
  const setup = findScriptSetup(code)
  if (!setup)
    return `<script setup>\n${declarations}\n</script>\n${code}`

  // Keep the line break of the block. This prevents an empty line.
  if (code[setup] === '\n')
    return `${code.slice(0, setup + 1)}${declarations}\n${code.slice(setup + 1)}`
  return `${code.slice(0, setup)}\n${declarations}\n${code.slice(setup)}`
}

/** Returns the index after the `<script setup>` opening tag. */
function findScriptSetup(code: string): number | undefined {
  for (const match of code.matchAll(SCRIPT_OPEN_RE)) {
    if (/\ssetup\b/.test(match[0]))
      return match.index + match[0].length
  }
}

/**
 * Returns the path form that uni-app uses for components. Use `@/` inside the input
 * directory. Use a relative path in all other cases.
 */
function toImportSpecifier(from: string, sfcPath: string): string {
  if (!isAbsolute(from))
    return from

  const file = slash(from)
  const rawInputDir = process.env.UNI_INPUT_DIR
  if (rawInputDir) {
    const inputDir = `${slash(rawInputDir).replace(/\/$/, '')}/`
    if (file.startsWith(inputDir))
      return `@/${file.slice(inputDir.length)}`
  }

  const path = slash(relative(dirname(sfcPath), from))
  if (path.startsWith('.'))
    return path
  return `./${path}`
}
