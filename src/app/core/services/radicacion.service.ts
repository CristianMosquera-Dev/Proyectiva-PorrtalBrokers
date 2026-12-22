import { Injectable, inject } from '@angular/core';
import { HttpBackend, HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { Observable, catchError, map, of, switchMap, throwError, timeout } from 'rxjs';

import { MENSAJE_ERROR_GENERICO, type ErrorPortal } from '../interceptors/error.interceptor';

import {
  ConsultaSarlaftRadicacionRequest,
  RadicacionRequest,
  ResultadoEstudioArrendamiento,
  ResultadoSarlaftRadicacion,
  TipoDocumentoIdentidad,
} from '../models/radicacion.model';

/**
 * Confirmación de una Radicacion registrada (Req 10, 11).
 */
export interface RadicacionResponse {
  readonly radicado: string;
  readonly estado: string;
}

/** Documento que el área pidió corregir (col BB del Consolidado). */
export interface CorreccionArea {
  readonly documento: string;
  readonly observacion: string;
  /** Tipo con que se carga un documento que el área pidió y no está en el catálogo (p. ej. «Certificado laboral»). */
  readonly tipoAdicional?: string | null;
}

/** Procedimiento de la solicitud tal como lo lleva el área en el Warehouse. */
export interface Procedimiento {
  readonly codigo: string;
  readonly estadoPortal: string;
  readonly estadoWarehouse: string | null;
  readonly etiqueta: string;
  readonly requiereAccion: boolean;
  readonly correcciones: readonly CorreccionArea[];
  readonly observacion: string | null;
  readonly numeroPoliza: string | null;
  readonly asesor: string | null;
  readonly enviada: boolean;
  readonly documentosRequeridos: readonly string[];
  readonly documentos: readonly { tipo: string; archivoId: string; nombre: string; fecha: string }[];
}

export interface EventoProcedimiento {
  readonly fecha: string;
  readonly descripcion: string;
}

export interface ProcedimientoResponse {
  readonly procedimiento: Procedimiento;
  readonly eventos: readonly EventoProcedimiento[];
}

/**
 * Servicio de Radicacion de póliza (Req 10, 11, 12).
 *
 * Registra la radicación con sus documentos en el API_Backend, que revalida tipo,
 * formato y presencia (Req 10.5, 13.5). Consumo vía `HttpClient` con `withCredentials`.
 */
/** Lo que no coincide entre estudio, contrato y cotización, con los dos cánones para elegir cuál se radica. */
export interface NovedadesRadicacion {
  readonly novedades: readonly string[];
  readonly canonContrato: number | null;
  readonly canonCotizado: number | null;
}

/** Respuesta de `POST …/documentos/subida`: PUT directo al bucket o, sin bucket, el endpoint multipart de respaldo. */
export interface SubidaDocumento {
  readonly modo: 'directo' | 'multipart';
  readonly url?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly objeto?: string;
}

/** Tipos y tamaño que admite la subida directa; todo lo demás va por multipart, que da los mismos errores de siempre. */
const MIMES_SUBIDA_DIRECTA = ['application/pdf', 'image/jpeg', 'image/png'];
const TAMANO_MAXIMO_BYTES = 10 * 1024 * 1024;
const TIEMPO_PUT_MS = 120_000;

/** Fallo del PUT al bucket → causa que el catálogo de mensajes entiende (sin cuerpo ni detalle del bucket). */
function errorDeSubidaDirecta(error: unknown): ErrorPortal {
  if (error instanceof HttpErrorResponse) {
    return { mensaje: MENSAJE_ERROR_GENERICO, causa: 'almacenamiento' };
  }
  const nombre = (error as { name?: string } | null)?.name;
  return { mensaje: MENSAJE_ERROR_GENERICO, causa: nombre === 'TimeoutError' ? 'tiempo_agotado' : 'inesperado' };
}

@Injectable({ providedIn: 'root' })
export class RadicacionService {
  private readonly http = inject(HttpClient);
  /**
   * Cliente SIN interceptores para el PUT al bucket: el `Correlation-ID` y las cookies no deben viajar a Google
   * (el CORS del bucket solo admite las cabeceras firmadas) y el bloqueo de red lo explica el aviso de radicación.
   */
  private readonly directo = new HttpClient(inject(HttpBackend));
  private readonly baseUrl = '/api/v1/radicaciones';

  /**
   * Registra una Radicacion con sus documentos (Req 10, 11).
   * @param request datos base de la radicación y documentos cargados.
   * @returns confirmación con radicado y estado.
   */
  radicar(request: RadicacionRequest): Observable<RadicacionResponse> {
    return this.http.post<RadicacionResponse>(this.baseUrl, request, {
      withCredentials: true,
    });
  }

  /**
   * Sube un documento de la radicación. Si el navegador puede, va directo al bucket con una URL prefirmada (no pasa
   * por Cloudflare) y el backend lo confirma con las mismas validaciones de siempre; si no hay bucket, el tipo no es
   * el esperado o el backend es anterior, usa el endpoint multipart, que se conserva como respaldo.
   */
  subirDocumento(codigo: string, tipo: string, archivo: File): Observable<unknown> {
    const base = `${this.baseUrl}/${encodeURIComponent(codigo)}/documentos`;
    const multipart = (): Observable<unknown> => {
      const datos = new FormData();
      datos.append('tipo', tipo);
      datos.append('archivo', archivo);
      return this.http.post(base, datos, { withCredentials: true });
    };
    const admiteDirecta = MIMES_SUBIDA_DIRECTA.includes(archivo.type) && archivo.size >= 1 && archivo.size <= TAMANO_MAXIMO_BYTES;
    if (!admiteDirecta) {
      return multipart();
    }
    return this.http
      .post<SubidaDocumento>(`${base}/subida`, { tipo, nombre: archivo.name, tipoMime: archivo.type, tamano: archivo.size }, { withCredentials: true })
      .pipe(
        // Sin la ruta nueva (404/405), sin respuesta (0) o con error del servidor (5xx): el multipart es la ruta segura.
        // Cualquier otro error (400/409/422…) es el de siempre y se propaga.
        catchError((err: { status?: number }) => {
          const s = err?.status;
          return s === 404 || s === 405 || s === 0 || (typeof s === 'number' && s >= 500)
            ? of<SubidaDocumento>({ modo: 'multipart' })
            : throwError(() => err);
        }),
        switchMap((subida) => (subida.modo === 'directo' && subida.url && subida.objeto
          ? this.subirDirecto(base, tipo, archivo, subida.url, subida.headers ?? {}, subida.objeto, multipart)
          : multipart())),
      );
  }

  /**
   * PUT directo al bucket y confirmación. Si el PUT no llega (status 0: CORS, red corporativa o extensión que bloquea
   * storage.googleapis.com) o el bucket lo rechaza (403), se reintenta UNA vez por el multipart de siempre: el broker no
   * queda sin poder subir. Los temporales huérfanos los limpia el lifecycle de tmp/.
   */
  private subirDirecto(base: string, tipo: string, archivo: File, url: string,
                       cabeceras: Readonly<Record<string, string>>, objeto: string,
                       respaldo: () => Observable<unknown>): Observable<unknown> {
    return this.directo.put(url, archivo, { headers: new HttpHeaders({ ...cabeceras }), responseType: 'text' }).pipe(
      timeout({ each: TIEMPO_PUT_MS }),
      map(() => true),
      catchError((err: unknown) =>
        err instanceof HttpErrorResponse && (err.status === 0 || err.status === 403)
          ? of(false)
          : throwError(() => errorDeSubidaDirecta(err))),
      switchMap((subido) => (subido
        ? this.http.post(`${base}/confirmacion`, { tipo, nombre: archivo.name, objeto }, { withCredentials: true })
        : respaldo())),
    );
  }

  /** Envía la solicitud al área: queda en el Warehouse en "Pendiente Validación Documental". */
  enviarAlArea(codigo: string): Observable<ProcedimientoResponse> {
    return this.http.post<ProcedimientoResponse>(`${this.baseUrl}/${encodeURIComponent(codigo)}/envio`, {}, { withCredentials: true });
  }

  /** Reenvía la corrección pedida por el área (los documentos corregidos ya se subieron). */
  reenviarCorreccion(codigo: string): Observable<ProcedimientoResponse> {
    return this.http.post<ProcedimientoResponse>(`${this.baseUrl}/${encodeURIComponent(codigo)}/correccion`, {}, { withCredentials: true });
  }

  /** Procedimiento con su bitácora (relee el Warehouse). */
  procedimiento(codigo: string): Observable<ProcedimientoResponse> {
    return this.http.get<ProcedimientoResponse>(`${this.baseUrl}/${encodeURIComponent(codigo)}/procedimiento`, { withCredentials: true });
  }

  /**
   * Consulta la API SARLAFT del paso 4. El backend decide la salida
   * (actualizado / desactualizado / consultable); en `consultable` el caso ya
   * queda registrado en el Warehouse y la respuesta trae el radicado.
   * @param request documento del propietario y destinatario de la URL.
   * @returns resultado de la consulta SARLAFT.
   */
  consultarSarlaft(
    request: ConsultaSarlaftRadicacionRequest,
  ): Observable<ResultadoSarlaftRadicacion> {
    return this.http.post<ResultadoSarlaftRadicacion>(`${this.baseUrl}/sarlaft`, request, {
      withCredentials: true,
    });
  }

  /**
   * Consulta la API de Estudio Digital del Libertador del paso 2 (API-gate). El
   * backend consulta el estudio del inquilino por su número de estudio (consecutivo)
   * y su documento, y decide la salida: `APROBADO` permite continuar y autollena los
   * datos del inquilino e inmueble para el contrato; `NO_APROBADO` bloquea y devuelve
   * la URL de Estudio Digital; `PENDIENTE` indica que el estudio sigue en trámite.
   * El backend revalida y enmascara la PII (Req 5.3–5.6).
   * @param consecutivo número de estudio (consecutivo) a consultar.
   * @param documentoInquilino documento/cédula del inquilino del estudio.
   * @param tipoDocumento tipo de documento del inquilino (por defecto CC).
   * @returns resultado del estudio con datos de inquilino e inmueble enmascarados.
   */
  /** Diferencias entre el estudio y el contrato (inquilino, inmueble): avisan, no bloquean. */
  novedades(
    contratoReferencia: string,
    numeroEstudio: string,
    documentoInquilino: string,
    tipoDocumentoInquilino: TipoDocumentoIdentidad = 'CC',
  ): Observable<NovedadesRadicacion> {
    return this.http.get<NovedadesRadicacion>(`${this.baseUrl}/novedades`, {
      params: { contratoReferencia, numeroEstudio, documentoInquilino, tipoDocumentoInquilino },
      withCredentials: true,
    });
  }

  consultarEstudio(
    consecutivo: string,
    documentoInquilino: string,
    tipoDocumento: TipoDocumentoIdentidad = 'CC',
  ): Observable<ResultadoEstudioArrendamiento> {
    return this.http.post<ResultadoEstudioArrendamiento>(
      `${this.baseUrl}/estudio`,
      { consecutivo, documento: documentoInquilino, tipoDocumento },
      { withCredentials: true },
    );
  }
}
