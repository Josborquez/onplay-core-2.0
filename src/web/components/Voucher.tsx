// R-043: voucher de compra para la impresora térmica del mesón (MP210, papel de 58 mm).
// Se imprime desde el navegador con window.print(): el voucher se monta en un portal
// directo en <body> (el diálogo de cobro lleva `no-imprimir`) y solo existe en papel.
// Es un comprobante interno, NO una boleta: el sistema no emite documentos al SII (01 §2.3).
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { ETIQUETA_MEDIO, type PagoNuevo } from '../tipos.js';
import { clp, fecha, hora } from '../utils/formato.js';

/** Encabezado del voucher. Cambiar aquí si se quiere otro nombre, dirección o pie. */
export const ENCABEZADO_VOUCHER = {
  tienda: 'OnPlay',
  lineas: ['onplay.cl', 'onplaygames.cl'],
  pie: ['¡Gracias por tu compra!'],
};

export interface DatosVoucher {
  /** null = venta encolada sin conexión (el folio lo asigna el servidor al llegar). */
  folio: string | null;
  fecha: string; // ISO
  vendedor: string | null;
  cliente: string | null;
  lineas: { descripcion: string; cantidad: number; precioUnitario: number }[];
  descuento: number;
  total: number;
  pagos: PagoNuevo[];
}

const CLAVE_AUTO = 'onplay.voucherAuto';

/** Preferencia por equipo (localStorage, como el tema): imprimir el voucher al cerrar cada venta. */
export function useVoucherAutomatico() {
  const [auto, setAuto] = useState(() => localStorage.getItem(CLAVE_AUTO) === 'si');
  const cambiar = (v: boolean) => {
    localStorage.setItem(CLAVE_AUTO, v ? 'si' : 'no');
    setAuto(v);
  };
  return [auto, cambiar] as const;
}

const ANCHO_PAPEL_MM = 58;
const MM_POR_PX = 25.4 / 96;

/**
 * Imprime solo el voucher. Ajusta el alto de la página al contenido para que la
 * impresora de rollo no avance papel en blanco, y deja todo como estaba al terminar.
 */
export function imprimirVoucher() {
  const nodo = document.getElementById('voucher-58');
  if (!nodo) return;
  document.body.classList.add('imprimiendo-voucher');
  const altoMm = Math.ceil(nodo.scrollHeight * MM_POR_PX) + 6;
  const estilo = document.createElement('style');
  estilo.textContent = `@page { size: ${ANCHO_PAPEL_MM}mm ${altoMm}mm; margin: 0; }`;
  document.head.appendChild(estilo);
  const limpiar = () => {
    document.body.classList.remove('imprimiendo-voucher');
    estilo.remove();
    window.removeEventListener('afterprint', limpiar);
  };
  window.addEventListener('afterprint', limpiar);
  window.print();
  // Chrome bloquea en print(); si el navegador no dispara afterprint, igual se limpia.
  setTimeout(limpiar, 1000);
}

export function Voucher({ datos }: { datos: DatosVoucher }) {
  const subtotal = datos.lineas.reduce((s, l) => s + l.cantidad * l.precioUnitario, 0);
  const vuelto = datos.pagos.reduce((s, p) => s + (p.montoRecibido != null ? p.montoRecibido - p.monto : 0), 0);

  return createPortal(
    <div id="voucher-58" className="voucher-58" aria-hidden="true">
      <div className="v-centro v-grande">{ENCABEZADO_VOUCHER.tienda}</div>
      {ENCABEZADO_VOUCHER.lineas.map((l) => (
        <div key={l} className="v-centro">
          {l}
        </div>
      ))}
      <div className="v-centro">Comprobante de venta</div>
      <div className="v-sep" />
      <div>Folio: {datos.folio ?? 'pendiente (sin conexión)'}</div>
      <div>
        Fecha: {fecha(datos.fecha)} {hora(datos.fecha)}
      </div>
      {datos.vendedor ? <div>Atendió: {datos.vendedor}</div> : null}
      {datos.cliente ? <div>Cliente: {datos.cliente}</div> : null}
      <div className="v-sep" />
      {datos.lineas.map((l, i) => (
        <div key={i} className="v-linea">
          <div>{l.descripcion}</div>
          <div className="v-fila">
            <span>
              {l.cantidad} x {clp(l.precioUnitario)}
            </span>
            <span>{clp(l.cantidad * l.precioUnitario)}</span>
          </div>
        </div>
      ))}
      <div className="v-sep" />
      {datos.descuento > 0 ? (
        <>
          <div className="v-fila">
            <span>Subtotal</span>
            <span>{clp(subtotal)}</span>
          </div>
          <div className="v-fila">
            <span>Descuento</span>
            <span>{clp(-datos.descuento)}</span>
          </div>
        </>
      ) : null}
      <div className="v-fila v-grande">
        <span>TOTAL</span>
        <span>{clp(datos.total)}</span>
      </div>
      <div className="v-sep" />
      {datos.pagos.map((p, i) => (
        <div key={i} className="v-fila">
          <span>{ETIQUETA_MEDIO[p.medio]}</span>
          <span>{clp(p.montoRecibido ?? p.monto)}</span>
        </div>
      ))}
      {vuelto > 0 ? (
        <div className="v-fila">
          <span>Vuelto</span>
          <span>{clp(vuelto)}</span>
        </div>
      ) : null}
      <div className="v-sep" />
      {ENCABEZADO_VOUCHER.pie.map((l) => (
        <div key={l} className="v-centro">
          {l}
        </div>
      ))}
      <div className="v-centro v-chico">No válido como boleta</div>
    </div>,
    document.body,
  );
}
