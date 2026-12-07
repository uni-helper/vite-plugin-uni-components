import type { Plugin } from 'vite'
import type { Options, PublicPluginAPI } from './types'
import { existsSync } from 'node:fs'
import process from 'node:process'
import chokidar from 'chokidar'
import { createFilter } from 'vite'
import { Context } from './context'
import transformVaporSFC from './transforms/vapor'
import { parseId, shouldTransform, stringifyComponentImport } from './utils'

export default function VitePluginComponents(options: Options = {}): Plugin & { api: PublicPluginAPI } {
  // uni-app-x 蒸汽模式在编译模板时解析组件。导入必须先于 uni 的 uvue 编译器。
  const vapor = process.env.UNI_APP_X_DOM2 === 'true'
  const filter = createFilter(
    options.include || [
      /\.(vue|uvue)($|\?)/,
    ],
    options.exclude || [/[\\/]node_modules[\\/]/, /[\\/]\.git[\\/]/, /[\\/]\.nuxt[\\/]/],
  )
  const ctx: Context = new Context(options)

  return {
    name: 'vite-plugin-uni-components',
    enforce: vapor ? 'pre' : 'post',
    api: {
      async findComponent(name, filename) {
        return await ctx.findComponent(name, 'component', filename
          ? [filename]
          : [])
      },
      stringifyImport(info) {
        return stringifyComponentImport(info, ctx)
      },
    },
    configResolved(config) {
      ctx.setRoot(config.root)
      ctx.sourcemap = true

      if (ctx.options.dts) {
        ctx.searchGlob()
        if (!existsSync(ctx.options.dts))
          ctx.generateDeclaration()
      }

      if (ctx.options.dumpComponentsInfo && ctx.dumpComponentsInfoPath) {
        if (!existsSync(ctx.dumpComponentsInfoPath))
          ctx.generateComponentsJson()
      }

      if (config.build.watch && config.command === 'build')
        ctx.setupWatcher(chokidar.watch(ctx.options.globs))
    },
    configureServer(server) {
      ctx.setupViteServer(server)
    },
    async transform(code, id) {
      if (vapor) {
        const { path, query } = parseId(id)
        // The change applies to the whole SFC only. Skip `?vue&type=` sub requests.
        if (Object.keys(query).length)
          return null
        const result = await transformVaporSFC(code, path, ctx)
        if (result)
          ctx.generateDeclaration()
        return result
      }
      if (!shouldTransform(code) || !filter(id))
        return null
      try {
        const result = await ctx.transform(code, id)
        ctx.generateDeclaration()
        ctx.generateComponentsJson()
        return result
      }
      catch (e) {
        this.error(e as string)
      }
    },
  }
}

export * from './types'
export { camelCase, kebabCase, pascalCase } from './utils'
