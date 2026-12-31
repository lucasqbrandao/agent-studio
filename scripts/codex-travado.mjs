// Chama o Codex com a trava de leitura, para os papéis do Codex de ambiente com trava_leitura_codex. Existe porque um gancho
// do ambiente pode barrar comando que cite uma pasta reservada: a linha do agente leva só o id do papel e os arquivos do
// pedido e da resposta, e as pastas negadas saem daqui, do manifesto desta sede.
// Uso: node scripts/codex-travado.mjs <id do papel> <arquivo do pedido> <arquivo da resposta> [-m <modelo>] [-e <esforço>]
// Sem shell no meio: o codex.js do npm é carregado neste mesmo processo, que fica no lugar do `codex` de sempre (mesmo PID
// para acompanhar e encerrar, mesma saída, mesma entrada e mesmo código de saída).
import { lstatSync, mkdirSync, readFileSync, readdirSync, rmdirSync, statSync, unlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ehPrincipal } from "./principal.mjs";
import { argumentosCodexTravado } from "./ias.mjs";
import { ESFORCOS, ESFORCO_MAXIMO_MODELO, MODELOS } from "./manifesto.mjs";
import { entradaNpm } from "./uso.mjs";

const USO = "uso: codex-travado.mjs <id do papel> <arquivo do pedido> <arquivo da resposta> [-m <modelo>] [-e <esforço>]";

// O Python não roda na sandbox do Codex: ao tentar rodar o teste antes de criar o programa, ele leva "Acesso negado" e para,
// porque o pedido manda parar no que pede aprovação. Quem roda os testes é o agente que chamou.
const AVISO_SANDBOX = "Nesta sandbox o Python não roda: não tente rodá-lo nem rodar os testes, e não trate isso como bloqueio. Crie todos os arquivos pedidos, sem deixar nenhum para depois, e diga na resposta que os testes ficam para quem chamou.";

const ehPasta = (caminho) => statSync(caminho, { throwIfNoEntry: false })?.isDirectory() === true;

// Os argumentos do codex, sem o nome dele. Lança, antes de qualquer chamada, se algo não for o previsto.
export function montarChamada(m, [id, pedido, resposta, ...opcoes], existe = ehPasta) {
  if ([id, pedido, resposta].some((v) => !v || v.startsWith("-"))) throw new Error(USO);
  const achados = m.ambientes.filter((a) => a.trava_leitura_codex === true).flatMap((a) => a.equipe
    .filter((p) => p.id === id && p.fornecedor === "codex" && p.parado === undefined && p.git === undefined && p.pastas?.length === 1)
    .map((p) => [a, p]));
  if (achados.length > 1) throw new Error(`papel ${JSON.stringify(id)} existe em mais de um ambiente com trava_leitura_codex (${achados.map(([a]) => a.id).join(", ")}): este script recebe só o id e não teria como saber qual; o codex não foi chamado`);
  if (!achados.length) throw new Error(`papel ${JSON.stringify(id)} não é um papel do Codex, ativo e sem git, de ambiente com trava_leitura_codex`);
  const [[ambiente, papel]] = achados;
  if (!ambiente.pastas_so_claude?.length) throw new Error(`ambiente ${ambiente.id} sem pastas_so_claude: não há o que travar`);

  const dadas = {};
  for (let i = 0; i < opcoes.length; i += 2) {
    const [flag, valor] = [opcoes[i], opcoes[i + 1]];
    if ((flag !== "-m" && flag !== "-e") || Object.hasOwn(dadas, flag) || !valor) throw new Error(`argumento a mais ou inválido: ${flag}\n${USO}`);
    dadas[flag] = valor;
  }
  const modelo = dadas["-m"] ?? papel.modelo;
  const esforco = dadas["-e"] ?? papel.esforco;
  if (!MODELOS.codex.includes(modelo)) throw new Error(`modelo fora da tabela do Codex: ${modelo}`);
  if (!ESFORCOS.codex.includes(esforco)) throw new Error(`esforço fora da lista do Codex: ${esforco}`);
  const teto = ESFORCO_MAXIMO_MODELO[modelo];
  if (teto && ESFORCOS.codex.indexOf(esforco) > ESFORCOS.codex.indexOf(teto)) throw new Error(`esforço ${esforco} acima do máximo de ${modelo} (${teto})`);

  const raiz = `${m.caminhos.ambientes}/${ambiente.pasta}`;
  const absoluta = (pasta) => `${raiz}/${pasta.replaceAll("\\", "/")}`;
  const escrita = absoluta(papel.pastas[0]);
  // A lista negada tem de ser a mesma para todos os papéis do Codex: no codex 0.166 a negação grava ACL persistente para o
  // grupo da sandbox. Medido: depois de um papel negar uma pasta, outro papel perdia uma subpasta dela, e uma entrada "read"
  // não limpava. Restrição de um papel só fica na regra escrita.
  const negadas = ambiente.pastas_so_claude.map(absoluta);
  // Falha fechada: a sandbox não nega uma pasta que não está lá, e o nome errado passaria sem aviso.
  const faltam = negadas.filter((pasta) => !existe(pasta));
  if (faltam.length) throw new Error(`pasta negada não existe: ${faltam.join(", ")}; o codex não foi chamado`);
  const args = argumentosCodexTravado({ pasta: escrita, modelo, esforco, negadas, resposta, pedido });
  return [...args.slice(0, -1), `${args.at(-1)} ${AVISO_SANDBOX}`];
}

// A forma da trava (perfil de permissões em -c) foi provada no 0.166.0; antes dele, ou sem saber a versão, não há chamada.
const VERSAO_MINIMA = [0, 166, 0];
export function conferirVersao(arquivo) {
  let versao;
  try { versao = JSON.parse(readFileSync(arquivo, "utf8"))?.version; } catch { versao = undefined; }
  const partes = typeof versao === "string" ? /^(\d+)\.(\d+)\.(\d+)$/.exec(versao)?.slice(1).map(Number) : undefined;
  const diferenca = partes?.map((n, i) => n - VERSAO_MINIMA[i]).find((d) => d !== 0) ?? 0;
  if (!partes || diferenca < 0) {
    throw new Error(`o codex precisa ser ${VERSAO_MINIMA.join(".")} ou maior (lido: ${JSON.stringify(versao) ?? "nada"}, de ${arquivo}); o codex não foi chamado`);
  }
}

// Pasta temporária própria do papel (medido no codex 0.166): com ":tmpdir" na %TEMP% do Windows, de 55 mil arquivos,
// a sandbox regrava as permissões da pasta inteira a cada comando, os processos se acumulam e o codex trava (3 de 3).
// Com uma pasta pequena, a mesma tarefa terminou 2 de 2. Ela fica pequena porque o que tem mais de 24 h sai no começo; o
// recente fica, porque outra execução do mesmo papel pode estar em andamento.
const VALIDADE_MS = 24 * 60 * 60 * 1000;

// Apaga, por melhor esforço, o que há dentro da pasta com mais de 24 h. Link e junção são tirados sem serem seguidos.
export function limparTemporaria(pasta, agora = Date.now()) {
  let nomes;
  try { nomes = readdirSync(pasta); } catch { return; }
  for (const nome of nomes) {
    const caminho = join(pasta, nome);
    try {
      // A idade é lida antes de descer: apagar o que há dentro renova a data da pasta.
      const st = lstatSync(caminho);
      const antigo = agora - st.mtimeMs > VALIDADE_MS;
      if (st.isDirectory()) {
        limparTemporaria(caminho, agora);
        if (antigo) rmdirSync(caminho); // falha se sobrou algo recente, e a pasta fica
      } else if (antigo) {
        unlinkSync(caminho);
      }
    } catch { /* o que não sair agora fica para a próxima */ }
  }
}

// Cria <sede>/estado/tmp/codex-temp/<id> e devolve o caminho no formato do sistema. Arquivo ou link no lugar: não há chamada.
function prepararTemporaria(sede, id) {
  const base = resolve(sede, "estado", "tmp", "codex-temp");
  const pasta = join(base, id);
  try {
    for (const caminho of [base, pasta]) {
      try { mkdirSync(caminho, { recursive: true }); } catch (e) { if (e.code !== "EEXIST") throw e; }
      const st = lstatSync(caminho);
      if (!st.isDirectory()) throw new Error(st.isSymbolicLink() ? "é link ou junção" : "não é pasta");
    }
  } catch (e) {
    throw new Error(`pasta temporária do Codex recusada (${pasta}): ${e.message}; o codex não foi chamado`);
  }
  limparTemporaria(pasta);
  return pasta;
}

async function principal(argumentos) {
  const sede = join(dirname(fileURLToPath(import.meta.url)), "..");
  const m = JSON.parse(readFileSync(join(sede, "manifesto.json"), "utf8"));
  const args = montarChamada(m, argumentos);
  // No Windows o `codex` do npm é um .cmd, que o Node só roda por shell; o shell reinterpretaria as aspas da trava.
  const [, js] = entradaNpm("codex", "@openai/codex", join("bin", "codex.js"));
  conferirVersao(join(dirname(js), "..", "package.json"));
  const temporaria = prepararTemporaria(sede, argumentos[0]);
  for (const variavel of ["TEMP", "TMP", "TMPDIR"]) process.env[variavel] = temporaria;
  process.argv = [process.execPath, js, ...args];
  await import(pathToFileURL(js).href);
}

if (ehPrincipal(import.meta.url)) {
  principal(process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
