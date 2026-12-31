// Conferência comum dos testes: o passo "Botão de parar tudo, antes da chamada" de um agente que chama uma CLI.
import assert from "node:assert/strict";
import { conferePararTudo, pararTudoConferido, pararTudoAcionado } from "../gerar.mjs";

export const exigePassoAntesDaChamada = (t, id, sede) => {
  const par = t.split("\n").find((l) => l.startsWith("**Botão de parar tudo, antes da chamada.**"));
  assert.ok(par, `${id}: sem o passo "Botão de parar tudo, antes da chamada"`);
  assert.ok(par.includes(`rode \`${conferePararTudo(sede)}\``), `${id}: sem o comando de conferência`);
  assert.ok(par.includes(`"${pararTudoConferido(sede)}"`), `${id}: sem o parágrafo do livre`);
  assert.ok(par.includes(`"${pararTudoAcionado(sede)}"`), `${id}: sem o parágrafo do acionado`);
  assert.ok(par.includes("Se sair `existe`, `acionado` ou qualquer outra coisa, ou se a conferência for negada ou der erro, trate como acionado"), id);
  assert.ok(par.includes('"parar-tudo acionado"'), id);
  assert.ok(par.includes("não traz negação por regra de comando") || par.includes("linha do botão acionado (abaixo)"), id);
};
