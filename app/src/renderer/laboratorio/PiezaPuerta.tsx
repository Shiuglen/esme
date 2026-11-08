// Laboratorio › ?pieza=puerta: la cuenta al abrir Esme, un estado por página (es un diálogo a pantalla completa), con datos
// de ejemplo (ninguno es de nadie). &estado=propone (por defecto) | obliga | abriendo | clic | clic-sin-abrir | esperando
// (con un código) | sin-abrir | saludo | error | correo | passkey; &mundo=0 para una piel sin paisaje; &tema=dia para el día.
import { useId } from 'react'
import type { EntradaFaro, InfoFaro, VistaCuenta } from '../lib/faro'
import { MarcoPuerta, TarjetaPuerta } from '../shell/PuertaCuenta'

const FARO = 'https://faro.ejemplo.com'
const TODAS: InfoFaro = { obligatoria: false, entradas: ['google', 'apple', 'github', 'correo', 'passkey'] }
const FUERA: VistaCuenta = { estado: 'fuera', faro: FARO }
const AUTORIZAR = `${FARO}/autorizar?client_id=esme-escritorio&request_uri=urn%3Aietf%3Aparams%3Aoauth%3Arequest_uri%3A0123456789abcdefghijklmnopqrstuvwxyzABCDEFG`
const CLIC: VistaCuenta = { estado: 'esperando', via: 'navegador', faro: FARO, url: AUTORIZAR, caduca: Date.now() + 9.5 * 60_000 }
const ESPERANDO: VistaCuenta = { estado: 'esperando', faro: FARO, codigo: 'BCDF-GHJK', url: `${FARO}/conectar?codigo=BCDF-GHJK`, caduca: Date.now() + 9.5 * 60_000 }

type Caso = { info: InfoFaro; cuenta: VistaCuenta; modo?: 'propone' | 'obliga'; abierto?: boolean; error?: string; saludo?: string; ocupado?: EntradaFaro }
const CASOS: Record<string, Caso> = {
  propone: { info: TODAS, cuenta: FUERA },
  obliga: { info: { ...TODAS, obligatoria: true }, cuenta: FUERA, modo: 'obliga' },
  abriendo: { info: TODAS, cuenta: FUERA, ocupado: 'google' },
  clic: { info: TODAS, cuenta: CLIC },
  'clic-sin-abrir': { info: TODAS, cuenta: CLIC, abierto: false },
  esperando: { info: TODAS, cuenta: ESPERANDO },
  'sin-abrir': { info: TODAS, cuenta: ESPERANDO, abierto: false },
  saludo: { info: TODAS, cuenta: FUERA, saludo: 'Ana' },
  error: { info: TODAS, cuenta: FUERA, error: 'No se llega a tu Faro. Comprueba la conexión y vuelve a probar.' },
  correo: { info: { obligatoria: false, entradas: ['correo', 'passkey'] }, cuenta: FUERA },
  passkey: { info: { obligatoria: false, entradas: ['passkey'] }, cuenta: FUERA },
}

export function PiezaPuerta({ tema }: { tema: 'noche' | 'dia' }) {
  const q = new URLSearchParams(location.search)
  const c = CASOS[q.get('estado') ?? 'propone'] ?? CASOS.propone!
  const titulo = useId()
  return (
    <MarcoPuerta mundo={q.get('mundo') !== '0'} tema={tema} titulo={titulo}>
      <TarjetaPuerta modo={c.modo ?? 'propone'} tema={tema} info={c.info} cuenta={c.cuenta} abierto={c.abierto ?? true} error={c.error ?? null}
        ocupado={c.ocupado ?? null} saludo={c.saludo ?? null} titulo={titulo} onEntrar={() => {}} onCodigo={() => {}} onCerrar={() => {}} />
    </MarcoPuerta>
  )
}
