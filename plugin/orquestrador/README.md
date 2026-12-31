# orquestrador

Plugin do Claude Code, parte do Agent Studio. Não tem botão, menu, comando, ferramenta nem trava: vale em toda sessão.

- A cada pedido, o gancho põe nas instruções da sessão uma linha para o Claude invocar a skill `orquestrador:maestro` e diz o ambiente: "Ambiente desta sessão: <nome> (<pasta>)" ou "Fora de ambiente: sem papéis".
- O ambiente sai da pasta da sessão (guardada no início da sessão e de novo depois de `/clear`, `/resume` e `/branch`): sobe da pasta até achar uma pasta de ambiente, sem diferenciar maiúsculas e só em fronteira de pasta (`Newsroom2` não é `Newsroom`). A raiz dos ambientes sozinha, e qualquer pasta fora deles, é "fora de ambiente". Qualquer erro também é "fora de ambiente": o gancho nunca derruba a sessão.
- Dentro de um ambiente, a skill `orquestrador:maestro` delega aos papéis da pasta (`<pasta>/.claude/agents`, gerados com `node scripts/gerar.mjs ambientes --raiz <pasta dos ambientes>`). Fora, atende como sessão comum e usa os atalhos de IA direto, depois do portão de memória.
- Atalhos de IA: `orquestrador:antigravity`, `orquestrador:github-copilot`, `orquestrador:codex`, `orquestrador:perplexity` e `orquestrador:muse`. Dentro de um ambiente são a última opção.

Escrito à mão: `.claude-plugin/plugin.json`, `hooks/hooks.json`, `hooks/register.tsx`, `hooks/ambiente.ts`, `hooks/casos-pasta.ts`, `types/` e este README. Gerado por `node scripts/gerar.mjs` (não edite): `skills/` e `hooks/ambientes.gerado.ts`. O catálogo do plugin é `../.claude-plugin/marketplace.json`, também gerado, para `claude plugin marketplace add <repositório>/plugin`.

`hooks/ambiente.ts` usa só TypeScript apagável e nenhum import, para o Node 24 o importar direto nos testes de `scripts/`. O módulo do gancho (`hooks/register.tsx`) roda dentro do Claude Code e não é coberto pelos testes deste repositório.
