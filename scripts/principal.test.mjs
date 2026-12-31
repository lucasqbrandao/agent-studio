import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, rmdirSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ehPrincipal } from "./principal.mjs";

const pasta = dirname(fileURLToPath(import.meta.url));
const roda = (raiz, script, ...args) => {
  const r = spawnSync(process.execPath, [join(raiz, "scripts", script), ...args], { encoding: "utf8" });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
};

test("principal: script chamado por uma junção responde igual ao chamado direto", () => {
  const temp = mkdtempSync(join(tmpdir(), "principal-"));
  const elo = join(temp, "elo");
  symlinkSync(join(pasta, ".."), elo, "junction");
  try {
    // Chamadas que só leem ou só recusam: nenhuma grava nem chama IA.
    for (const [script, ...args] of [["manifesto.mjs", "validar"], ["capacidade.mjs"], ["handoff.mjs"], ["registro.mjs"], ["gerar.mjs", "ambientes"], ["parar-tudo.mjs", "estado"]]) {
      const direto = roda(join(pasta, ".."), script, ...args), porElo = roda(elo, script, ...args);
      assert.notEqual(porElo.stdout + porElo.stderr, "", `${script} por junção não disse nada`);
      assert.deepEqual(porElo, direto, script);
    }
  } finally {
    rmdirSync(elo); // tira só a junção, nunca o que ela aponta
    rmSync(temp, { recursive: true, force: true });
  }
});

test("principal: módulo importado, sem argumento ou com argumento que não é arquivo não é o principal", () => {
  const url = pathToFileURL(join(pasta, "principal.mjs")).href;
  assert.equal(ehPrincipal(url, join(pasta, "principal.mjs")), true);
  assert.equal(ehPrincipal(url, join(pasta, "sede.mjs")), false);
  assert.equal(ehPrincipal(url, undefined), false);
  assert.equal(ehPrincipal(url, join(pasta, "nao-existe.mjs")), false);
});

test("principal: todo script de linha de comando usa ehPrincipal", () => {
  for (const f of readdirSync(pasta).filter((x) => x.endsWith(".mjs") && !x.endsWith(".test.mjs") && x !== "principal.mjs")) {
    assert.doesNotMatch(readFileSync(join(pasta, f), "utf8"), /process\.argv\[1\]/, f);
  }
});
