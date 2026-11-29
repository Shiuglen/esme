// El catálogo CERRADO del movimiento: nada se anima fuera de aquí. En reposo, 0 animaciones; `prefers-reduced-motion` lo pone todo a 0 (MotionConfig).
export const curva = [0.2, 0, 0, 1] as const;
/** Entrar: opacidad más 6 px en vertical, 160 ms. */
export const entrar = { initial: { opacity: 0, y: 6 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.16, ease: curva } } as const;
/** La hoja lateral: un muelle. */
export const muelleHoja = { type: "spring", stiffness: 420, damping: 40 } as const;
/** Las columnas de «A varias»: animación de diseño escalonada, 40 ms entre una y otra. */
export const escalonado = (i: number) => ({ duration: 0.16, ease: curva, delay: i * 0.04 }) as const;
