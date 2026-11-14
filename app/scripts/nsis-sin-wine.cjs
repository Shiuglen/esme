// Windows desde Linux sin wine (lo carga `node --require` en scripts/compilar-todo.mjs, solo al compilar Windows).
// El instalador de Windows lleva dentro su desinstalador. electron-builder lo saca de dos maneras: ejecutando el
// instalador en wine (Linux) o LEYÉNDOLO, sin ejecutar nada (UninstallerReader, su código en JavaScript puro que usa en
// macOS). El wine que trae electron-builder para Linux (toolsets.wine 1.0.1) viene sin la parte de Windows y no arranca,
// y el del sistema pide sudo. Esto hace que use el lector también en Linux: el mismo camino que ya usa en un Mac.
const version = require('app-builder-lib/out/util/macosVersion')
version.isMacOsCatalina = () => true
