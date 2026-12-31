import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { guiaMarkdown, montarGuias } from "./guias.mjs";

const SEDE = join(dirname(fileURLToPath(import.meta.url)), "..");
const ler = (rel) => readFileSync(join(SEDE, rel), "utf8").replace(/\r\n/g, "\n");
const tj = JSON.parse(ler("produtos/tipos.json"));
const guia = (id) => guiaMarkdown(tj.tipos.find((t) => t.id === id));

test("montarGuias: um guia por tipo, em produtos/guias/<id>.md", () => {
  const g = montarGuias(SEDE);
  assert.deepEqual(g.map(([rel]) => rel), tj.tipos.map((t) => `produtos/guias/${t.id}.md`));
  for (const [, md] of g) assert.ok(md.length > 200);
});

test("os guias gravados em produtos/guias são iguais aos que o gerador monta", () => {
  const diferentes = montarGuias(SEDE).filter(([rel, texto]) => ler(rel) !== texto.replace(/\r\n/g, "\n")).map(([rel]) => rel);
  assert.deepEqual(diferentes, [], "rode node scripts/gerar.mjs");
});

test("todo guia tem as seções que os agentes leem, e nenhum diz 'cada publicação'", () => {
  for (const t of tj.tipos) {
    const md = guia(t.id);
    for (const s of ["## Tecnologia", "## Caminho", "## Só o fundador", "## Botão de parar tudo"]) assert.ok(md.includes(s), `${t.id}: ${s}`);
    assert.ok(md.includes("estado/parar-tudo"), t.id);
    assert.doesNotMatch(md, /cada publicação/, t.id);
  }
});

test("guia: etapa com entrega e parada em negrito, modos e nenhum papel nem dono", () => {
  const pub = guia("publicacao");
  assert.match(pub, /1\. \*\*Pauta\*\*\. Entrega: /);
  assert.match(pub, /5\. \*\*Publicação\*\*\.[^\n]*Entrega: [^\n]*\*\*Parada: o fundador aprova o que sai em nome dele\.\*\*/);
  assert.match(pub, /## Modos/);
  assert.match(pub, /\*\*Patrocínios\*\*[\s\S]*Marcar o texto patrocinado como publicidade\./);
  assert.doesNotMatch(guia("loja-virtual"), /## Modos/);
  for (const t of tj.tipos) {
    const md = guia(t.id);
    assert.ok(md.includes("Quem faz cada etapa é a equipe do ambiente do produto"), t.id);
    assert.doesNotMatch(md, /Dono:|## Papéis|## Sempre disponíveis/, t.id);
  }
});
