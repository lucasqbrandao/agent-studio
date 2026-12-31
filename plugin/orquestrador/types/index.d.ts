export type PastaDaSessao = string | null

declare module 'claude-code' {
  interface PluginState {
    orquestrador: { cwd: PastaDaSessao }
  }
}
