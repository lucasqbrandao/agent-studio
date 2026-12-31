// Fonte única do uso das outras IAs: quando uma linha de CLI muda, muda no agente de ambiente e no atalho juntos. Prova por
// mutação: troca um valor de cada IA numa cópia de scripts/ias.mjs e confere que a troca chega ao agente daquela IA e à
// skill daquela IA no orquestrador, e que o valor antigo some dos dois.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { carregar } from "./manifesto.mjs";
import { agenteAmbiente, montarPlugin } from "./gerar.mjs";
import { contextoAmbiente, vistaDoAmbiente } from "./ambientes.mjs";
import { SKILLS_ATALHOS } from "./atalhos.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const SEDE = join(AQUI, "..");
const m = carregar(join(SEDE, "manifesto.json"));
const tj = JSON.parse(readFileSync(join(SEDE, "produtos", "tipos.json"), "utf8"));
const temporarias = [];
after(() => { for (const d of temporarias) rmSync(d, { recursive: true, force: true }); });

// Todo membro ativo das equipes, chave "ambiente/id".
const MEMBROS = m.ambientes.flatMap((amb) => amb.equipe.filter((p) => !p.parado).map((p) => ({ chave: `${amb.id}/${p.id}`, amb, p })));
const montar = (manifesto, { agenteAmbiente: agente, montarPlugin: plugin }, { contextoAmbiente: contexto, vistaDoAmbiente: vista }) => {
  const membros = manifesto.ambientes.flatMap((amb) => amb.equipe.filter((p) => !p.parado)
    .map((p) => [`${amb.id}/${p.id}`, agente(p, vista(manifesto, amb), SEDE, contexto(manifesto, tj, amb))]));
  return new Map([...membros, ...plugin(manifesto, SEDE)]);
};
const FUNCOES = [{ agenteAmbiente, montarPlugin }, { contextoAmbiente, vistaDoAmbiente }];
const ORIGINAL = montar(m, ...FUNCOES);
const membrosDe = (ia) => MEMBROS.filter((x) => x.p.fornecedor === ia).map((x) => x.chave);
const atalhoDe = (ia) => `plugin/orquestrador/skills/${SKILLS_ATALHOS[ia]}/SKILL.md`;

// Copia scripts/ (sem os testes) para uma pasta temporária nova, troca `de` por `para` em ias.mjs e monta os agentes e o
// plugin a partir da cópia. Cada mutação usa uma pasta própria: o cache de módulos do ESM é por URL.
async function montarComMutacao(de, para) {
  const raiz = mkdtempSync(join(tmpdir(), "ias-mutacao-"));
  temporarias.push(raiz);
  const copia = join(raiz, "scripts");
  cpSync(AQUI, copia, { recursive: true, filter: (origem) => !origem.endsWith(".test.mjs") });
  // sede.mjs lê os caminhos de manifesto.json, na pasta acima de scripts/; ambientes.mjs importa o gancho do orquestrador.
  cpSync(join(SEDE, "manifesto.json"), join(raiz, "manifesto.json"));
  mkdirSync(join(raiz, "plugin", "orquestrador"), { recursive: true });
  cpSync(join(SEDE, "plugin", "orquestrador", "hooks"), join(raiz, "plugin", "orquestrador", "hooks"), { recursive: true });
  const arq = join(copia, "ias.mjs");
  const texto = readFileSync(arq, "utf8");
  assert.ok(texto.includes(de), `ias.mjs não tem ${de}`);
  writeFileSync(arq, texto.replaceAll(de, para));
  const modulo = (nome) => import(pathToFileURL(join(copia, nome)).href);
  return montar(m, await modulo("gerar.mjs"), await modulo("ambientes.mjs"));
}

const CASOS = [
  { ia: "muse", de: "rascunho_pronto", para: "rascunho_MUTANTE" },
  { ia: "codex", de: "--approve-for-me", para: "--aprova-MUTANTE" },
  { ia: "copilot", de: "shell(git:*)", para: "shell(git:MUTANTE)" },
  { ia: "antigravity", de: "agy --mode", para: "agy --MUTANTE-mode" },
  { ia: "perplexity", de: "vai marcado como sem fonte", para: "vai marcado como MUTANTE" },
];

for (const { ia, de, para } of CASOS) {
  test(`fonte única (${ia}): trocar "${de}" em ias.mjs muda o agente e o atalho, e o valor antigo some`, async () => {
    // Quem chama o Codex pelo script travado não leva a linha no texto: os valores saem de ias.mjs na hora da chamada.
    const membros = membrosDe(ia).filter((rel) => !ORIGINAL.get(rel).includes("codex-travado.mjs"));
    assert.ok(membros.length, `nenhum membro do ${ia}`);
    const alvos = [...membros, atalhoDe(ia)];
    // Controle positivo: o valor está hoje em todos os alvos.
    for (const rel of alvos) assert.ok(ORIGINAL.get(rel)?.includes(de), `${rel} não tem ${de} antes da mutação`);
    const mutado = await montarComMutacao(de, para);
    for (const rel of alvos) {
      const texto = mutado.get(rel);
      assert.ok(texto.includes(para), `${rel}: a mutação não chegou`);
      assert.ok(!texto.includes(de), `${rel}: o valor antigo ficou (escrito fora de ias.mjs)`);
    }
  });
}

// Os nomes dos conectores que você instala vêm do manifesto (politicas.conectores), nunca do código.
test("conectores do manifesto: trocar o nome muda o agente e o atalho, e o nome antigo some", () => {
  const trocado = structuredClone(m);
  trocado.politicas.conectores = { perplexity: { servidor_mcp: "outra-pesquisa" }, muse: { comando: "outra-fila" } };
  const depois = montar(trocado, ...FUNCOES);
  for (const [ia, antigo, novo] of [["perplexity", "research-connector", "outra-pesquisa"], ["muse", "social-queue", "outra-fila"]]) {
    for (const rel of [...membrosDe(ia), atalhoDe(ia)]) {
      assert.ok(ORIGINAL.get(rel).includes(antigo), `${rel}: controle`);
      assert.ok(depois.get(rel).includes(novo), rel);
      assert.ok(!depois.get(rel).includes(antigo), `${rel}: o nome antigo ficou`);
    }
  }
});

// Linhas de comando das CLIs e textos medidos: literal só em ias.mjs entre os scripts que não são teste.
const LITERAIS = [
  "--skip-git-repo-check", "proceed-in-sandbox", "--dangerously-skip-permissions", "model_reasoning_effort", "--approve-for-me",
  "codex exec -C", "agy --mode", '"shell(git:*)"', '"shell(gh:*)"', "--allow-tool", "--deny-tool", "600000", "copilot -p",
  "--sandbox", "--dangerously-bypass-approvals-and-sandbox", "follow_up", "Leia o pedido completo", "<AAAAMMDD-HHMMSS>",
  "date +%Y%m%d-%H%M%S", "o que vier sem fonte vai marcado como sem fonte", "rascunho_pronto",
];

test("guarda de literal: os valores das outras IAs só aparecem em ias.mjs", () => {
  const fontes = readdirSync(AQUI).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs"));
  for (const lit of LITERAIS) {
    const onde = fontes.filter((f) => readFileSync(join(AQUI, f), "utf8").includes(lit));
    assert.deepEqual(onde, ["ias.mjs"], lit);
  }
});

// `import … from` e `export … from`: uma reexportação também cria dependência (e ciclo).
const importsDe = (arq) => [...readFileSync(join(AQUI, arq), "utf8").matchAll(/^(?:import|export)[^;]*?from\s+"([^"]+)"/gms)].map((x) => x[1]);

test("ias.mjs é folha (importa no máximo sede.mjs e manifesto.mjs) e atalhos.mjs não importa gerar.mjs: sem ciclo ESM", () => {
  const locais = importsDe("ias.mjs").filter((x) => x.startsWith("."));
  assert.ok(locais.length && locais.every((x) => ["./manifesto.mjs", "./sede.mjs"].includes(x)), locais.join(", "));
  assert.ok(!importsDe("atalhos.mjs").includes("./gerar.mjs"));
  assert.ok(importsDe("gerar.mjs").includes("./ias.mjs"));
  assert.ok(importsDe("atalhos.mjs").includes("./ias.mjs"));
});
