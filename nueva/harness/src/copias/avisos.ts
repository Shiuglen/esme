// Avisos del recibo de una copia: cosas de la diferencia que NO son una fuga (aparecen en ella, no se ocultan) pero que la
// persona debe mirar antes de aplicar, porque tienen efecto más tarde, fuera de la vista:
//  - un enlace simbólico nuevo o cambiado que apunta fuera de la carpeta (o con ruta absoluta);
//  - un fichero que algo ejecuta solo en el futuro: ganchos de git y de gestores de ganchos, scripts de npm, Makefile,
//    configuración de editor que lanza tareas, flujos de CI, entornos que se cargan al entrar (.envrc), perfiles de shell.
// Código propio.
import { lstat, readlink } from "node:fs/promises";
import path from "node:path";
import type { Diferencia } from "../contratos/index.js";

/** [coincidencia sobre la ruta relativa con «/», qué ocurre]. */
const SE_EJECUTAN_SOLOS: readonly (readonly [RegExp, string])[] = [
  [/(^|\/)package\.json$/, "npm puede ejecutar sus scripts (preinstall, postinstall, prepare, test…) al instalar o al lanzar órdenes"],
  [/(^|\/)(\.husky|\.githooks|\.git-hooks)\//, "son ganchos de git: se ejecutan en cada commit o push"],
  [/(^|\/)(\.pre-commit-config\.yaml|lefthook\.ya?ml|\.lintstagedrc[^/]*|lint-staged\.config\.[^/]+)$/, "configura ganchos que se ejecutan en cada commit"],
  [/(^|\/)\.envrc$/, "direnv lo ejecuta al entrar en la carpeta"],
  [/(^|\/)(Makefile|makefile|GNUmakefile|justfile|Taskfile\.ya?ml)$/, "se ejecuta cuando alguien lanza make, just o task"],
  [/(^|\/)\.vscode\/(tasks|settings|launch)\.json$/, "el editor puede lanzar tareas o ajustes al abrir la carpeta"],
  [/(^|\/)\.devcontainer\//, "se ejecuta al abrir la carpeta en un contenedor de desarrollo"],
  [/(^|\/)\.github\/(workflows|actions)\//, "es un flujo de CI: se ejecuta en el servidor al hacer push"],
  [/(^|\/)(\.gitlab-ci\.yml|Jenkinsfile|azure-pipelines\.yml|\.circleci\/config\.yml)$/, "es un flujo de CI: se ejecuta en el servidor al hacer push"],
  [/(^|\/)(\.gitattributes|\.gitmodules)$/, "cambia cómo git trata los ficheros o descarga submódulos"],
  [/(^|\/)(setup\.py|conftest\.py|sitecustomize\.py|noxfile\.py|tox\.ini)$/, "Python lo ejecuta al instalar, al probar o al arrancar"],
  [/(^|\/)(\.npmrc|\.yarnrc(\.yml)?|\.pnpmrc|\.bunfig\.toml)$/, "configura el gestor de paquetes (registros, scripts) para la próxima instalación"],
  [/(^|\/)\.(bashrc|bash_profile|profile|zshrc|zprofile|zshenv)$/, "el shell lo carga al arrancar"],
  [/(^|\/)(\.mise\.toml|mise\.toml|\.tool-versions)$/, "mise puede ejecutar tareas o hooks al entrar en la carpeta"],
  [/(^|\/)(Dockerfile|docker-compose\.ya?ml|compose\.ya?ml)$/, "se ejecuta al construir o levantar el contenedor"],
];

export async function avisosDeCopia(raizCopia: string, diferencias: readonly Diferencia[]): Promise<string[]> {
  const avisos: string[] = [];
  const raiz = path.resolve(raizCopia);
  for (const d of diferencias) {
    if (d.tipo === "borrado") continue;
    const p = path.join(raiz, d.ruta);
    const s = await lstat(p).catch(() => null);
    if (s?.isSymbolicLink()) {
      const destino = await readlink(p).catch(() => "");
      const abs = path.resolve(path.dirname(p), destino);
      const rel = path.relative(raiz, abs);
      const sale = path.isAbsolute(destino) || rel === ".." || rel.startsWith(`..${path.sep}`);
      if (sale) avisos.push(`${d.ruta}: enlace simbólico hacia fuera de la carpeta (${destino}); al aplicarlo aparecerá en tu carpeta real y quien lo siga saldrá de ella`);
    }
    const rutaPosix = d.ruta.split(path.sep).join("/");
    for (const [patron, que] of SE_EJECUTAN_SOLOS) {
      if (patron.test(rutaPosix)) { avisos.push(`${d.ruta}: ${que}; léelo antes de aplicar`); break; }
    }
  }
  return avisos;
}
