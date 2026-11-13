# El Faro en un contenedor. Node 24 LTS (tiene node:sqlite y ejecuta TypeScript sin compilar), imagen fijada por
# huella: lo que se probó es lo que corre. Sin herramientas de compilación: no hay módulos nativos.
FROM node:24.22.2-bookworm-slim@sha256:c86ecead9e55a5210ac1727de38a4ca840bf03dcaf34dc9749addbf383b1920c

ENV NODE_ENV=production \
    FARO_DATOS=/datos \
    FARO_PUERTO=8787 \
    FARO_HOST=0.0.0.0
WORKDIR /faro

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force

COPY src ./src
RUN mkdir -p /datos && chown node:node /datos && chmod 700 /datos

USER node
VOLUME ["/datos"]
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --start-interval=2s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.FARO_PUERTO||8787)+'/salud').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
# Sin npm delante: las señales (SIGTERM) llegan al Faro, que termina lo que esté subiendo antes de cerrar.
ENTRYPOINT ["node", "--disable-warning=ExperimentalWarning", "src/cli.ts"]
CMD ["iniciar"]
