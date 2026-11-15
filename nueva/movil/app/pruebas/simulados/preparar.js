// Reanimated necesita la parte nativa; en las pruebas de pantallas basta con que no anime.
jest.mock("react-native-reanimated", () => {
  const { View } = require("react-native");
  const cadena = () => { const o = {}; ["duration", "delay", "springify", "reduceMotion"].forEach((k) => { o[k] = () => o; }); return o; };
  return { __esModule: true, default: { View }, FadeIn: cadena(), FadeInDown: cadena(), LinearTransition: cadena(), ReduceMotion: { System: "system" } };
});
