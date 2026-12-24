import { load, dump } from 'js-yaml'
import { parseConfig } from './parseConfig'
import type { ParseResult } from './parseConfig'
import type { Config } from './types'

// The config file is the stored Config written as YAML. JSON is valid YAML, so it reads too.
export function importConfigText(source: string): ParseResult {
  let parsed: unknown
  try {
    parsed = load(source)
  } catch (e) {
    return { config: null, warnings: [`Could not read the file as YAML: ${e instanceof Error ? e.message : String(e)}`] }
  }
  return parseConfig(parsed)
}

// The Home Assistant token is a secret, so it stays out of the file unless asked for.
export function exportConfigText(config: Config, options: { includeToken?: boolean } = {}): string {
  const out: Config = {
    ...config,
    ...(config.homeAssistant && {
      homeAssistant: { ...config.homeAssistant, token: options.includeToken ? config.homeAssistant.token : '' },
    }),
  }
  return dump(out, { indent: 2, lineWidth: 120, noRefs: true })
}

export function downloadConfig(config: Config, options: { includeToken?: boolean } = {}): void {
  const blob = new Blob([exportConfigText(config, options)], { type: 'text/yaml' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'yardbird.yaml'
  a.click()
  URL.revokeObjectURL(url)
}
