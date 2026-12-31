// Casos da resolução do ambiente pela pasta, usados por scripts/gancho.test.mjs (o Node importa o .ts direto). Só
// dados, sem imports.
export const TABELA_TESTE: { id: string; nome: string; pasta: string }[] = [
  { id: "newsroom", nome: "Newsroom", pasta: "C:/agent-studio/environments/Newsroom" },
  { id: "webshop", nome: "Web Shop", pasta: "C:/agent-studio/environments/WebShop" },
];
export const CASOS_PASTA: [string, string | null][] = [
  ["C:/agent-studio/environments/Newsroom", "newsroom"],
  ["C:\\agent-studio\\environments\\Newsroom", "newsroom"],
  ["C:\\agent-studio\\environments\\Newsroom\\", "newsroom"],
  ["c:/agent-studio/environments/newsroom/", "newsroom"],
  ["C:/agent-studio/environments/Newsroom/boletim/src/deep/x", "newsroom"],
  ["C:\\agent-studio\\environments\\WebShop\\loja & relatórios", "webshop"],
  ["C:/agent-studio/environments/Newsroom2", null],
  ["C:/agent-studio/environments/Newsroom 2/x", null],
  ["C:/agent-studio/environments", null],
  ["C:/agent-studio/environments/", null],
  ["C:/agent-studio/hq", null],
  ["C:/", null],
  ["", null],
  ["C:/agent-studio/environments/Newsroom/../WebShop", "webshop"],
  ["C:/agent-studio/environments/Newsroom/..", null],
  ["/c/agent-studio/environments/Newsroom", "newsroom"],
];
