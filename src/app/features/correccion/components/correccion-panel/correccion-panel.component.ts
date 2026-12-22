import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { concat, defer, switchMap, tap, toArray } from 'rxjs';

import { RadicacionService, type ProcedimientoResponse } from '../../../../core/services/radicacion.service';
import { CatalogoService } from '../../../../core/services/catalogo.service';
import { mensajeErrorIntegracion } from '../../../../core/util/errores-integracion';
import { reglaDesdeCatalogo, validarDocumento } from '../../../../shared/validation/documento-validacion';
import {
  AlertBannerComponent,
  BotonComponent,
  DocUploaderComponent,
  IconComponent,
  type ArchivoSeleccionado,
  type ReglaDocumentoUploader,
} from '../../../../shared/components';

/**
 * Corrección documental pedida por el área en el Warehouse (estado "Pendiente Corrección Documental") o envío de una
 * radicación que no alcanzó a enviarse, resuelta DENTRO del detalle de Seguimiento: muestra qué corregir, recibe los
 * documentos nuevos y devuelve la solicitud a "Pendiente Validación Documental". Nunca navega a otra vista: al terminar
 * o cancelar emite el evento y el contenedor decide (siempre hay salida).
 */
@Component({
  selector: 'app-correccion-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AlertBannerComponent, BotonComponent, DocUploaderComponent, IconComponent],
  template: `
    <section class="cp" aria-label="Gestionar corrección de documentos">
      @if (listo()) {
        <app-alert-banner variante="success" titulo="¡Listo, enviamos tus documentos!" icono="check_circle">
          Ya estamos revisando tus documentos. Te avisaremos cuando avance.
        </app-alert-banner>
        <div class="cp__acciones">
          <app-boton variante="accent" (clicked)="terminar.emit()">Entendido</app-boton>
        </div>
      } @else {
        @if (pendienteEnvio()) {
          <app-alert-banner variante="warning" titulo="Tu radicación aún no nos llegó" icono="schedule_send">
            Carga los documentos que faltan y envíala para que la revisemos.
          </app-alert-banner>
        } @else {
          <section class="cp__pedido" aria-label="Qué debes corregir">
            <h4><app-icon nombre="rule" [tamano]="18" /> Qué debes corregir</h4>
            <ul>
              @for (c of procedimiento().procedimiento.correcciones; track $index) {
                <li><strong>{{ c.documento }}</strong> — {{ c.observacion }}</li>
              } @empty {
                <li>{{ procedimiento().procedimiento.observacion || 'Revisa los documentos que cargaste.' }}</li>
              }
            </ul>
          </section>
        }

        <!-- Qué hay en el servidor y qué falta enviar: lo ya cargado lleva su fecha; lo nuevo dice que aún no se envía. -->
        <p class="cp__resumen" aria-live="polite">
          <span><app-icon nombre="cloud_done" [tamano]="16" /> {{ resumen().enServidor }}</span>
          <span [class.cp__resumen--nuevo]="resumen().nuevos > 0">
            <app-icon nombre="upload_file" [tamano]="16" />
            {{ resumen().nuevos === 0 ? 'Aún no eliges archivos nuevos'
              : resumen().nuevos === 1 ? '1 archivo nuevo listo para enviar' : resumen().nuevos + ' archivos nuevos listos para enviar' }}
          </span>
        </p>

        <!-- Separados por a quién pertenecen: así no se confunden los del propietario con los del apoderado. -->
        @for (grupo of grupos(); track grupo.titulo) {
          <section class="cp__grupo" [attr.aria-label]="grupo.titulo">
            <h5 class="cp__grupo-titulo"><app-icon [nombre]="grupo.icono" [tamano]="18" /> {{ grupo.titulo }}</h5>
            <app-doc-uploader [reglas]="grupo.reglas" [cargados]="cargadosVista()" [disabled]="enviando()" (archivoSeleccionado)="onArchivo($event)" />
          </section>
        }

        @if (!puedeEnviar() && !enviando()) {
          <p class="cp__ayuda">
            {{ pendienteEnvio() ? 'Carga los documentos que faltan para enviar la radicación.'
              : 'Elige el archivo nuevo de cada documento que te pedimos corregir. Los cambios solo se envían al pulsar «Enviar corrección».' }}
          </p>
        }
        @if (errorEnvio()) {
          <p class="cp__error" role="alert">{{ errorEnvio() }}</p>
        }
        <div class="cp__acciones">
          <app-boton variante="ghost" [disabled]="enviando()" (clicked)="cancelar.emit()">Ver detalle de la solicitud</app-boton>
          <app-boton variante="accent" icono="upload_file" [disabled]="!puedeEnviar() || enviando()" (clicked)="enviar()">
            {{ enviando() ? 'Enviando, puede tardar unos segundos…' : pendienteEnvio() ? 'Enviar radicación' : 'Enviar corrección' }}
          </app-boton>
        </div>
      }
    </section>
  `,
  styles: [
    `
      .cp {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
      }
      .cp__pedido {
        padding: var(--space-4);
        border: 1px solid var(--sb-tint-accent-border);
        border-radius: var(--radius-xl);
        background: var(--sb-tint-accent-bg);
      }
      .cp__pedido h4 {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        margin: var(--space-0) var(--space-0) var(--space-3);
        font-family: var(--font-family-heading);
        color: var(--sb-on-surface);
      }
      .cp__pedido ul {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        margin: var(--space-0);
        padding-left: var(--space-5);
      }
      .cp__grupo {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }
      .cp__grupo-titulo {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        margin: var(--space-0);
        font-family: var(--font-family-heading);
        font-size: var(--text-subtitle);
        color: var(--sb-on-surface);
      }
      .cp__resumen {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-2) var(--space-5);
        margin: var(--space-0);
        font-size: var(--text-body-sm);
        color: var(--color-muted);
      }
      .cp__resumen span {
        display: inline-flex;
        align-items: center;
        gap: var(--space-1);
      }
      .cp__resumen--nuevo {
        font-weight: var(--font-weight-semibold);
        color: var(--sb-on-surface);
      }
      .cp__ayuda {
        margin: var(--space-0);
        font-size: var(--text-body-sm);
        color: var(--color-muted);
        text-align: right;
      }
      .cp__error {
        margin: var(--space-0);
        color: var(--color-danger);
      }
      .cp__acciones {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: var(--space-2);
      }
    `,
  ],
})
export class CorreccionPanelComponent {
  private readonly radicacion = inject(RadicacionService);
  private readonly catalogo = inject(CatalogoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Solicitud a corregir y su procedimiento ya consultado por el contenedor (estado del área). */
  readonly referencia = input.required<string>();
  readonly procedimiento = input.required<ProcedimientoResponse>();

  /** Se enviaron los documentos y la solicitud volvió a revisión del área. */
  readonly enviada = output<ProcedimientoResponse>();
  /** El broker cierra el mensaje de éxito. */
  readonly terminar = output<void>();
  /** El broker prefiere ver el detalle sin corregir ahora. */
  readonly cancelar = output<void>();

  protected readonly enviando = signal(false);
  protected readonly listo = signal(false);
  protected readonly errorEnvio = signal<string | null>(null);
  /** Respuesta del envío: el estado nuevo manda sobre el que llegó del contenedor. */
  private readonly actualizado = signal<ProcedimientoResponse | null>(null);

  private readonly archivos = new Map<string, File>();
  protected readonly cargados = signal<Readonly<Record<string, string>>>({});

  private readonly datos = computed(() => this.actualizado() ?? this.procedimiento());
  protected readonly etiquetaEstado = computed(() => this.datos().procedimiento.etiqueta);

  /** Radicación creada que no alcanzó a enviarse: se completa aquí. */
  protected readonly pendienteEnvio = computed(() => this.procedimiento().procedimiento.estadoPortal === 'RADICADA');

  /** Lo ya cargado en el servidor más lo elegido ahora: los documentos cargados no salen como pendientes. */
  protected readonly cargadosVista = computed<Readonly<Record<string, string>>>(() => {
    const servidor = Object.fromEntries(this.procedimiento().procedimiento.documentos.map((d) => [d.tipo, d.nombre]));
    return { ...servidor, ...this.cargados() };
  });

  /** Fecha de carga de cada documento que ya está en el servidor (tipo → «18 nov 2026, 3:05 p. m.»). */
  private readonly fechaCarga = computed<Readonly<Record<string, string>>>(() =>
    Object.fromEntries(this.procedimiento().procedimiento.documentos.map((d) => [d.tipo, fechaHora(d.fecha)])));

  /** Cuántos documentos ya están en el servidor y cuántos nuevos faltan por enviar. */
  protected readonly resumen = computed(() => {
    const enServidor = this.procedimiento().procedimiento.documentos.length;
    return {
      enServidor: enServidor === 1 ? '1 documento ya cargado' : `${enServidor} documentos ya cargados`,
      nuevos: Object.keys(this.cargados()).length,
    };
  });

  /** Documentos requeridos que aún no tiene la solicitud (solo aplica a la radicación sin enviar). */
  private readonly faltantes = computed(() => {
    const p = this.procedimiento().procedimiento;
    if (!this.pendienteEnvio()) return new Set<string>();
    const tiene = new Set(p.documentos.map((d) => d.tipo));
    return new Set(p.documentosRequeridos.filter((t) => !tiene.has(t)));
  });

  /** Documentos de la solicitud; los que el área señaló (o que faltan) van primero y marcados como obligatorios. */
  protected readonly reglas = computed<readonly ReglaDocumentoUploader[]>(() => {
    const p = this.procedimiento().procedimiento;
    const docs = this.catalogo.opciones('documento_radicacion');
    const pedidos = new Set([
      ...p.correcciones.flatMap((c) => docs.filter((d) => d['tipo_doc_warehouse'] === c.documento).map((d) => d.codigo)),
      ...this.faltantes(),
    ]);
    // Lo que el área pidió fuera del catálogo (p. ej. «Certificado laboral») también se carga aquí.
    for (const c of p.correcciones) {
      if (c.tipoAdicional) pedidos.add(c.tipoAdicional);
    }
    const adicionales = p.correcciones.flatMap((c) => (c.tipoAdicional ? [c.tipoAdicional] : []));
    const tipos = [...new Set([...p.documentosRequeridos, ...adicionales, ...p.documentos.map((d) => d.tipo)])];
    return tipos
      .sort((a, b) => Number(pedidos.has(b)) - Number(pedidos.has(a)))
      .map((tipo) => ({
        id: tipo,
        etiqueta: this.etiqueta(tipo),
        descripcion: estadoDocumento(this.fechaCarga()[tipo], !!this.cargados()[tipo], pedidos.has(tipo)),
        icono: pedidos.has(tipo) ? 'rule' : 'description',
        obligatorio: pedidos.has(tipo),
      }));
  });

  /** Los documentos por dueño: propietario, apoderado (si firma uno) e inmueble y contrato. */
  protected readonly grupos = computed(() => agruparDocumentos(
    this.reglas(),
    Object.fromEntries(this.catalogo.opciones('documento_radicacion').map((d) => [d.codigo, String(d['aplica'] ?? '')])),
  ));

  /** Nombre del documento: el del catálogo o, si es adicional, el que escribió el área. */
  private etiqueta(tipo: string): string {
    if (!esAdicional(tipo)) return this.catalogo.etiqueta('documento_radicacion', tipo);
    return this.procedimiento().procedimiento.correcciones.find((c) => c.tipoAdicional === tipo)?.documento
      ?? 'Documento adicional';
  }

  protected readonly puedeEnviar = computed(() => {
    const cargados = this.cargados();
    if (this.pendienteEnvio()) return [...this.faltantes()].every((t) => cargados[t]);
    return this.procedimiento().procedimiento.estadoPortal === 'EN_CORRECCION' && Object.keys(cargados).length > 0;
  });

  protected onArchivo(evento: ArchivoSeleccionado): void {
    // Auditoría de producción DOC1: se rechaza al elegirlo, con el nombre del documento (el servidor revalida).
    const etiqueta = this.etiqueta(evento.id);
    const regla = { ...reglaDesdeCatalogo(this.catalogo.opciones('documento_radicacion').find((d) => d.codigo === evento.id)), vigenciaMaxDias: null };
    const valido = validarDocumento(
      { nombre: evento.archivo.name, tipoMime: evento.archivo.type as never, tamanoBytes: evento.archivo.size, fechaEmision: undefined },
      regla,
      new Date().toISOString(),
    ).valido;
    if (evento.archivo.size === 0 || !valido) {
      this.errorEnvio.set(evento.archivo.size === 0
        ? `El archivo de «${etiqueta}» está vacío. Elige otro.`
        : `El archivo de «${etiqueta}» no es válido: carga un PDF, JPG o PNG dentro del peso permitido.`);
      return;
    }
    this.errorEnvio.set(null);
    this.archivos.set(evento.id, evento.archivo);
    this.cargados.update((c) => ({ ...c, [evento.id]: evento.archivo.name }));
  }

  protected enviar(): void {
    if (!this.puedeEnviar() || this.enviando()) return;
    this.enviando.set(true);
    this.errorEnvio.set(null);
    const codigo = this.referencia();
    // Auditoría de producción DOC2: el error dice qué archivo falló; los que subieron no se reenvían.
    let subiendo: string | null = null;
    concat(...[...this.archivos].map(([tipo, archivo]) => defer(() => {
      subiendo = tipo;
      return this.radicacion.subirDocumento(codigo, tipo, archivo).pipe(tap(() => this.archivos.delete(tipo)));
    })))
      .pipe(
        toArray(),
        tap(() => (subiendo = null)),
        switchMap(() => this.pendienteEnvio()
          ? this.radicacion.enviarAlArea(codigo)
          : this.radicacion.reenviarCorreccion(codigo)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (r) => {
          this.actualizado.set(r);
          this.enviando.set(false);
          this.listo.set(true);
          this.archivos.clear();
          this.cargados.set({});
          this.enviada.emit(r);
        },
        error: (err: unknown) => {
          this.enviando.set(false);
          const fallo = subiendo === null ? '' : `No pudimos subir «${this.etiqueta(subiendo)}». `;
          this.errorEnvio.set(fallo + mensajeErrorIntegracion(err));
        },
      });
  }
}

/** Fecha y hora de Colombia legibles para el broker (sin segundos). */
function fechaHora(iso: string): string {
  const fecha = new Date(iso);
  return Number.isNaN(fecha.getTime()) ? iso : fecha.toLocaleString('es-CO', {
    day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota',
  });
}

/**
 * Estado de un documento en palabras del broker: si ya está cargado (y cuándo), si se lo pidieron corregir y si el
 * archivo nuevo que eligió todavía falta enviarlo.
 */
export function estadoDocumento(cargadoEl: string | undefined, nuevo: boolean, pedido: boolean): string {
  if (nuevo) {
    return cargadoEl
      ? `Archivo nuevo sin enviar: reemplazará el cargado el ${cargadoEl}`
      : 'Archivo nuevo sin enviar: se envía al pulsar el botón de abajo.';
  }
  if (!cargadoEl) {
    return 'Falta cargar este documento.';
  }
  return pedido
    ? `Te pedimos reemplazarlo. El actual se cargó el ${cargadoEl}`
    : `Cargado el ${cargadoEl} · Reemplázalo solo si también cambió`;
}

/** Documento que el área pidió fuera del catálogo (el backend le da el tipo «adicional…»). */
export const esAdicional = (tipo: string): boolean => /^adicional[A-Z]/.test(tipo);

/** Documentos del inmueble y del contrato (no son de una persona). */
const DEL_INMUEBLE = new Set(['certificadoTradicion', 'contratoArrendamientoFirmado', 'permisoSubarriendo']);

/** Grupo de documentos con su título, en el orden en que se muestran. */
export interface GrupoDocumentos {
  readonly titulo: string;
  readonly icono: string;
  readonly reglas: readonly ReglaDocumentoUploader[];
}

/**
 * Agrupa los documentos por a quién pertenecen. Si la solicitud exige documentos de apoderado (firma un apoderado), el
 * formulario de Conocimiento de Cliente es del apoderado; si no, del propietario. Los grupos vacíos no se muestran.
 */
export function agruparDocumentos(
  reglas: readonly ReglaDocumentoUploader[],
  aplicaPorTipo: Readonly<Record<string, string>>,
): readonly GrupoDocumentos[] {
  const conApoderado = reglas.some((r) => aplicaPorTipo[r.id] === 'APODERADO');
  const delApoderado = (id: string) => aplicaPorTipo[id] === 'APODERADO' || (conApoderado && id === 'formularioSarlaft');
  const grupos: GrupoDocumentos[] = [
    { titulo: 'Documentos adicionales que pidió el área', icono: 'rule', reglas: reglas.filter((r) => esAdicional(r.id)) },
    { titulo: 'Documentos del propietario', icono: 'person', reglas: reglas.filter((r) => !esAdicional(r.id) && !delApoderado(r.id) && !DEL_INMUEBLE.has(r.id)) },
    { titulo: 'Documentos del apoderado', icono: 'badge', reglas: reglas.filter((r) => delApoderado(r.id)) },
    { titulo: 'Documentos del inmueble y el contrato', icono: 'home', reglas: reglas.filter((r) => DEL_INMUEBLE.has(r.id)) },
  ];
  return grupos.filter((g) => g.reglas.length > 0);
}
