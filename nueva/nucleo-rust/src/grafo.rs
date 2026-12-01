//! Layout 2D determinista Fruchterman-Reingold en Rust puro `std`:
//! enfriamiento simulado, repulsion acotada, atraccion por peso, gravedad al centro
//! y separacion minima anti-solapamiento (determinista por `semilla`, <= 400 nodos).

use std::collections::HashMap;
use std::f64::consts::PI;

pub const MAX_NODOS_GRAFO: usize = 400;
pub const MAX_ARISTAS_GRAFO: usize = 8_000;
pub const MAX_ITERACIONES: usize = 500;

#[derive(Debug, Clone)]
pub struct NodoGrafo {
    pub id: String,
    pub peso: f64,
    pub grupo: String,
}

#[derive(Debug, Clone)]
pub struct AristaGrafo {
    pub origen: String,
    pub destino: String,
    pub peso: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct PosicionNodo {
    pub id: String,
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ResultadoGrafo {
    pub posiciones: Vec<PosicionNodo>,
    pub energia_final: f64,
}

pub fn calcular_layout_fruchterman_reingold(
    nodos: &[NodoGrafo],
    aristas: &[AristaGrafo],
    ancho: f64,
    alto: f64,
    iteraciones: usize,
    semilla: u64,
) -> Result<ResultadoGrafo, String> {
    if nodos.len() > MAX_NODOS_GRAFO {
        return Err(format!(
            "numero de nodos ({}) excede el limite maximo de {}",
            nodos.len(),
            MAX_NODOS_GRAFO
        ));
    }
    if aristas.len() > MAX_ARISTAS_GRAFO {
        return Err(format!(
            "numero de aristas ({}) excede el limite maximo de {}",
            aristas.len(),
            MAX_ARISTAS_GRAFO
        ));
    }

    let w = if ancho.is_finite() {
        ancho.clamp(100.0, 10_000.0)
    } else {
        800.0
    };
    let h = if alto.is_finite() {
        alto.clamp(100.0, 10_000.0)
    } else {
        600.0
    };
    let iters = iteraciones.clamp(1, MAX_ITERACIONES);

    let n = nodos.len();
    if n == 0 {
        return Ok(ResultadoGrafo {
            posiciones: Vec::new(),
            energia_final: 0.0,
        });
    }
    if n == 1 {
        return Ok(ResultadoGrafo {
            posiciones: vec![PosicionNodo {
                id: nodos[0].id.clone(),
                x: w * 0.5,
                y: h * 0.5,
            }],
            energia_final: 0.0,
        });
    }

    let margen = (w.min(h) * 0.06).clamp(14.0, 48.0);
    let min_x = margen;
    let max_x = (w - margen).max(min_x + 10.0);
    let min_y = margen;
    let max_y = (h - margen).max(min_y + 10.0);
    let usable_w = max_x - min_x;
    let usable_h = max_y - min_y;
    let cx = w * 0.5;
    let cy = h * 0.5;

    let area = usable_w * usable_h;
    let k = (area / (n as f64)).sqrt().max(20.0);
    // Distancia minima factible de empaquetado para garantizar 0 solapamientos
    let max_pack_dist = (area / (n as f64)).sqrt() * 0.55;
    let min_dist = (k * 0.38).min(max_pack_dist).clamp(6.0, 48.0);

    // Indice id -> posicion para resolver aristas en O(1)
    let mut indice: HashMap<&str, usize> = HashMap::with_capacity(n);
    for (idx, nodo) in nodos.iter().enumerate() {
        indice.entry(nodo.id.as_str()).or_insert(idx);
    }

    let mut edges: Vec<(usize, usize, f64)> = Vec::with_capacity(aristas.len());
    for arista in aristas {
        if let (Some(&u), Some(&v)) = (
            indice.get(arista.origen.as_str()),
            indice.get(arista.destino.as_str()),
        ) {
            if u != v {
                let peso = if arista.peso.is_finite() {
                    arista.peso.clamp(0.1, 10.0)
                } else {
                    1.0
                };
                edges.push((u, v, peso));
            }
        }
    }

    let pesos: Vec<f64> = nodos
        .iter()
        .map(|nodo| {
            if nodo.peso.is_finite() {
                nodo.peso.clamp(0.2, 5.0)
            } else {
                1.0
            }
        })
        .collect();

    // Posiciones iniciales deterministas en espiral aurea + sesgo suave por grupo + PRNG
    let mut rng = SplitMix64::new(semilla ^ 0x9e3779b97f4a7c15);
    let mut xs = vec![0.0_f64; n];
    let mut ys = vec![0.0_f64; n];
    let golden_angle = PI * (3.0 - 5.0_f64.sqrt());
    let base_rx = usable_w * 0.36;
    let base_ry = usable_h * 0.36;

    for i in 0..n {
        let frac = ((i as f64) + 0.5) / (n as f64);
        let r = frac.sqrt();
        let group_hash = fnv1a_64(nodos[i].grupo.as_bytes());
        let group_angle = ((group_hash % 360) as f64) * (PI / 180.0);
        let angle = (i as f64) * golden_angle + group_angle * 0.25 + (rng.next_f64() - 0.5) * 0.35;
        let jitter_x = (rng.next_f64() - 0.5) * (k * 0.15);
        let jitter_y = (rng.next_f64() - 0.5) * (k * 0.15);
        xs[i] = (cx + base_rx * r * angle.cos() + jitter_x).clamp(min_x, max_x);
        ys[i] = (cy + base_ry * r * angle.sin() + jitter_y).clamp(min_y, max_y);
    }

    let mut dx = vec![0.0_f64; n];
    let mut dy = vec![0.0_f64; n];
    let t_inicial = (usable_w.min(usable_h) * 0.16).max(8.0);
    let mut energia_final = 0.0_f64;

    // Bucle principal Fruchterman-Reingold con enfriamiento simulado
    for iter in 0..iters {
        dx.fill(0.0);
        dy.fill(0.0);

        let progreso = (iter as f64) / (iters as f64);
        let temp = (t_inicial * (1.0 - progreso).powf(1.3)).max(0.5);

        // 1. Repulsion acotada con atenuacion de largo alcance para evitar aplastamiento en bordes
        let dist_floor = (min_dist * 0.30).max(1.0);
        let max_rep = k * 8.0;
        let inv_cutoff = 1.0 / (k * 2.5);
        for i in 0..n {
            for j in (i + 1)..n {
                let mut vx = xs[i] - xs[j];
                let mut vy = ys[i] - ys[j];
                let mut dist_sq = vx * vx + vy * vy;
                if dist_sq < 1e-6 {
                    let (ux, uy) = direccion_desempate(i, j, semilla);
                    vx = ux * 1e-3;
                    vy = uy * 1e-3;
                    dist_sq = 1e-6;
                }
                let dist = dist_sq.sqrt();
                let inv_dist = 1.0 / dist;
                let w_rep = 1.0 + 0.12 * (((pesos[i] + pesos[j]) * 0.5) - 1.0);
                let ratio = dist * inv_cutoff;
                let atenuacion = 1.0 / (1.0 + ratio * ratio);
                let mut f_rep = ((k * k) / dist.max(dist_floor) * w_rep * atenuacion).min(max_rep);
                if dist < min_dist {
                    f_rep += ((min_dist - dist) / min_dist) * (k * 2.5);
                }
                let fx = vx * inv_dist * f_rep;
                let fy = vy * inv_dist * f_rep;
                dx[i] += fx;
                dy[i] += fy;
                dx[j] -= fx;
                dy[j] -= fy;
            }
        }

        // 2. Atraccion elastica ponderada por peso de arista
        let max_att = k * 8.0;
        for &(u, v, peso_arista) in &edges {
            let vx = xs[u] - xs[v];
            let vy = ys[u] - ys[v];
            let dist_sq = vx * vx + vy * vy;
            if dist_sq > 1e-9 {
                let dist = dist_sq.sqrt();
                let f_att = (((dist * dist) / k) * peso_arista.sqrt()).min(max_att);
                let fx = (vx / dist) * f_att;
                let fy = (vy / dist) * f_att;
                dx[u] -= fx;
                dy[u] -= fy;
                dx[v] += fx;
                dy[v] += fy;
            }
        }

        // 3. Gravedad proporcional hacia el centro del lienzo
        let escala_grav = 0.08 * (n as f64).sqrt().clamp(1.0, 12.0);
        for i in 0..n {
            let g = escala_grav * (1.0 + 0.08 * pesos[i]);
            dx[i] += (cx - xs[i]) * g;
            dy[i] += (cy - ys[i]) * g;
        }

        // 4. Integracion acotada por temperatura y limites del lienzo
        let mut sum_disp_sq = 0.0;
        for i in 0..n {
            let mag = (dx[i] * dx[i] + dy[i] * dy[i]).sqrt();
            if mag > 1e-9 {
                let paso = mag.min(temp);
                let mx = (dx[i] / mag) * paso;
                let my = (dy[i] / mag) * paso;
                let nx = (xs[i] + mx).clamp(min_x, max_x);
                let ny = (ys[i] + my).clamp(min_y, max_y);
                let real_dx = nx - xs[i];
                let real_dy = ny - ys[i];
                sum_disp_sq += real_dx * real_dx + real_dy * real_dy;
                xs[i] = nx;
                ys[i] = ny;
            }
        }
        energia_final = (sum_disp_sq / (n as f64)).sqrt();
    }

    // 5. Pase determinista anti-solapamiento con rebote interior en bordes
    let target_sq = min_dist * min_dist;
    for _ in 0..64 {
        let mut colisiones = 0usize;
        for i in 0..n {
            for j in (i + 1)..n {
                let vx = xs[i] - xs[j];
                let vy = ys[i] - ys[j];
                let dist_sq = vx * vx + vy * vy;
                if dist_sq < target_sq {
                    colisiones += 1;
                    let (ux, uy, dist) = if dist_sq < 1e-9 {
                        let (dx0, dy0) = direccion_desempate(i, j, semilla);
                        (dx0, dy0, 0.0)
                    } else {
                        let d = dist_sq.sqrt();
                        (vx / d, vy / d, d)
                    };
                    let falta = (min_dist - dist) + 0.25;
                    let half_x = ux * (falta * 0.52);
                    let half_y = uy * (falta * 0.52);

                    let old_xi = xs[i];
                    let old_yi = ys[i];
                    let old_xj = xs[j];
                    let old_yj = ys[j];

                    xs[i] = (old_xi + half_x).clamp(min_x, max_x);
                    ys[i] = (old_yi + half_y).clamp(min_y, max_y);
                    xs[j] = (old_xj - half_x).clamp(min_x, max_x);
                    ys[j] = (old_yj - half_y).clamp(min_y, max_y);

                    // Si un borde impidio separar el par, desplazar el nodo libre y empujar hacia el interior
                    let post_dx = xs[i] - xs[j];
                    let post_dy = ys[i] - ys[j];
                    if post_dx * post_dx + post_dy * post_dy < target_sq * 0.96 {
                        let rem_x = half_x - (xs[i] - old_xi);
                        let rem_y = half_y - (ys[i] - old_yi);
                        xs[j] = (xs[j] - rem_x).clamp(min_x, max_x);
                        ys[j] = (ys[j] - rem_y).clamp(min_y, max_y);

                        let rem_jx = -half_x - (xs[j] - old_xj);
                        let rem_jy = -half_y - (ys[j] - old_yj);
                        xs[i] = (xs[i] - rem_jx).clamp(min_x, max_x);
                        ys[i] = (ys[i] - rem_jy).clamp(min_y, max_y);

                        // Nudge suave al centro para destrabar esquinas
                        let in_x = cx - xs[j];
                        let in_y = cy - ys[j];
                        let in_len = (in_x * in_x + in_y * in_y).sqrt();
                        if in_len > 1e-6 {
                            xs[j] = (xs[j] + (in_x / in_len) * (falta * 0.5)).clamp(min_x, max_x);
                            ys[j] = (ys[j] + (in_y / in_len) * (falta * 0.5)).clamp(min_y, max_y);
                        }
                    }
                }
            }
        }
        if colisiones == 0 {
            break;
        }
    }

    let posiciones: Vec<PosicionNodo> = nodos
        .iter()
        .enumerate()
        .map(|(i, nodo)| PosicionNodo {
            id: nodo.id.clone(),
            x: if xs[i].is_finite() { xs[i] } else { cx },
            y: if ys[i].is_finite() { ys[i] } else { cy },
        })
        .collect();

    Ok(ResultadoGrafo {
        posiciones,
        energia_final: if energia_final.is_finite() {
            energia_final
        } else {
            0.0
        },
    })
}

fn direccion_desempate(i: usize, j: usize, semilla: u64) -> (f64, f64) {
    let h = splitmix64(semilla ^ ((i as u64).wrapping_mul(0x9e3779b185ebca87)) ^ (j as u64));
    let ang = ((h & 0xffff) as f64 / 65536.0) * (2.0 * PI);
    (ang.cos(), ang.sin())
}

fn fnv1a_64(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf29ce484222325;
    for &b in bytes {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

fn splitmix64(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9e3779b97f4a7c15);
    x = (x ^ (x >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94d049bb133111eb);
    x ^ (x >> 31)
}

struct SplitMix64 {
    state: u64,
}

impl SplitMix64 {
    fn new(seed: u64) -> Self {
        Self { state: seed }
    }

    fn next_u64(&mut self) -> u64 {
        self.state = self.state.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = self.state;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }

    fn next_f64(&mut self) -> f64 {
        let bits = self.next_u64() >> 11;
        (bits as f64) * (1.0 / ((1u64 << 53) as f64))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn grafo_determinista_por_semilla_y_sin_solapamientos() {
        let mut nodos = Vec::new();
        for i in 0..30 {
            nodos.push(NodoGrafo {
                id: format!("n{i}"),
                peso: 1.0 + (i % 3) as f64 * 0.4,
                grupo: format!("g{}", i % 4),
            });
        }
        let mut aristas = Vec::new();
        for i in 0..29 {
            aristas.push(AristaGrafo {
                origen: format!("n{i}"),
                destino: format!("n{}", i + 1),
                peso: 1.5,
            });
        }

        let r1 = calcular_layout_fruchterman_reingold(&nodos, &aristas, 800.0, 600.0, 120, 777)
            .expect("layout valido");
        let r2 = calcular_layout_fruchterman_reingold(&nodos, &aristas, 800.0, 600.0, 120, 777)
            .expect("layout determinista");
        assert_eq!(r1, r2);
        assert!(r1.energia_final.is_finite());

        // Verificar limites y ausencia total de solapamientos (minima separacion real)
        for p in &r1.posiciones {
            assert!(p.x.is_finite() && p.y.is_finite());
            assert!(p.x >= 0.0 && p.x <= 800.0);
            assert!(p.y >= 0.0 && p.y <= 600.0);
        }
        for i in 0..r1.posiciones.len() {
            for j in (i + 1)..r1.posiciones.len() {
                let dx = r1.posiciones[i].x - r1.posiciones[j].x;
                let dy = r1.posiciones[i].y - r1.posiciones[j].y;
                let d = (dx * dx + dy * dy).sqrt();
                assert!(
                    d >= 20.0,
                    "solapamiento detectado entre {} y {}: dist={d}",
                    r1.posiciones[i].id,
                    r1.posiciones[j].id
                );
            }
        }
    }

    #[test]
    fn grafo_rechaza_mas_de_400_nodos_y_tolera_400() {
        let nodos_401: Vec<NodoGrafo> = (0..401)
            .map(|i| NodoGrafo {
                id: format!("n{i}"),
                peso: 1.0,
                grupo: "g".into(),
            })
            .collect();
        assert!(calcular_layout_fruchterman_reingold(&nodos_401, &[], 800.0, 600.0, 20, 1).is_err());

        let nodos_400 = &nodos_401[..400];
        let res = calcular_layout_fruchterman_reingold(nodos_400, &[], 1200.0, 900.0, 25, 99)
            .expect("400 nodos permitidos");
        assert_eq!(res.posiciones.len(), 400);
        // Verificar 0 pares superpuestos incluso en el tope de 400 nodos
        for i in 0..res.posiciones.len() {
            for j in (i + 1)..res.posiciones.len() {
                let dx = res.posiciones[i].x - res.posiciones[j].x;
                let dy = res.posiciones[i].y - res.posiciones[j].y;
                let d = (dx * dx + dy * dy).sqrt();
                assert!(d >= 10.0, "solapamiento en grafo 400 nodos: dist={d}");
            }
        }
    }

    #[test]
    fn grafo_vacio_y_unitario() {
        let vacio = calcular_layout_fruchterman_reingold(&[], &[], 800.0, 600.0, 50, 1).unwrap();
        assert!(vacio.posiciones.is_empty());

        let uno = calcular_layout_fruchterman_reingold(
            &[NodoGrafo {
                id: "solo".into(),
                peso: 1.0,
                grupo: "raiz".into(),
            }],
            &[],
            800.0,
            600.0,
            50,
            1,
        )
        .unwrap();
        assert_eq!(uno.posiciones.len(), 1);
        assert!((uno.posiciones[0].x - 400.0).abs() < 1e-6);
        assert!((uno.posiciones[0].y - 300.0).abs() < 1e-6);
    }
}
