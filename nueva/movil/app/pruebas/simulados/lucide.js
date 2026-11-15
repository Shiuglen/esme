// Los iconos no importan en las pruebas de pantallas: cada nombre es un componente vacío.
module.exports = new Proxy({ __esModule: true }, { get: (o, k) => (k in o ? o[k] : () => null) });
