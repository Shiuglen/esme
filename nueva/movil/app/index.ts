// Antes que nada: el generador de números aleatorios seguro que usa el cifrado del canal.
import "react-native-get-random-values";
import { registerRootComponent } from "expo";
import { Aplicacion } from "./src/Aplicacion";

registerRootComponent(Aplicacion);
