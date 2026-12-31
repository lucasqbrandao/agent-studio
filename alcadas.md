# Alçadas: quem decide o quê

Prevalece sobre qualquer outro texto da empresa e dos produtos.

| Quem decide | O quê |
|---|---|
| **O time, sozinho** | Branch, código, testes, revisão cruzada entre agentes, commit, banco local, áreas de trabalho (git worktree) |
| **O Maestro**, depois de testes e da revisão por outro agente | Autorizar merge e push (quem executa é o papel do Copilot), decidir o deploy, migração em produção com volta ensaiada, instalar ferramenta gratuita, criar e dispensar agentes, apagar arquivos temporários da empresa depois de conferir que não contêm dados de clientes |
| **Automático**, com a trava de cada ação antes e o botão de parar tudo | Publicações e posts que o guia do tipo de produto libera |
| **Só o fundador**, sempre pelo Maestro | Abrir ou fechar um produto; criar contas e fazer login; gastar dinheiro; mexer em dados pessoais de clientes; apagar sem volta qualquer outra coisa (código, histórico, contas); e-mail, convite, mensagem, comentário, resposta e compartilhamento em nome dele |

**Situações extraordinárias.** O Maestro não resolve sozinho e leva ao fundador: (1) incidente em produção; (2) segredo, credencial ou permissão; (3) migração ou deploy em produção fora do roteiro; (4) ação sem volta; (5) mudança que toca autenticação ou dado de cliente.

**Merge e push.** Vão ao papel do Copilot do ambiente, depois do ok do Maestro, com o resultado dos testes e a revisão de outro agente anexados. Em ambiente sem esse papel, o Maestro leva o pedido ao fundador. O Maestro não faz merge nem push por conta própria.

## Nunca, por ninguém

- Ler ou digitar senhas, tokens, chaves ou códigos de login.
- Fazer pagamentos, transferências ou compras.

Quando um passo exigir credencial, o Maestro pede ao fundador uma ação pontual e segue depois dela.

## Quando o próprio ambiente barra

Se as permissões do Claude Code barrarem uma ação que a alçada permite, o agente para e avisa quem o acionou; o Maestro relata ao fundador. Nenhum agente contorna a trava por outra ferramenta nem aprova o pedido de permissão de outro.

## Autonomia máxima e botão de parar tudo

- **Botão de parar tudo:** enquanto existir o arquivo `estado/parar-tudo` na sede, nenhum agente faz ação automática. O fundador o aciona pelo Maestro, com `node scripts/parar-tudo.mjs parar "<motivo>"`; para voltar, `node scripts/parar-tudo.mjs liberar`. O botão age sempre na sede, mesmo rodado de uma área de trabalho.
- **Trava antes de publicar:** antes de cada post ou envio, o membro de trava do ambiente confere direito autoral, aviso de publicidade e veracidade. Sem membro de trava, nada sai. A trava não substitui o ok do fundador para falar em nome dele.
- **Guias por tipo:** `produtos/guias/<tipo>.md` dizem, para cada tipo de produto, onde ainda há parada do fundador.
