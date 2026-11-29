import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { cargarEntorno, conectarHarness } from "./nucleo/estado";
import "./estilos.css";

const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/esme`;
void cargarEntorno().then(() => conectarHarness(url));
createRoot(document.getElementById("raiz")!).render(<StrictMode><App /></StrictMode>);
