module.exports = {
  preset: "jest-expo",
  testMatch: ["<rootDir>/pruebas/**/*.test.ts?(x)"],
  transformIgnorePatterns: ["node_modules/(?!((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|lucide-react-native|react-native-svg|react-native-reanimated|react-native-worklets|react-native-safe-area-context))"],
  moduleNameMapper: { "^lucide-react-native$": "<rootDir>/pruebas/simulados/lucide.js", "^(\\.{1,2}/(?:.*/)?(?:bytes|canal|contenido-qr|lista-blanca))\\.js$": "$1", "^react-native-zeroconf$": "<rootDir>/pruebas/simulados/zeroconf.js" },
  modulePaths: ["<rootDir>/node_modules"],
  setupFiles: ["<rootDir>/pruebas/simulados/preparar.js"],
};
