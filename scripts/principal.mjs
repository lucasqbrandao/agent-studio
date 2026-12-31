// Diz se este módulo é o programa que o node está rodando. Compara o caminho real: o node resolve junção e link em
// import.meta.url, mas não em process.argv[1]. Sem isso, um script chamado por uma junção sairia com 0 sem fazer nada.
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function ehPrincipal(urlDoModulo, chamado = process.argv[1]) {
  if (!chamado) return false;
  try {
    return realpathSync.native(chamado) === realpathSync.native(fileURLToPath(urlDoModulo));
  } catch {
    return false; // argv[1] que não é arquivo (node -e com argumento): quem roda não é este módulo
  }
}
