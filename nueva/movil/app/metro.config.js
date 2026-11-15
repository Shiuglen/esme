// Metro: la app importa el cliente del puente (../puente/src), que está fuera de esta carpeta y usa «./x.js» para ficheros .ts.
const path = require("node:path");
const fs = require("node:fs");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
const puente = path.resolve(__dirname, "..", "puente", "src");

config.watchFolders = [...(config.watchFolders ?? []), puente];
// tweetnacl: la app trae su copia (misma versión que el puente) porque Metro no la encuentra desde ../puente.
config.resolver.nodeModulesPaths = [path.resolve(__dirname, "node_modules"), path.resolve(__dirname, "..", "puente", "node_modules")];

const resolverOriginal = config.resolver.resolveRequest;
config.resolver.resolveRequest = (contexto, nombre, plataforma) => {
  // «./canal.js» dentro del puente significa «./canal.ts»
  if (nombre.startsWith(".") && nombre.endsWith(".js") && contexto.originModulePath.startsWith(puente)) {
    const ts = path.resolve(path.dirname(contexto.originModulePath), nombre.slice(0, -3) + ".ts");
    if (fs.existsSync(ts)) return { type: "sourceFile", filePath: ts };
  }
  return (resolverOriginal ?? contexto.resolveRequest)(contexto, nombre, plataforma);
};
module.exports = config;
