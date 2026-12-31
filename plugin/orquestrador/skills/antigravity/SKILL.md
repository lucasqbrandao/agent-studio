---
name: "antigravity"
description: "Atalho do Orquestrador para o Antigravity (Gemini): imagem, vídeo e o Google Drive, Docs, Sheets e Agenda. Dentro de um ambiente, atalho é a última opção: primeiro um papel do ambiente (pela skill orquestrador:maestro), e o fundador é avisado de que ele foi usado e por quê; fora de ambiente, pode usar direto."
---

# Antigravity (atalho do Orquestrador)

**Quando usar.** Pedido de imagem, vídeo ou do Google Drive, Docs, Sheets e Agenda. **Atalho, última opção dentro de um ambiente:** primeiro um papel do ambiente, pelo ciclo da skill orquestrador:maestro; use este atalho só quando nenhum papel do ambiente cobre a chamada ao Antigravity. Fora de ambiente não há papéis: use direto, depois do portão de memória da skill orquestrador:maestro. Quem o usa é o Maestro, na sessão principal, sem delegação: você (o Claude) chama o Antigravity direto e devolve o resultado ao fundador. Ao usar, diga ao fundador, numa linha, que usou o atalho e por quê (que chamada nenhum papel do ambiente cobria).

**Ambiente.** Dentro de um ambiente, o pedido é de um produto dele (ficha em C:/agent-studio/hq/produtos/<produto>.md). Pedido de produto de outro ambiente: não chame o Antigravity; diga ao fundador em qual pasta abrir a sessão. Nenhum dado de cliente vai ao Antigravity (POLITICAS-GERAIS, item 18). **Botão de parar tudo.** Antes de chamar, confira se existe o arquivo C:/agent-studio/hq/estado/parar-tudo; se existir, não peça ao Antigravity nada que publique, poste, envie ou vá ao ar.

**Cota.** Antes da chamada, rode o portão de memória e cota da empresa (capacidade.mjs) com `--ia antigravity`, como a seção 2 da skill orquestrador:maestro mostra. Chame o Antigravity só se a decisão trouxer `rodar: true` e `fornecedor: "antigravity"`, com o modelo e o esforço da decisão no lugar dos da linha; senão, faça o que a mesma seção manda. Se o Antigravity responder que está sem cota ou no limite, não tente de novo: faça você mesmo e diga ao fundador que fez no lugar dele.

**Segredos e envio em nome do fundador.** Nunca leia nem digite senha, token, chave ou código de login, e nunca pague, transfira ou compre; nada disso vai ao Antigravity. E-mail, mensagem, convite, comentário, resposta, compartilhamento e publicação em nome do fundador só com o ok do fundador no chat, dado antes da chamada para aquela ação. Sem esse ok, o pedido manda o Antigravity devolver o rascunho, sem enviar.

**Como passar o pedido.** Nunca ponha o texto do pedido entre aspas na linha de comando. Grave o pedido inteiro em C:/agent-studio/hq/estado/tmp/atalho-antigravity-<AAAAMMDD-HHMMSS>.txt com a ferramenta Write (não com o Bash); `<AAAAMMDD-HHMMSS>` é a data e a hora de agora (obtenha com `date +%Y%m%d-%H%M%S`; só dígitos e hífen). O pedido tem sempre esta ordem. Primeiro este parágrafo, copiado sem mudar: "Regra de segredos, para você que roda sem as travas do Claude: Nunca leia nem imprima `.env`, arquivos de login ou de autenticação, cookies, tokens, chaves, `~/.ssh`, `~/.codex` (os arquivos de login do Codex), `dados/`, `copias/` nem `~/.claude`.". Logo depois, esta frase, copiada sem mudar: "Não pague, não compre e não transfira nada, e não digite senha nem código de login. Não mande e-mail, mensagem, convite, comentário ou resposta, não compartilhe e não publique em nome do fundador, a não ser que este pedido diga que ele autorizou aquela ação." Depois vem a tarefa do fundador, dizendo o que ele autorizou (ou não) enviar em nome dele. A linha de comando só manda o Antigravity ler esse arquivo. Depois da chamada, tenha ela dado certo ou não, apague o arquivo numa chamada à parte: `rm -f 'C:/agent-studio/hq/estado/tmp/atalho-antigravity-<AAAAMMDD-HHMMSS>.txt'`.

`<PASTA_DA_SESSAO>` é a pasta da sessão (a saída de `pwd -W`).

**Chamada.** Rode, pela ferramenta Bash, com o timeout em 600000, uma das duas linhas abaixo. Rode o comando do agy sozinho, numa chamada só dele: não encadeie outro comando na mesma linha.

**Com Google** (o pedido precisa do Drive, Docs, Sheets ou Agenda): o agy roda sem pedir permissão, como nos papéis.

```bash
agy --mode auto --sandbox --dangerously-skip-permissions --model gemini-4-neon --effort medium --add-dir '<PASTA_DA_SESSAO>' -p "Leia o pedido completo no arquivo C:/agent-studio/hq/estado/tmp/atalho-antigravity-<AAAAMMDD-HHMMSS>.txt e siga-o como se estivesse escrito aqui."
```

Para o Google, o pedido manda o agy usar as skills dos plugins oficiais do Antigravity (gdrive, gdocs, gsheets, gcalendar), seguindo o SKILL.md de cada uma: o setup uma vez e depois o comando puro. Não use os servidores MCP workspace-*. Se a skill disser que falta entrar na conta, volte com isso: quem entra é o fundador, no Antigravity.

Nesta forma o agy não pede permissão: por isso a trava de envio acima vai escrita no pedido, e e-mail, convite, mensagem, compartilhamento e publicação só saem com o ok do fundador no chat.

**Sem Google** (imagem, vídeo ou outro pedido que não use o Google): a forma de sandbox (as ferramentas do agy rodam presas na sandbox), sem a flag que dispensa permissões.

```bash
agy --mode auto --sandbox --settings '{"toolPermission":"proceed-in-sandbox"}' --model gemini-4-neon --effort medium --add-dir '<PASTA_DA_SESSAO>' -p "Leia o pedido completo no arquivo C:/agent-studio/hq/estado/tmp/atalho-antigravity-<AAAAMMDD-HHMMSS>.txt e siga-o como se estivesse escrito aqui."
```

Devolva ao fundador a resposta do Antigravity, dizendo que veio dele; se fez no lugar dele, diga isso.
