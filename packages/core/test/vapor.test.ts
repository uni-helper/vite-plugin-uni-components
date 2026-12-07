import { mkdir, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import process from 'node:process'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import VitePluginComponents from '../src'
import { Context } from '../src/context'
import transformVaporSFC from '../src/transforms/vapor'

const root = resolve(__dirname, 'tmp/vapor')
const inputDir = resolve(root, 'src')
const page = resolve(inputDir, 'pages/index/index.uvue')

const env = {
  UNI_APP_X: process.env.UNI_APP_X,
  UNI_APP_X_DOM2: process.env.UNI_APP_X_DOM2,
  UNI_INPUT_DIR: process.env.UNI_INPUT_DIR,
}

beforeAll(async () => {
  process.env.UNI_APP_X = 'true'
  process.env.UNI_APP_X_DOM2 = 'true'
  process.env.UNI_INPUT_DIR = inputDir
  await mkdir(resolve(inputDir, 'components/ChildCard'), { recursive: true })
  await writeFile(resolve(inputDir, 'components/ChildCard/ChildCard.uvue'), '<template><view /></template>')
})

afterAll(async () => {
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined)
      delete process.env[key]
    else
      process.env[key] = value
  }
  await rm(root, { recursive: true, force: true })
})

function createContext(): Context {
  const ctx = new Context({ dts: false })
  ctx.setRoot(root)
  return ctx
}

describe('vapor', () => {
  it('imports PascalCase tags into script setup', async () => {
    const code = `<template>
  <view>
    <ChildCard />
    <text>hello</text>
  </view>
</template>
<script setup lang="ts">
const msg = 'hello'
</script>
`
    const result = await transformVaporSFC(code, page, createContext())
    expect(result).toBe(`<template>
  <view>
    <ChildCard />
    <text>hello</text>
  </view>
</template>
<script setup lang="ts">
import ChildCard from '@/components/ChildCard/ChildCard.uvue'
const msg = 'hello'
</script>
`)
  })

  it('keeps manual imports', async () => {
    const code = `<template><ChildCard /></template>
<script setup lang="ts">
import ChildCard from '@/components/ChildCard/ChildCard.uvue'
</script>
`
    expect(await transformVaporSFC(code, page, createContext())).toBeNull()
  })

  it('adds a script setup block when missing', async () => {
    const result = await transformVaporSFC('<template><ChildCard /></template>', page, createContext())
    expect(result)
      .toBe('<script setup>\nimport ChildCard from \'@/components/ChildCard/ChildCard.uvue\'\n</script>\n<template><ChildCard /></template>')
  })

  it('leaves non-SFC modules alone', async () => {
    expect(await transformVaporSFC('<template><ChildCard /></template>', '/app/page.ts', createContext())).toBeNull()
  })

  it('switches the plugin to a pre transform', async () => {
    const plugin = VitePluginComponents({ dirs: inputDir, dts: false })
    expect(plugin.enforce).toBe('pre')

    const code = '<template><ChildCard /></template>'
    const result = await (plugin.transform as (code: string, id: string) => Promise<string | null>)(code, page)
    expect(result).toContain('import ChildCard from')
    expect(result).toContain('@/components/ChildCard/ChildCard.uvue')
  })

  it('stays a post transform outside vapor', async () => {
    delete process.env.UNI_APP_X_DOM2
    expect(VitePluginComponents({ dts: false }).enforce).toBe('post')
  })
})
