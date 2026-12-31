# Guia do tipo: Loja virtual

Gerado de `produtos/tipos.json` por `node scripts/gerar.mjs`; não edite à mão.

Loja com catálogo, carrinho e checkout.

## Tecnologia

Aplicação web do próprio repositório; o pagamento é de um provedor externo.

Quem faz cada etapa é a equipe do ambiente do produto (AGENTS.md da pasta).

## Caminho

1. **Catálogo**. Entrega: Produtos, preços e estoque conferidos.
2. **Checkout**. Entrega: Fluxo de compra testado com dados falsos.
3. **Revisão**. Entrega: Parecer do revisor sobre o diff e os testes.
4. **Publicação**. Entrega: Versão em produção e como voltar. **Parada: o fundador confirma antes de mudar preço, estoque ou promoção.**

## Só o fundador

- Conta de pagamento e chaves do provedor.
- Preços e promoções em produção.

Em todo tipo, também: abrir ou fechar produto, criar contas e fazer login, qualquer gasto, dado pessoal de cliente, apagar sem volta, e e-mail, convite, mensagem, comentário, resposta e compartilhamento em nome dele.

Nunca, por ninguém: digitar senhas e fazer pagamentos.

## Botão de parar tudo

Antes de qualquer ação automática que este guia libera (publicar, postar, ir ao ar, enviar, levar para produção), confira se existe o arquivo `C:/agent-studio/hq/estado/parar-tudo`. Se existir, não faça a ação: pare e avise quem te acionou.
