// Resolução do ambiente pela pasta da sessão: sobe da pasta atual até achar uma pasta registrada como ambiente, e o texto
// que o gancho põe nas instruções. Funções puras, sem imports e só com sintaxe TypeScript apagável, para o Node 24 importá-las
// direto nos testes de scripts/ e o gancho do plugin usá-las. Nunca lançam: entrada ruim é "fora de ambiente".
//
// Regras: "\" vira "/"; barras repetidas e a barra do fim saem; "." e ".." são resolvidos; a forma do MSYS (/c/...) vira
// c:/...; a comparação não diferencia maiúsculas (Windows); um prefixo só conta em fronteira de segmento (Newsroom2 não é
// Newsroom). A raiz dos ambientes sozinha, e qualquer pasta fora deles, não tem ambiente. Se dois ambientes casarem (um
// dentro do outro), vale o mais fundo.

export type Ambiente = { id: string; nome: string; pasta: string }

export function normalizarPasta(pasta: unknown): string | null {
  if (typeof pasta !== 'string' || !pasta.trim()) return null
  let p = pasta.trim().replace(/\\/g, '/')
  if (p.startsWith('//?/')) p = p.slice(4)
  const msys = /^\/([a-zA-Z])(\/|$)/.exec(p)
  if (msys) p = `${msys[1]}:/${p.slice(msys[0].length)}`
  const drive = /^([a-zA-Z]:)(\/|$)/.exec(p)
  if (!drive) return null
  const segmentos: string[] = []
  for (const s of p.slice(drive[0].length).split('/')) {
    if (!s || s === '.') continue
    if (s === '..') { segmentos.pop(); continue }
    segmentos.push(s)
  }
  return [drive[1], ...segmentos].join('/').toLowerCase()
}

export function ambienteDaPasta(pasta: unknown, tabela: unknown): Ambiente | null {
  try {
    const atual = normalizarPasta(pasta)
    if (atual === null || !Array.isArray(tabela)) return null
    let melhor: Ambiente | null = null
    let tamanho = -1
    for (const a of tabela) {
      if (!a || typeof a !== 'object' || typeof a.id !== 'string' || typeof a.nome !== 'string') continue
      const base = normalizarPasta(a.pasta)
      if (base === null) continue
      if ((atual === base || atual.startsWith(`${base}/`)) && base.length > tamanho) {
        melhor = { id: a.id, nome: a.nome, pasta: a.pasta }
        tamanho = base.length
      }
    }
    return melhor
  } catch {
    return null
  }
}

// O que o gancho acrescenta a cada pedido: invocar o Maestro e em qual ambiente a sessão está.
export function textoDoOrquestrador(cwd: unknown, tabela: unknown): string {
  let linha = 'Fora de ambiente: sem papéis'
  try {
    const a = ambienteDaPasta(cwd, tabela)
    if (a) linha = `Ambiente desta sessão: ${a.nome} (${a.pasta})`
  } catch {
    linha = 'Fora de ambiente: sem papéis'
  }
  return [
    'ORQUESTRADOR: no início de cada pedido do usuário, invoque a skill `orquestrador:maestro` e siga o que ela mandar.',
    linha,
  ].join('\n')
}
