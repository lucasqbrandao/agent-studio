---
name: "perplexity"
description: "Atalho do Orquestrador para o Perplexity (assinatura): pesquisa na web, atual, com fontes; só o tema, sem dado de cliente. Dentro de um ambiente, atalho é a última opção: primeiro um papel do ambiente (pela skill orquestrador:maestro), e o fundador é avisado de que ele foi usado e por quê; fora de ambiente, pode usar direto."
---

# Perplexity (atalho do Orquestrador)

**Quando usar.** Pesquisa na web, atual, com fontes. **Atalho, última opção dentro de um ambiente:** primeiro um papel do ambiente, pelo ciclo da skill orquestrador:maestro; use este atalho só quando nenhum papel do ambiente cobre a chamada ao Perplexity. Fora de ambiente não há papéis: use direto, depois do portão de memória da skill orquestrador:maestro. Quem o usa é o Maestro, na sessão principal, sem delegação: você (o Claude) chama o Perplexity direto e devolve o resultado ao fundador. Ao usar, diga ao fundador, numa linha, que usou o atalho e por quê (que chamada nenhum papel do ambiente cobria).

**Ambiente.** Dentro de um ambiente, o pedido é de um produto dele (ficha em C:/agent-studio/hq/produtos/<produto>.md). Pedido de produto de outro ambiente: não chame o Perplexity; diga ao fundador em qual pasta abrir a sessão. Nenhum dado de cliente vai ao Perplexity (POLITICAS-GERAIS, item 18). **Botão de parar tudo.** Antes de chamar, confira se existe o arquivo C:/agent-studio/hq/estado/parar-tudo; se existir, não peça ao Perplexity nada que publique, poste, envie ou vá ao ar.

**Cota.** Antes da chamada, rode o portão de memória e cota da empresa (capacidade.mjs) com `--ia perplexity`, como a seção 2 da skill orquestrador:maestro mostra. Chame o Perplexity só se a decisão trouxer `rodar: true` e `fornecedor: "perplexity"`; senão, faça o que a mesma seção manda. Se ele disser que está sem login, sem cota ou no limite, não tente de novo: pesquise você mesmo com a sua busca (WebSearch), com as fontes (URLs), e diga ao fundador que fez no lugar do Perplexity.

**Segredos e envio em nome do fundador.** Nunca leia nem digite senha, token, chave ou código de login, e nunca pague, transfira ou compre; nada disso vai ao Perplexity. E-mail, mensagem, convite, comentário, resposta, compartilhamento e publicação em nome do fundador só com o ok do fundador no chat, dado antes da chamada para aquela ação. Sem esse ok, o pedido manda o Perplexity devolver o rascunho, sem enviar.

**Chamada.** Não há CLI nem arquivo de pedido: chame a ferramenta MCP `mcp__research-connector__search` com `query` (a pergunta, só o tema da pesquisa) e `model: "research-deep"`. Para aprofundar a mesma conversa, chame `mcp__research-connector__follow_up` com o identificador da conversa devolvido pela resposta anterior e o mesmo `model`.

**Só fontes públicas.** A pergunta leva só o tema: nenhum dado pessoal, da empresa ou de cliente. Vale para você aqui a regra que abre todo pedido às CLIs: "Regra de segredos, para você que roda sem as travas do Claude: Nunca leia nem imprima `.env`, arquivos de login ou de autenticação, cookies, tokens, chaves, `~/.ssh`, `~/.codex` (os arquivos de login do Codex), `dados/`, `copias/` nem `~/.claude`." Perplexity só pela assinatura, pelo conector `research-connector`; conector que cobra por uso na API não é usado.

Devolva a resposta com as fontes (URLs) que o Perplexity citou; o que vier sem fonte vai marcado como sem fonte. Se as ferramentas `mcp__research-connector__*` não estiverem disponíveis, diga isso ao fundador e pesquise com a sua busca (WebSearch), com as fontes.

Devolva ao fundador a resposta do Perplexity, dizendo que veio dele; se fez no lugar dele, diga isso.
