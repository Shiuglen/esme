import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { readdirSync, readFileSync } from "node:fs";
import { AislamientoBwrap } from "./src/aislamiento/index.ts";
const copia = await mkdtemp("/var/tmp/esme-copia-");
const home = await mkdtemp("/var/tmp/esme-home-");
const marca = "ESME-SETSID-" + process.pid;
const bw = new AislamientoBwrap();
for (const perfil of ["escritura-en-copia","completo"]) {
  const r = await bw.ejecutar(`setsid sh -c 'sleep 30; echo ${marca}' >/dev/null 2>&1 & echo lanzado`, perfil, { carpeta: copia, home, plazoMs: 500 });
  await new Promise(r=>setTimeout(r,400));
  const vivos = [];
  for (const d of readdirSync("/proc")) { if(!/^\d+$/.test(d))continue; try{ const c=readFileSync(`/proc/${d}/cmdline`,"utf8").replace(/\0/g," "); if(c.includes(marca)||c.includes("sleep 30"))vivos.push(d+":"+c.slice(0,60)); }catch{} }
  console.log(perfil, "aislado="+r.aislado, "procesos vivos:", vivos.length, vivos.slice(0,3));
  // matar por si acaso
  for (const v of vivos) { try{ process.kill(Number(v.split(":")[0]),"SIGKILL"); }catch{} }
}
await rm(copia,{recursive:true,force:true}); await rm(home,{recursive:true,force:true});
