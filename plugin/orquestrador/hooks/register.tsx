import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { textoDoOrquestrador } from './ambiente'
import { AMBIENTES } from './ambientes.gerado'

// Orquestrador: sem menu, sem comando, sem ferramenta, sem trava e sem estado de modo. O gancho só guarda a pasta da sessão
// e, a cada pedido, diz ao modelo para invocar a skill orquestrador:maestro e em qual ambiente a sessão está. Qualquer erro
// vira "fora de ambiente": o gancho nunca derruba a sessão.

// A pasta da sessão. $.state zera em /clear, /resume e /branch; o classic.SessionStart dessas três a grava de novo.
const cwdAtom = atom({ plugin: 'orquestrador', key: 'cwd' } as const, null)

async function guardar($: EngineInterface, cwd: unknown) {
  try {
    if (typeof cwd === 'string' && cwd) await update($, cwdAtom, () => cwd)
  } catch {
    // sem pasta guardada, a sessão fica fora de ambiente
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await guardar($, e.cwd)
    return next(e)
  })

  on('classic.SessionStart', { source: ['clear', 'resume', 'fork'] }, async ($, e, next) => {
    await guardar($, (e as { cwd?: unknown }).cwd)
    return next(e)
  })

  // Tudo dentro de try: se algo do gancho falhar, o pedido segue como veio.
  on('prompt.compose', async ($, e, next) => {
    const composto = await next(e)
    try {
      let cwd: unknown = null
      try {
        cwd = await read($, cwdAtom)
      } catch {
        cwd = null
      }
      const anteriores = Array.isArray(composto.sections) ? composto.sections : []
      return {
        ...composto,
        sections: [
          ...anteriores,
          { id: 'orquestrador:ambiente', text: textoDoOrquestrador(cwd, AMBIENTES), scope: 'session' as const },
        ],
      }
    } catch {
      return composto
    }
  })
}
