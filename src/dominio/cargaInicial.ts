// Carga inicial de stock desde el espejo de las tiendas web (R-048). Regla pura: decide, por
// producto, si la cantidad que la tienda dice tener puede entrar como punto de partida del
// inventario propio. Nunca pisa un producto que ya controla stock y nunca inventa un cero.

export interface EspejoCanal {
  canalId: string;
  /** `ProductoCanal.stockCanal`: null = la tienda no informa cantidad. */
  stockCanal: number | null;
  publicado: boolean;
  /** Cuándo se leyó la cantidad de la tienda. */
  stockCanalEn: Date | null;
}

export interface ProductoParaCarga {
  id: string;
  activo: boolean;
  controlaStock: boolean;
  tipo: string;
  /** Tiene movimientos en el libro de stock: alguna vez controló stock y alguien lo apagó. */
  tuvoMovimientos?: boolean;
  canales: EspejoCanal[];
}

export type MotivoOmision =
  /** Ya controla stock: su cantidad es la del libro, no la de la tienda. */
  | 'ya_controla'
  /** Controló stock antes y se apagó a mano: no se vuelve a encender solo. */
  | 'con_historia'
  /** Servicios y entradas de eventos no son mercadería. */
  | 'no_inventariable'
  /** Ninguna tienda informa una cantidad para este producto. */
  | 'sin_cantidad'
  /** La tienda dice 0: no se enciende el control con cero, porque bloquearía la venta en el mesón. */
  | 'en_cero'
  /** Dos tiendas informan cantidades distintas: lo decide una persona. */
  | 'conflicto';

export type DecisionCarga =
  | { productoId: string; cargar: true; cantidad: number; canalId: string; leidoEn: Date | null }
  | { productoId: string; cargar: false; motivo: MotivoOmision; detalle?: string };

const NO_INVENTARIABLES = new Set(['servicio', 'evento']);

export function decidirCargaInicial(p: ProductoParaCarga): DecisionCarga {
  const no = (motivo: MotivoOmision, detalle?: string): DecisionCarga => ({ productoId: p.id, cargar: false, motivo, ...(detalle ? { detalle } : {}) });
  if (p.controlaStock) return no('ya_controla');
  if (p.tuvoMovimientos) return no('con_historia');
  if (NO_INVENTARIABLES.has(p.tipo)) return no('no_inventariable');

  const conCantidad = p.canales.filter((c) => c.publicado && c.stockCanal !== null);
  if (conCantidad.length === 0) return no('sin_cantidad');

  const cantidades = new Set(conCantidad.map((c) => c.stockCanal as number));
  // Cualquier desacuerdo entre tiendas (también 0 contra N) lo decide una persona.
  if (cantidades.size > 1) return no('conflicto', conCantidad.map((c) => `${c.canalId}: ${c.stockCanal}`).join(' · '));
  const positivas = conCantidad.filter((c) => (c.stockCanal as number) > 0);
  if (positivas.length === 0) return no('en_cero');
  // Varias tiendas con la misma cantidad: se toma la lectura más reciente como origen.
  const origen = [...positivas].sort((a, b) => (b.stockCanalEn?.getTime() ?? 0) - (a.stockCanalEn?.getTime() ?? 0))[0]!;
  return { productoId: p.id, cargar: true, cantidad: origen.stockCanal as number, canalId: origen.canalId, leidoEn: origen.stockCanalEn };
}

export interface ResumenCarga {
  cargar: number;
  unidades: number;
  omitidos: Record<MotivoOmision, number>;
}

export function resumirCarga(decisiones: DecisionCarga[]): ResumenCarga {
  const r: ResumenCarga = { cargar: 0, unidades: 0, omitidos: { ya_controla: 0, con_historia: 0, no_inventariable: 0, sin_cantidad: 0, en_cero: 0, conflicto: 0 } };
  for (const d of decisiones) {
    if (d.cargar) {
      r.cargar += 1;
      r.unidades += d.cantidad;
    } else r.omitidos[d.motivo] += 1;
  }
  return r;
}
