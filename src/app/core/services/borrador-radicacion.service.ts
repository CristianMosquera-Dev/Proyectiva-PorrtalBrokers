import { Injectable, effect, signal } from '@angular/core';

/** Cotización elegida para radicar (viaja del cotizador a la radicación y al contrato). */
export interface CotizacionParaRadicar {
  readonly referencia: string;
  readonly departamento: string;
  readonly ciudad: string;
  readonly tipoInmueble: string;
  readonly canon: number;
  readonly administracion?: number;
  readonly fechaInicioVigencia: string;
  readonly mesesVigencia: number;
  readonly total: number;
}

/** Documento de una de las partes del contrato. */
export interface ParteContrato {
  readonly tipoDocumento: string;
  readonly numeroDocumento: string;
}

/** Contrato ya generado y guardado en el backend; la radicación lo exige y se precarga con él. */
export interface ContratoGenerado {
  readonly referencia: string;
  /** El inmueble está en leasing: la radicación exige el permiso de subarriendo. */
  readonly leasing?: boolean;
  readonly propietario?: ParteContrato;
  readonly inquilino?: ParteContrato;
  readonly numeroEstudio?: string;
}

const CLAVE = 'portal.borradorRadicacion';

interface Estado {
  readonly cotizacion: CotizacionParaRadicar | null;
  readonly contrato: ContratoGenerado | null;
  readonly formulario: Readonly<Record<string, unknown>> | null;
  readonly formularioContrato?: Readonly<Record<string, unknown>> | null;
  readonly dueno?: string | null;
}

/**
 * Borrador del flujo Cotización → Radicación → Contrato. Conserva los datos al navegar entre
 * pantallas (y al recargar, en sessionStorage) para que nada se pierda al ir a crear el contrato.
 */
@Injectable({ providedIn: 'root' })
export class BorradorRadicacionService {
  private readonly inicial = leer();

  readonly cotizacion = signal<CotizacionParaRadicar | null>(this.inicial.cotizacion);
  readonly contrato = signal<ContratoGenerado | null>(this.inicial.contrato);
  readonly formulario = signal<Readonly<Record<string, unknown>> | null>(this.inicial.formulario);
  /** Contrato que el broker está llenando: si la sesión vence, al volver a entrar sigue donde iba. */
  readonly formularioContrato = signal<Readonly<Record<string, unknown>> | null>(this.inicial.formularioContrato ?? null);
  /** Contrato firmado cargado en Contratación: solo en memoria (un File no cabe en sessionStorage); Radicación lo adjunta. */
  readonly archivoContratoFirmado = signal<File | null>(null);
  /** Usuario (cédula o correo) que inició el borrador: solo esa cuenta lo retoma al volver a entrar. */
  readonly dueno = signal<string | null>(this.inicial.dueno ?? null);

  constructor() {
    effect(() => {
      const estado: Estado = {
        cotizacion: this.cotizacion(),
        contrato: this.contrato(),
        formulario: this.formulario(),
        formularioContrato: this.formularioContrato(),
        dueno: this.dueno(),
      };
      try {
        sessionStorage.setItem(CLAVE, JSON.stringify(estado));
      } catch {
        // Sin sessionStorage (modo privado/bloqueado) el borrador vive solo en memoria.
      }
    });
  }

  /** Inicia una radicación nueva desde una cotización (descarta contrato/formulario previos). */
  iniciarDesdeCotizacion(cotizacion: CotizacionParaRadicar): void {
    this.cotizacion.set(cotizacion);
    this.contrato.set(null);
    this.formulario.set(null);
  }

  limpiar(): void {
    this.cotizacion.set(null);
    this.contrato.set(null);
    this.formulario.set(null);
    this.formularioContrato.set(null);
    this.archivoContratoFirmado.set(null);
    this.dueno.set(null);
  }
}

function leer(): Estado {
  try {
    const crudo = sessionStorage.getItem(CLAVE);
    if (crudo) {
      return JSON.parse(crudo) as Estado;
    }
  } catch {
    // Borrador ilegible o storage no disponible: se arranca vacío.
  }
  return { cotizacion: null, contrato: null, formulario: null };
}
