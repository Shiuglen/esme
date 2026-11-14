# Dónde trabaja cada tarea (`src/main/donde/`)

**La fila:** «Máquina propia en la nube». Claude Code web, Codex en la nube y Devin trabajan en *su* nube; Hermes, en
Docker, SSH, Modal o Daytona, pero con un solo agente. Esme deja elegir **el sitio y el proveedor a la vez**: tu
ordenador (como hasta hoy), un contenedor de tu ordenador, un servidor tuyo por SSH o una nube de sandboxes con tu
clave. En todos, la misma copia aislada, el mismo recibo y el mismo aplicar o deshacer.

## Cómo funciona

- **La copia de tu ordenador sigue siendo la de verdad.** El contenedor la monta en `/trabajo`. Un servidor o una nube
  reciben un tar de su estado (lo seguido y lo nuevo no ignorado, con un índice temporal de git: nunca el tuyo) en una
  carpeta temporal con su propio git. Antes de cada orden suben tus cambios (ficheros enteros: gana lo tuyo); después,
  lo que la orden cambió allí vuelve como parche (`git diff --binary`) y se aplica aquí. Si los dos tocaron el mismo
  fichero a la vez, se queda el tuyo y se dice. Ver, aplicar y deshacer no cambian.
- **Lo que corre fuera no hereda tus credenciales:** ni tu PATH ni tu HOME ni tus claves; solo las que la tarea declara
  (la jaula) más el idioma y la zona. En el contenedor van por nombre (`--env NOMBRE`, el valor por el entorno del
  programa, no por sus argumentos); en ssh y la nube, en un fichero 0600 de la carpeta temporal.
- **Contenedor** (`contenedor.ts`): Podman o Docker por su programa, sin shell. `--network none` de serie (encenderla es
  `red: true` en el sitio, y se ve en `lista()`), `--cap-drop ALL`, `no-new-privileges`, raíz de solo lectura con
  `/tmp` en memoria, usuario que no es root (el tuyo; si eres root, 1000), topes de 2 CPU, 4 GB y 512 procesos, el `.git`
  de un worktree solo de lectura, `timeout` dentro. Imagen según el proyecto (`comprobable.ts`: npm → `node:22-bookworm-slim`,
  pytest → `python:3.12-slim-bookworm`, cargo, go, maven, gradle, dotnet, deno, bun; sin nada, `debian:bookworm-slim`).
  Si una orden falla por falta de red, la salida lo explica. Se borra al cerrar aunque falle (`rm -f`, más `--rm`).
- **SSH** (`ssh.ts`): el `ssh` del sistema con `BatchMode=yes` (nunca contraseña), `StrictHostKeyChecking=yes` (el
  servidor ya en tus known_hosts), sin reenviar tu agente, `ControlMaster` en una carpeta 0700 propia, `--` antes del
  servidor y el script citado para el shell de allí. Host y usuario validados (nada que empiece por `-`). Claves: tu
  ssh-agent o el fichero que digas (`IdentitiesOnly`). Necesita `git`, `tar` y `timeout` allí; si faltan, lo dice.
- **Nube** (`nube.ts`): interfaz pequeña (crear, ejecutar, subir, bajar, destruir) y un adaptador: **Daytona** por su API
  REST (leída en `@daytonaio/sdk` 0.231.1, Apache-2.0, sin añadirlo como dependencia; `fetch`). Sin red de serie
  (`networkBlockAll`), parada a los 30 min sin uso y borrada al pararse (`autoDeleteInterval: 0`), destruida al cerrar o
  si no arranca, https obligatorio, la clave en el llavero (`donde:<id>`) y nunca en un mensaje de error.
- **Tu organización** (`empresa/gancho.ts`): antes de preparar un sitio que sale (ssh, nube), `salidaVetada({ proveedor:
  'ssh:<host>' | 'nube:daytona', local: false })`. Si veta, no se prepara nada, la orden falla con su frase, el recibo la
  dice y `lista()` también (mirar la lista no anota bloqueos; intentarlo, una vez por tarea). El contenedor es local.
  El registro de la organización anota `fuera` con la clase del sitio y la huella del destino mezclada con la
  organización, nunca la dirección.

## El enganche (cambios mínimos fuera de `donde/`)

- `motor-propio/herramientas.ts`: `Manos.ejecutar` inyectable. `sesion.ts`: `DepsPropio.ejecutar` y `alCerrar`.
- `ipc-taller.ts`: el motor propio abre con `servicioDonde().paraMotor(x)` (el sitio de `config.donde` o el de serie;
  en tu ordenador, nada cambia). La comprobación que Esme repite (`recomprobar.ts`) corre en el mismo sitio.
- `taller.ts`: `Tarea.donde` y `Recibo.donde` (la frase); el hecho `fuera` (registro-prueba lo ignora; empresa lo anota).
- El sitio se prepara en la primera orden y se cierra tras 15 min sin uso (la siguiente lo vuelve a preparar desde tu
  copia), al cerrar la tarea y al salir de la app.
- **Solo el motor propio** trabaja fuera. Claude Code, Codex y los demás siguen siendo procesos de tu ordenador.

## `window.daimon.donde`

```ts
lista(): { lugares: VistaLugar[]; porDefecto }   // disponible y, si no, por qué (sin docker, sin ssh, sin clave, tu organización)
anadir({ clase: 'contenedor', imagen?, red?, cpus?, memoriaMb?, procesos?, programa? })
anadir({ clase: 'ssh', host, usuario?, puerto?, identidad?, carpeta? })
anadir({ clase: 'nube', servicio: 'daytona', clave?, url?, red?, imagen? })   // la clave va al llavero
quitar(id) · elegir(id | null)   // null: tu ordenador
probar(id): ReciboLugar   // preparar, `echo`, escribir un fichero, traer el parche, verlo en tu copia y cerrar, con ms por paso
```

## Qué se comprueba (87 pruebas)

- Las órdenes construidas de contenedor y ssh, con **mutantes** en cada bandera de seguridad (red, capacidades,
  privilegios, solo lectura, root, topes, borrar al fallar; BatchMode, StrictHostKeyChecking, contraseña, agente,
  IdentitiesOnly, `--`, citado, validación): todos caen.
- El citado POSIX contra `sh` de verdad, con espacios, comillas, `$(…)`, comillas invertidas y saltos de línea.
- SSH de punta a punta contra un servidor falso (este ordenador haciendo de sshd: el script va a `sh -c` como lo haría
  el shell de allí), en una carpeta con espacios y comillas: llevar, ejecutar, traer, subir lo tuyo, borrar, una
  inyección por la ruta que no corre, la credencial que no viaja en los argumentos, el plazo, y nada queda al cerrar.
- Daytona contra un servidor falso en el puerto 0 con su misma API: crear sin red, esperar, ejecutar, subir, la clave
  mala sin repetirla, destruir si no arranca y al cerrar.
- **Docker de verdad** (si responde y tiene la imagen; aquí, Docker 29.9.2 con `mirror.gcr.io/library/busybox:1.36`):
  uid ≠ 0, sin red, `CapEff` 0, raíz de solo lectura, plazo, el parche vuelve, y no queda contenedor. Se salta solo.
- SSH de verdad solo con `ESME_PRUEBA_SSH=usuario@servidor`; aquí no hay `ssh` ni `sshd`: **se saltó**.
- El servicio: política «solo locales» y «lista» con el control de verdad de `empresa/`, un bloqueo anotado por tarea,
  el entorno que llega al sitio, la sesión ociosa que se cierra y se reabre, y `probar` en tu ordenador y por ssh.
- El Taller: la tarea guarda dónde trabajó, el recibo lo dice y el hecho `fuera` lleva clase y huella, no la dirección.

## Qué falta

- **Daytona sin probar con una cuenta real** (solo contra el servidor falso). Ningún otro proveedor de nube aún.
- **SSH sin probar con un sshd real** aquí; el contenedor, solo con Docker (Podman, sin probar).
- Solo el motor propio trabaja fuera; los demás programas, en tu ordenador.
- Si Esme corre como root, el usuario 1000 del contenedor no puede escribir en la copia (fallo cerrado).
- La interfaz (otro hilo): elegir el sitio por tarea en la caja (`config.donde`) y el de serie en Ajustes.
