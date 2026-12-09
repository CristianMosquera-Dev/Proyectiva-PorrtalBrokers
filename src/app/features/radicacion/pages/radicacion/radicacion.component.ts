import { consultaSarlaftHabilitada } from '../../../../core/util/sarlaft';
import { CtlValidacionComponent } from '../../../contrato/components/ctl-validacion/ctl-validacion.component';
import { huellaArchivo, tipoConMismaHuella } from '../../../../shared/util/huella-archivo';
import { abrirFormularioSarlaft } from '../../../../core/util/sarlaft-enlace';
import { concat, defer, map, of, switchMap, tap, toArray, type Observable } from 'rxjs';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../../../core/services/auth.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';

import {
  documentosRequeridosRadicacion,
  type ResultadoEstudioArrendamiento,
  type ResultadoSarlaftRadicacion,
  type TipoDocumentoIdentidad,
  type TipoDocumentoRadicacion,
  type TipoPersona,
} from '../../../../core/models/radicacion.model';
import { RadicacionService } from '../../../../core/services/radicacion.service';
import { BorradorRadicacionService } from '../../../../core/services/borrador-radicacion.service';
import { formatearCop } from '../../../../shared/util/moneda';
import { departamentoBloqueado } from '../../../cotizador/cobertura-ciudades';
import { type EtapaEnvio, mensajeErrorEnvioRadicacion } from '../../../../core/util/errores-integracion';
import { reglaDesdeCatalogo, validarDocumento } from '../../../../shared/validation/documento-validacion';
import { CatalogoService } from '../../../../core/services/catalogo.service';
import { ContratoService } from '../../../../core/services/contrato.service';
import type { LecturaContratoResponse, PersonaEstudio, PrellenadoContrato, ValidacionCtl } from '../../../../core/models/contrato.model';
import { novedadTitularesCtl } from '../../../contrato/pages/contrato/contrato-presentacion';
import { LectorContratoComponent } from '../../../contrato/components/lector-contrato/lector-contrato.component';
import {
  completarDatos,
  DATOS_CONTRATO_OPCIONALES,
  DATOS_CONTRATO_VACIOS,
  type DatosContratoFirmado,
  datosDeCotizacion,
  datosDeEstudio,
  datosDeLectura,
  datosFaltantes,
  diferenciasSolicitud,
  ETIQUETAS_DATOS_CONTRATO,
  solicitudDeContrato,
} from './datos-contrato-firmado';
import {
  AlertBannerComponent,
  BotonComponent,
  DocUploaderComponent,
  FormFieldComponent,
  InfoBoxComponent,
  ToggleSwitchComponent,
  RadioGroupComponent,
  TabsComponent,
  PageHeaderComponent,
  FormSectionCardComponent,
  StepTabsComponent,
  SummaryCardComponent,
  ModalDialogComponent,
  InfoTipComponent,
  AvisoSarlaftComponent,
  FichaComponent,
} from '../../../../shared/components';
import type { SeccionFicha } from '../../../../shared/components/ficha/ficha.component';
import type { FilaResumen } from '../../../../shared/components';
import type { OpcionRadio } from '../../../../shared/components/radio-group/radio-group.component';
import type {
  ArchivoSeleccionado,
  ReglaDocumentoUploader,
} from '../../../../shared/components/doc-uploader/doc-uploader.component';
import type { Tab } from '../../../../shared/components/tabs/tabs.component';
import {
  claveConsultaSarlaft,
  construirPayloadRadicacion,
  documentosObligatoriosFaltantes,
  esNumeroDocumentoPropietarioValido,
  etiquetasDocumentos,
  inmuebleEnDepartamentoBloqueado,
  PASOS_RADICACION,
  pasoActivoRadicacion,
  permiteCargarDocumentos,
  puedeConsultarSarlaftRadicacion,
  puedeEnviarRadicacion,
  sujetoSarlaft,
  validarDatosRadicacion,
} from './radicacion-presentacion';
import { SoloDigitosDirective } from '../../../../shared/directives/solo-digitos.directive';
import { FeedbackService } from '../../../../shared/services/feedback/feedback.service';

/** Documento opcional que también puede cargarse en la radicación (Req 11.3). */
const DOCUMENTO_OPCIONAL: TipoDocumentoRadicacion = 'contratoArrendamientoFirmado';

/**
 * RadicacionComponent — Sección Radicación del Portal (Req 10, 11, 12).
 *
 * Captura los datos base de la radicación (`RadicacionRequest`: tipo y número de
 * documento del propietario y número de estudio de arrendamiento aprobado, Req 10.1),
 * alterna Persona Natural / Persona Jurídica con `TabsComponent` (Req 10.3, 10.4),
 * permite marcar el caso apoderado (Req 10.2) y deriva el conjunto de documentos
 * obligatorios con `documentosRequeridosRadicacion()`; los documentos se cargan con
 * `DocUploaderComponent` (Req 11.1, 11.2, 11.3, 12.3).
 *
 * Paso 4 (flujo 02): SARLAFT se consulta a quien firma (el apoderado si lo hay; si
 * no, el propietario). La API tiene 3 salidas. `actualizado` habilita la carga
 * de documentos; `desactualizado` envía una URL al firmante (propietario/apoderado)
 * y exige reconsultar; `consultable` deja el caso en el Warehouse y termina el
 * trámite en el portal.
 *
 * El envío se impide mientras falten documentos obligatorios, indicando los
 * pendientes (Req 11.4); el contrato de arrendamiento firmado es opcional (Req 11.3).
 * El botón "Crear contrato" abre el flujo del Generador_Contrato (Req 11.5). La
 * validación de MIME/tamaño/vigencia es lógica pura reutilizada; el backend revalida
 * siempre (Req 10.5, 13.5) — no hay lógica autoritativa en el frontend.
 *
 * Reutiliza componentes compartidos sin duplicar marcado (Req 24.4, 35.21).
 */
@Component({
  selector: 'app-radicacion',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SoloDigitosDirective, 
    FormsModule,
    TabsComponent,
    RadioGroupComponent,
    DocUploaderComponent,
    FormFieldComponent,
    BotonComponent,
    AlertBannerComponent,
    InfoBoxComponent,
    ToggleSwitchComponent,
    PageHeaderComponent,
    FormSectionCardComponent,
    StepTabsComponent,
    SummaryCardComponent,
    ModalDialogComponent,
    InfoTipComponent,
    FichaComponent,
    LectorContratoComponent,
    CtlValidacionComponent,
    AvisoSarlaftComponent,
  ],
  templateUrl: './radicacion.component.html',
  styleUrl: './radicacion.component.scss',
})
export class RadicacionComponent {
  private readonly feedback = inject(FeedbackService);
  private readonly radicacionService = inject(RadicacionService);
  private readonly router = inject(Router);
  private readonly borrador = inject(BorradorRadicacionService);

  /** Cotización elegida en "Radicar esta cotización" (solo lectura en esta pantalla). */
  protected readonly cotizacion = this.borrador.cotizacion;
  /** Declaración de autorización de tratamiento de datos (Habeas Data), exigida por el backend. */
  protected readonly autorizacionDatos = signal(false);
  /** Observación del broker para el área (columna "Observaciones Usuario Radicación" del Consolidado). */
  protected readonly observaciones = signal('');
  protected readonly formatearCop = formatearCop;

  /** Pestañas de tipo de persona (Persona Natural / Persona Jurídica) (Req 10.3, 10.4). */
  protected readonly tabs: readonly Tab[] = [
    { id: 'natural', etiqueta: 'Persona Natural' },
    { id: 'juridica', etiqueta: 'Persona Jurídica' },
  ];

  /** Opciones del firmante del contrato (Propietario / Apoderado), fiel al prototipo (Req 10.2). */
  protected readonly opcionesFirmante: readonly OpcionRadio[] = [
    { valor: 'propietario', etiqueta: 'Propietario' },
    { valor: 'apoderado', etiqueta: 'Apoderado' },
  ];

  protected readonly catalogo = inject(CatalogoService);

  /** Tipos de documento del propietario y del apoderado (catálogo `tipo_documento`, Req 10.1). */
  protected readonly tiposDocumento = this.catalogo.codigos<TipoDocumentoIdentidad>('tipo_documento', 'propietario');
  protected readonly tiposDocumentoApoderado = this.catalogo.codigos<TipoDocumentoIdentidad>('tipo_documento', 'apoderado');
  protected readonly etiquetaTipoDocumento = this.catalogo.etiquetas('tipo_documento');

  /** Documentos de radicación (catálogo `documento_radicacion`): etiquetas, ayudas, reglas y a quién aplican. */
  private readonly documentosCatalogo = this.catalogo.opciones('documento_radicacion');
  private readonly etiquetaDocumento = this.catalogo.etiquetas('documento_radicacion');

  // --- Estado de los datos base de la radicación (Req 10.1) ---
  protected readonly tipoDocumentoPropietario = signal<TipoDocumentoIdentidad>('CC');
  protected readonly numeroDocumentoPropietario = signal('');
  protected readonly numeroEstudioArrendamiento = signal('');

  // --- Paso 2: consulta del Estudio Digital del Libertador (inquilino) ---
  /** Documento/cédula del inquilino, requerido junto al número de estudio para consultar. */
  protected readonly documentoInquilino = signal('');
  /** Tipo de documento del inquilino (catálogo `tipo_documento`): una empresa arrienda con NIT. */
  protected readonly tipoDocumentoInquilino = signal<TipoDocumentoIdentidad>('CC');
  protected readonly tiposDocumentoInquilino = this.catalogo.codigos<TipoDocumentoIdentidad>('tipo_documento');
  /** Consulta de estudio en curso. */
  protected readonly consultandoEstudio = signal(false);
  /** Resultado del estudio consultado (autollena el contrato). */
  protected readonly resultadoEstudio = signal<ResultadoEstudioArrendamiento | null>(null);
  /** Diferencias estudio↔contrato que el servidor avisa (no bloquean; van al analista). */
  protected readonly novedadesEstudio = signal<readonly string[]>([]);
  /** Personas del estudio aprobado (inquilino y codeudores) con su contacto, tal como las entrega el estudio. */
  protected readonly personasEstudio = signal<{ inquilino: PersonaEstudio | null; codeudores: readonly PersonaEstudio[] } | null>(null);
  /** Error técnico de la consulta de estudio. */
  protected readonly errorEstudio = signal<string | null>(null);

  /** El estudio consultado está aprobado: habilita continuar. */
  protected readonly estudioAprobado = computed(
    () => this.resultadoEstudio()?.estado === 'APROBADO',
  );

  /** Habilita el botón de consulta de estudio: número + cédula del inquilino presentes. */
  protected readonly puedeConsultarEstudio = computed(
    () =>
      /^\d{4,15}$/.test(this.numeroEstudioArrendamiento().trim()) &&
      esNumeroDocumentoPropietarioValido(this.documentoInquilino().trim()) &&
      !this.consultandoEstudio(),
  );

  // --- Estado del tipo de persona y opciones condicionales (Req 10.2, 10.3, 12.1) ---
  protected readonly tipoPersona = signal<TipoPersona>('natural');
  protected readonly firmaApoderado = signal(false);

  // --- Identificación del apoderado: a él se le consulta SARLAFT ---
  protected readonly tipoDocumentoApoderado = signal<TipoDocumentoIdentidad>('CC');
  protected readonly numeroDocumentoApoderado = signal('');
  /** Correo del apoderado: va a la columna "Correo Apoderado" del Consolidado. */
  protected readonly correoApoderado = signal('');
  protected readonly sarlaftRequiereFormulario = signal(false);
  /** La consulta SARLAFT no está habilitada (V86): el formulario de Conocimiento de Cliente es obligatorio desde el inicio. */
  protected readonly consultaSarlaftActiva = consultaSarlaftHabilitada(inject(CatalogoService));
  /** El formulario SARLAFT es obligatorio: sin consulta, o porque el broker lo eligió ante un resultado desactualizado. */
  protected readonly formularioSarlaftObligatorio = computed(
    () => !this.consultaSarlaftActiva || this.sarlaftRequiereFormulario(),
  );
  /** La consulta SARLAFT falló (servicio caído): se permite seguir con el SARLAFT físico. */
  protected readonly sarlaftNoDisponible = signal(false);

  /**
   * Celular de quien firma (propietario/apoderado): destino del SMS de la URL de Conocimiento de
   * Cliente cuando SARLAFT exige generarla (fase 2). Se envía al servicio de generar URL vía MS.
   */
  protected readonly telefonoSarlaft = signal('');

  /**
   * Documentos cargados: mapa tipo -> nombre de archivo (para el uploader) y
   * mapa tipo -> resultado de validación (para bloquear inválidos).
   */
  protected readonly archivosCargados = signal<Readonly<Record<string, string>>>({});

  /** Archivos elegidos (en memoria): se suben al radicar; el borrador solo guarda sus nombres. */
  private readonly archivos = new Map<TipoDocumentoRadicacion, File>();
  /** Documentos ya subidos a la radicación pendiente: el reintento no los vuelve a subir. */
  private readonly subidos = new Set<TipoDocumentoRadicacion>();
  /** Huella del contenido por documento: avisa antes de subir el mismo archivo en dos documentos. */
  private readonly huellas = new Map<string, string>();
  private readonly tiposValidos = signal<ReadonlySet<TipoDocumentoRadicacion>>(new Set());

  /** Radicado devuelto por el backend tras un envío exitoso (Req 10, 11). */
  protected readonly radicado = signal<string | null>(null);
  /** Radicación ya creada que aún no llegó al área (falló la carga o el envío): el reintento la reutiliza. */
  protected readonly radicadoPendiente = signal<string | null>(null);
  /** Se volvió a la pantalla (p. ej. desde Contratos): los archivos no se conservan y hay que adjuntarlos de nuevo. */
  protected readonly readjuntarDocumentos = signal(false);

  /** Indicador de envío en curso. */
  protected readonly enviando = signal(false);

  // --- Paso 4: Validación SARLAFT (3 salidas del flujo 02) ---

  /** Último resultado de la API SARLAFT y a quién se consultó. */
  private readonly consultaSarlaft = signal<{
    readonly clave: string;
    readonly resultado: ResultadoSarlaftRadicacion;
  } | null>(null);

  /** Consulta SARLAFT en curso. */
  protected readonly consultandoSarlaft = signal(false);

  /** Error técnico de la consulta SARLAFT (no es una salida del flujo). */
  protected readonly errorSarlaft = signal<string | null>(null);

  /** Confirmación visual tras copiar el enlace de actualización. */
  protected readonly enlaceCopiado = signal(false);

  /** A quién se consulta SARLAFT: al apoderado si firma él; si no, al propietario. */
  protected readonly sujetoSarlaft = computed(() => sujetoSarlaft(this.firmaApoderado()));

  /** Nombre legible de la persona consultada para los textos de la UI. */
  protected readonly etiquetaSujetoSarlaft = computed(() => {
    if (this.sujetoSarlaft() === 'apoderado') {
      return 'apoderado';
    }
    return this.tipoPersona() === 'natural' ? 'propietario' : 'representante de la empresa';
  });

  /** Documento de la persona consultada en SARLAFT. */
  private readonly documentoSarlaft = computed(() =>
    this.sujetoSarlaft() === 'apoderado'
      ? { tipo: this.tipoDocumentoApoderado(), numero: this.numeroDocumentoApoderado() }
      : { tipo: this.tipoDocumentoPropietario(), numero: this.numeroDocumentoPropietario() },
  );

  /** Clave de la consulta que corresponde a lo que hay en pantalla. */
  private readonly claveSarlaftActual = computed(() =>
    claveConsultaSarlaft(
      this.sujetoSarlaft(),
      this.documentoSarlaft().tipo,
      this.documentoSarlaft().numero,
      this.tipoPersona(),
    ),
  );

  /**
   * Resultado SARLAFT vigente: solo aplica si se consultó a la misma persona
   * (firmante y documento) con el mismo tipo de persona; si cambian, hay que
   * reconsultar.
   */
  protected readonly resultadoSarlaft = computed<ResultadoSarlaftRadicacion | null>(() => {
    const consulta = this.consultaSarlaft();
    return consulta && consulta.clave === this.claveSarlaftActual() ? consulta.resultado : null;
  });

  /** Estado SARLAFT vigente, o `null` si aún no se consulta. */
  protected readonly estadoSarlaft = computed(() => this.resultadoSarlaft()?.estado ?? null);

  /**
   * Salida 1: la carga de documentos se habilita con SARLAFT actualizado, o desactualizado con el SARLAFT físico
   * (el formulario pasa a ser obligatorio en la lista y lo revisa el área; el backend aplica la misma regla).
   */
  protected readonly documentosHabilitados = computed(() =>
    permiteCargarDocumentos(this.estadoSarlaft()) || this.conSarlaftFisico(),
  );

  /** Se puede ofrecer el SARLAFT físico: firmante desactualizado o consulta no disponible. */
  protected readonly ofreceSarlaftFisico = computed(
    () =>
      !this.consultaSarlaftActiva ||
      this.estadoSarlaft() === 'DESACTUALIZADO' ||
      (this.estadoSarlaft() === null && this.sarlaftNoDisponible()),
  );

  /** El broker eligió cargar el SARLAFT físico (desactualizado o SARLAFT caído). */
  protected readonly conSarlaftFisico = computed(
    () => this.ofreceSarlaftFisico() && this.formularioSarlaftObligatorio(),
  );

  /** "Cargar SARLAFT físico": habilita los documentos con el formulario SARLAFT obligatorio. */
  protected elegirSarlaftFisico(): void {
    this.sarlaftRequiereFormulario.set(true);
  }

  /** Salida 3: el caso es consultable y el trámite termina en el Warehouse. */
  protected readonly casoConsultable = computed(() =>
    this.estadoSarlaft() === 'CONSULTABLE' ? this.resultadoSarlaft() : null,
  );

  /**
   * Datos completos para consultar: propietario, estudio, teléfono del firmante y, si aplica,
   * documento del apoderado. El teléfono es necesario para la fase 2 (generar URL por SMS).
   */
  protected readonly datosSarlaftCompletos = computed(() =>
    puedeConsultarSarlaftRadicacion(
      this.datosValidos(),
      this.firmaApoderado(),
      this.numeroDocumentoApoderado(),
    ) && this.telefonoSarlaft().trim().length >= 7
      && (!this.firmaApoderado() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.correoApoderado().trim())),
  );

  /** Habilita el botón de consulta SARLAFT. */
  protected readonly puedeConsultarSarlaft = computed(
    () => this.datosSarlaftCompletos() && !this.consultandoSarlaft(),
  );

  /** Conjunto obligatorio de documentos según la selección actual (Req 11, 12). */
  private readonly obligatorios = computed<readonly TipoDocumentoRadicacion[]>(() =>
    documentosRequeridosRadicacion({
      tipoPersona: this.tipoPersona(),
      firmaApoderado: this.firmaApoderado(),
      sarlaftRequiereFormulario: this.formularioSarlaftObligatorio(),
      requierePermisoSubarriendo: false,
      documentos: this.documentosCatalogo,
    }),
  );

  /** Documentos del apoderado, mostrados en su sección (catálogo, `aplica = APODERADO`, Req 10.2). */
  private readonly tiposApoderado = this.documentosCatalogo
    .filter((d) => d['aplica'] === 'APODERADO')
    .map((d) => d.codigo as TipoDocumentoRadicacion);

  /** Reglas del uploader para los documentos del apoderado (Req 10.2). */
  protected readonly reglasApoderado = computed<readonly ReglaDocumentoUploader[]>(() =>
    this.firmaApoderado()
      ? this.tiposApoderado.map((tipo) => this.reglaUploader(tipo, true))
      : [],
  );

  /**
   * Reglas del uploader para los documentos obligatorios por tipo de persona y
   * SARLAFT condicional, EXCLUYENDO los del apoderado (que van en su sección) (Req 35.7).
   */
  protected readonly reglasObligatorias = computed<readonly ReglaDocumentoUploader[]>(() =>
    this.obligatorios()
      .filter((tipo) => !this.tiposApoderado.includes(tipo))
      .map((tipo) => this.reglaUploader(tipo, true)),
  );

  /** El CTL se carga con su propio componente (valida antigüedad y dirección); el resto, en la lista. */
  protected readonly pideCtl = computed(() => this.obligatorios().includes('certificadoTradicion' as TipoDocumentoRadicacion));
  /** El contrato firmado tiene su propio cargador arriba (lector de contrato), no va en esta lista. */
  protected readonly reglasSinCtl = computed(() =>
    this.reglasObligatorias().filter((r) => r.id !== 'certificadoTradicion' && r.id !== DOCUMENTO_OPCIONAL),
  );
  /** Dirección del contrato leído, para detectar discrepancias con el CTL. */
  protected readonly direccionContrato = signal('');

  /** Lo que el CTL leído trae (círculo registral, titulares…) para mostrarlo y cruzarlo con el propietario. */
  protected readonly ctlLeido = signal<ValidacionCtl | null>(null);

  /** Aviso (no bloquea) cuando el propietario que se radica no figura entre los titulares del CTL. */
  protected readonly novedadCtl = computed(() =>
    novedadTitularesCtl(this.ctlLeido()?.titulares, this.numeroDocumentoPropietario()));

  protected onCtlValidado(r: ValidacionCtl): void {
    this.ctlLeido.set(r);
  }

  protected onCtlArchivo(archivo: File): void {
    this.onArchivo({ id: 'certificadoTradicion', archivo });
  }

  /** Regla del uploader para el contrato de arrendamiento firmado (opcional) (Req 11.3). */
  protected readonly reglaOpcional: ReglaDocumentoUploader = this.reglaUploader(
    DOCUMENTO_OPCIONAL,
    false,
  );

  /** Validez de los datos base de la radicación (Req 10.1): sin estudio APROBADO el paso no se completa. */
  protected readonly datosValidos = computed(
    () =>
      validarDatosRadicacion(
        this.numeroDocumentoPropietario(),
        this.numeroEstudioArrendamiento(),
      ).datosValidos && this.estudioAprobado(),
  );

  /** Tipos obligatorios que ya tienen un archivo válido cargado. */
  private readonly cargadosValidos = computed<readonly TipoDocumentoRadicacion[]>(() => {
    const validos = this.tiposValidos();
    return this.obligatorios().filter((tipo) => validos.has(tipo));
  });

  /** Documentos obligatorios pendientes de cargar (Req 11.4). */
  protected readonly faltantes = computed(() =>
    documentosObligatoriosFaltantes(
      {
        tipoPersona: this.tipoPersona(),
        firmaApoderado: this.firmaApoderado(),
        sarlaftRequiereFormulario: this.formularioSarlaftObligatorio(),
        requierePermisoSubarriendo: false,
        documentos: this.documentosCatalogo,
      },
      this.cargadosValidos(),
    ),
  );

  /** Etiquetas legibles de los documentos pendientes para el mensaje de UI (Req 11.4). */
  protected readonly etiquetasFaltantes = computed(() =>
    etiquetasDocumentos(this.faltantes(), this.etiquetaDocumento),
  );

  /**
   * Habilitación del envío: estudio APROBADO, SARLAFT actualizado y documentos
   * completos (Req 11.4). Un estudio NO_APROBADO (rechazado) o PENDIENTE (en trámite)
   * bloquea la radicación: no se puede radicar una póliza sin estudio aprobado.
   */
  protected readonly envioHabilitado = computed(() =>
    this.autorizacionDatos() &&
    this.contratoListo() &&
    this.estudioAprobado() &&
    this.documentosHabilitados() &&
    puedeEnviarRadicacion(
      {
        tipoPersona: this.tipoPersona(),
        firmaApoderado: this.firmaApoderado(),
        sarlaftRequiereFormulario: this.formularioSarlaftObligatorio(),
        requierePermisoSubarriendo: false,
        documentos: this.documentosCatalogo,
      },
      this.cargadosValidos(),
      this.datosValidos(),
    ),
  );

  /** Pasos del avance de la radicación (solo presentación; se deriva del estado real). */
  protected readonly pasos = PASOS_RADICACION;

  protected readonly pasoActivo = computed(() =>
    pasoActivoRadicacion(
      this.contratoListo(),
      this.datosSarlaftCompletos(),
      this.estadoSarlaft(),
      this.faltantes().length,
    ),
  );

  protected readonly totalObligatorios = computed(() => this.reglasObligatorias().length);

  protected readonly cargadosObligatorios = computed(
    () => this.totalObligatorios() - this.faltantes().length,
  );

  /** Checklist lateral: refleja en vivo qué falta para poder enviar. */
  protected readonly filasProgreso = computed<FilaResumen[]>(() => [
    {
      label: 'Contrato firmado',
      valor: !this.contratoFirmadoCargado() ? 'Pendiente'
        : this.leyendoContrato() ? 'Leyendo…'
        : this.contratoConfirmado() ? 'Confirmado'
        : this.faltantesContrato().length ? 'Faltan datos' : 'Por confirmar',
    },
    {
      label: 'Datos del propietario',
      valor: this.numeroDocumentoPropietario().trim().length > 0 ? 'Ingresados' : 'Pendiente',
    },
    {
      label: 'Estudio de arrendamiento',
      valor: this.estudioAprobado() ? 'Aprobado'
        : this.resultadoEstudio()?.estado === 'NO_APROBADO' ? 'No aprobado'
        : this.resultadoEstudio()?.estado === 'PENDIENTE' ? 'En proceso'
        : this.numeroEstudioArrendamiento().trim().length > 0 ? 'Sin consultar' : 'Pendiente',
    },
    { label: 'Firmante', valor: this.firmaApoderado() ? 'Apoderado' : 'Propietario' },
    {
      label: this.firmaApoderado() ? 'Conocimiento de Cliente (apoderado)' : 'Conocimiento de Cliente',
      valor: !this.consultaSarlaftActiva
        ? this.archivosCargados()['formularioSarlaft'] ? 'Formulario cargado' : 'Falta el formulario'
        : this.estadoSarlaft()
          ? this.catalogo.etiqueta('sarlaft_resultado', this.estadoSarlaft()!.toLowerCase())
          : 'Sin consultar',
    },
    {
      label: 'Tipo de persona',
      valor: this.tipoPersona() === 'natural' ? 'Natural' : 'Jurídica',
    },
  ]);

  /** ¿Hay avance que se perdería al cancelar? */
  protected readonly hayAvance = computed(
    () =>
      this.numeroDocumentoPropietario().trim().length > 0 ||
      this.numeroEstudioArrendamiento().trim().length > 0 ||
      this.numeroDocumentoApoderado().trim().length > 0 ||
      Object.keys(this.archivosCargados()).length > 0,
  );

  protected readonly confirmarCancelar = signal(false);
  private readonly auth = inject(AuthService);
  /** La solicitud se retomó del borrador (sesión cerrada, recarga o salida a otra sección). */
  protected readonly retomado = signal(false);

  constructor() {
    this.restaurarBorrador(this.borrador.formulario() as Record<string, never> | null);
    this.retomado.set(this.hayAvance() || this.readjuntarDocumentos());
    this.auth.mantenerSesionActiva().pipe(takeUntilDestroyed()).subscribe();
    // Con una cotización de origen, sus valores completan lo que el contrato firmado no traiga.
    const cotizacion = this.cotizacion();
    if (cotizacion) {
      this.sumarDatosContrato(datosDeCotizacion(cotizacion, this.ciudadesCatalogo));
    }
    // Contrato firmado cargado en Contratación: se adjunta aquí como documento de la radicación.
    const firmado = this.borrador.archivoContratoFirmado();
    if (firmado) {
      this.onContratoFirmado(firmado);
      this.borrador.archivoContratoFirmado.set(null);
    }
    // Todo cambio del formulario queda en el borrador: al volver del contrato no se pierde nada.
    effect(() => this.borrador.formulario.set(this.instantanea()));
  }

  /** Estado del formulario serializable (sin archivos binarios: solo nombres y tipos válidos). */
  private instantanea(): Readonly<Record<string, unknown>> {
    return {
      tipoDocumentoPropietario: this.tipoDocumentoPropietario(),
      numeroDocumentoPropietario: this.numeroDocumentoPropietario(),
      numeroEstudioArrendamiento: this.numeroEstudioArrendamiento(),
      documentoInquilino: this.documentoInquilino(),
      resultadoEstudio: this.resultadoEstudio(),
      tipoPersona: this.tipoPersona(),
      firmaApoderado: this.firmaApoderado(),
      tipoDocumentoApoderado: this.tipoDocumentoApoderado(),
      numeroDocumentoApoderado: this.numeroDocumentoApoderado(),
      correoApoderado: this.correoApoderado(),
      sarlaftRequiereFormulario: this.sarlaftRequiereFormulario(),
      // Sin esto, al volver de Contratos con SARLAFT caído se pierde la salida del SARLAFT físico y los documentos se bloquean.
      sarlaftNoDisponible: this.sarlaftNoDisponible(),
      telefonoSarlaft: this.telefonoSarlaft(),
      consultaSarlaft: this.consultaSarlaft(),
      // Los archivos no se pueden guardar en el borrador: solo se recuerda que hubo documentos para pedirlos de nuevo.
      habiaDocumentos: Object.keys(this.archivosCargados()).length > 0 || this.readjuntarDocumentos(),
      radicadoPendiente: this.radicadoPendiente(),
      autorizacionDatos: this.autorizacionDatos(),
      datosContrato: this.datosContrato(),
    };
  }

  /** Repone el formulario desde el borrador; con `{}` lo deja en blanco (nueva radicación). */
  private restaurarBorrador(f: Record<string, never> | null): void {
    if (!f) {
      return;
    }
    this.tipoDocumentoPropietario.set(f['tipoDocumentoPropietario'] ?? 'CC');
    this.numeroDocumentoPropietario.set(f['numeroDocumentoPropietario'] ?? '');
    this.numeroEstudioArrendamiento.set(f['numeroEstudioArrendamiento'] ?? '');
    this.documentoInquilino.set(f['documentoInquilino'] ?? '');
    this.resultadoEstudio.set(f['resultadoEstudio'] ?? null);
    this.tipoPersona.set(f['tipoPersona'] ?? 'natural');
    this.firmaApoderado.set(f['firmaApoderado'] ?? false);
    this.tipoDocumentoApoderado.set(f['tipoDocumentoApoderado'] ?? 'CC');
    this.numeroDocumentoApoderado.set(f['numeroDocumentoApoderado'] ?? '');
    this.correoApoderado.set(f['correoApoderado'] ?? '');
    this.sarlaftRequiereFormulario.set(f['sarlaftRequiereFormulario'] ?? false);
    this.sarlaftNoDisponible.set(f['sarlaftNoDisponible'] ?? false);
    this.telefonoSarlaft.set(f['telefonoSarlaft'] ?? '');
    this.consultaSarlaft.set(f['consultaSarlaft'] ?? null);
    // Sin los archivos no hay documentos válidos: se marcan para adjuntar de nuevo (antes se mostraban como
    // cargados y el envío creaba la radicación sin documentos → 422 documentos_incompletos en el Warehouse).
    this.archivos.clear();
    this.subidos.clear();
    this.huellas.clear();
    this.archivosCargados.set({});
    this.tiposValidos.set(new Set());
    this.readjuntarDocumentos.set(Boolean(f['habiaDocumentos']) || Object.keys(f['archivosCargados'] ?? {}).length > 0);
    this.radicadoPendiente.set(f['radicadoPendiente'] ?? null);
    this.autorizacionDatos.set(f['autorizacionDatos'] ?? false);
    // El contrato firmado se vuelve a cargar con los documentos; sus datos se conservan pero se confirman de nuevo.
    this.datosContrato.set({ ...DATOS_CONTRATO_VACIOS, ...((f['datosContrato'] as Partial<DatosContratoFirmado> | undefined) ?? {}) });
    this.contratoConfirmado.set(false);
    this.contratoRegistrado = null;
  }

  /** Tras radicar: deja la pantalla lista para una nueva radicación (sin borrador ni datos anteriores). */
  protected nuevaRadicacion(): void {
    this.borrador.limpiar();
    this.restaurarBorrador({});
    this.observaciones.set('');
    this.readjuntarDocumentos.set(false);
    this.radicado.set(null);
  }

  protected cancelar(): void {
    if (this.hayAvance()) {
      this.confirmarCancelar.set(true);
    } else {
      this.salir();
    }
  }

  protected salir(): void {
    this.confirmarCancelar.set(false);
    this.borrador.limpiar();
    void this.router.navigate(['/app/seguimiento']);
  }

  /**
   * Consulta el Estudio Digital del Libertador (paso 2) con el número de estudio
   * (consecutivo) y la cédula del inquilino. El backend consulta el estudio real,
   * enmascara la PII y devuelve el estado (APROBADO/NO_APROBADO/PENDIENTE) junto con
   * los datos del inquilino e inmueble que servirán para poblar el contrato (Req 5.3–5.6).
   */
  protected consultarEstudio(): void {
    if (!this.puedeConsultarEstudio()) {
      return;
    }
    this.consultandoEstudio.set(true);
    this.errorEstudio.set(null);
    this.resultadoEstudio.set(null);

    this.radicacionService
      .consultarEstudio(
        this.numeroEstudioArrendamiento().trim(),
        this.documentoInquilino().trim(),
        this.tipoDocumentoInquilino(),
      )
      .subscribe({
        next: (resultado) => {
          this.resultadoEstudio.set(resultado);
          this.consultandoEstudio.set(false);
          this.cargarNovedades(resultado);
        },
        error: () => {
          this.errorEstudio.set(
            'No pudimos consultar el estudio en este momento. Verifica el número y la cédula del inquilino e intenta de nuevo.',
          );
          this.consultandoEstudio.set(false);
        },
      });
  }

  private cargarNovedades(resultado: ResultadoEstudioArrendamiento): void {
    this.novedadesEstudio.set([]);
    this.personasEstudio.set(null);
    if (resultado.estado !== 'APROBADO') {
      return;
    }
    this.contratoService.prellenado(this.numeroEstudioArrendamiento().trim(), this.documentoInquilino().replace(/\D/g, ''),
      this.tipoDocumentoInquilino()).subscribe({
      next: (p) => {
        this.personasEstudio.set({ inquilino: p.arrendatario, codeudores: p.deudores });
        this.sumarEstudio(p);
        this.estudioPrellenado.set(p);
      },
      error: () => this.personasEstudio.set(null),
    });
  }

  /**
   * Consulta la API SARLAFT (paso 4). El backend decide la salida:
   * actualizado -> documentos; desactualizado -> URL al firmante y reconsulta;
   * consultable -> el caso queda en el Warehouse y el trámite termina.
   * También se usa para reconsultar tras la actualización.
   */
  protected consultarSarlaft(): void {
    if (!this.puedeConsultarSarlaft()) {
      return;
    }
    const clave = this.claveSarlaftActual();
    const documento = this.documentoSarlaft();
    this.consultandoSarlaft.set(true);
    this.errorSarlaft.set(null);
    this.sarlaftNoDisponible.set(false);
    this.enlaceCopiado.set(false);

    this.radicacionService
      .consultarSarlaft({
        sujeto: this.sujetoSarlaft(),
        tipoDocumento: documento.tipo,
        numeroDocumento: documento.numero.trim(),
        telefono: this.telefonoSarlaft().trim(),
        tipoPersona: this.tipoPersona(),
        numeroEstudioArrendamiento: this.numeroEstudioArrendamiento().trim(),
      })
      .subscribe({
        next: (resultado) => {
          this.consultaSarlaft.set({ clave, resultado });
          this.consultandoSarlaft.set(false);
          // Como el cotizador: si hay que actualizar, el formulario de SARLAFT se abre de una (si el navegador
          // bloquea la ventana, queda el botón "Abrir formulario de actualización").
          if (resultado.estado === 'DESACTUALIZADO' && resultado.enlaceActualizacion) {
            this.abrirEnlaceSarlaft();
          }
        },
        error: () => {
          this.errorSarlaft.set(
            'El servicio no respondió. Intenta de nuevo en unos minutos o sigue con el formulario SARLAFT '
              + 'diligenciado y firmado: lo revisamos al validar los documentos.',
          );
          this.sarlaftNoDisponible.set(true);
          this.consultandoSarlaft.set(false);
        },
      });
  }

  /** Abre el formulario de actualización de Conocimiento de Cliente en una pestaña nueva. */
  protected abrirEnlaceSarlaft(): void {
    abrirFormularioSarlaft(this.resultadoSarlaft()?.enlaceActualizacion);
  }

  /** Copia la URL de actualización SARLAFT para compartirla con el firmante. */
  protected copiarEnlaceSarlaft(): void {
    const enlace = this.resultadoSarlaft()?.enlaceActualizacion;
    if (!enlace) {
      return;
    }
    void navigator.clipboard
      ?.writeText(enlace)
      .then(() => this.enlaceCopiado.set(true))
      .catch(() => this.enlaceCopiado.set(false));
  }

  /** Descarta un resultado consultable para corregir los datos de la persona consultada. */
  protected corregirDatosSarlaft(): void {
    this.consultaSarlaft.set(null);
    this.errorSarlaft.set(null);
  }

  /** Valor del radio de firmante (propietario/apoderado) para el binding. */
  protected readonly firmante = computed(() =>
    this.firmaApoderado() ? 'apoderado' : 'propietario',
  );

  /** Actualiza el estado de apoderado al elegir el firmante del contrato (Req 10.2). */
  protected onCambioFirmante(valor: string): void {
    this.firmaApoderado.set(valor === 'apoderado');
  }

  /** Cambia el tipo de persona al seleccionar una pestaña (Req 10.3, 10.4). */
  protected onCambioTipoPersona(id: string): void {
    const tipo: TipoPersona = id === 'juridica' ? 'juridica' : 'natural';
    this.tipoPersona.set(tipo);
    // El SARLAFT condicional solo aplica a Persona_Natural (Req 12.1, 12.3).
    if (tipo === 'juridica') {
      this.sarlaftRequiereFormulario.set(false);
    }
  }

  /**
   * Procesa un archivo seleccionado para un documento: valida MIME/tamaño/vigencia
   * con la lógica pura reutilizada y actualiza el estado de cargados/validez.
   * El backend revalida siempre (Req 13.5).
   */
  protected onArchivo(evento: ArchivoSeleccionado): void {
    const tipo = evento.id as TipoDocumentoRadicacion;
    // La vigencia (CTL ≤ 90 días, existencia ≤ 30) la verifica el área sobre la fecha de expedición del documento.
    const regla = { ...reglaDesdeCatalogo(this.documentosCatalogo.find((d) => d.codigo === tipo)), vigenciaMaxDias: null };
    const hoyIso = new Date().toISOString();
    const resultado = validarDocumento(
      {
        nombre: evento.archivo.name,
        // El navegador expone el MIME real del archivo; si no es permitido, se rechaza.
        tipoMime: evento.archivo.type as never,
        tamanoBytes: evento.archivo.size,
        fechaEmision: undefined,
      },
      regla,
      hoyIso,
    );

    if (evento.archivo.size === 0) {
      this.feedback.toast({ variante: 'error', mensaje: `El archivo de "${this.etiquetaDocumento[tipo] ?? tipo}" está vacío. Elige otro.` });
      return;
    }
    if (!resultado.valido) {
      this.feedback.toast({ variante: 'error', mensaje: `El archivo de "${this.etiquetaDocumento[tipo] ?? tipo}" no cumple los requisitos de carga.` });
      return;
    }

    this.archivos.set(tipo, evento.archivo);
    this.subidos.delete(tipo);
    this.archivosCargados.update((actual) => ({
      ...actual,
      [tipo]: evento.archivo.name,
    }));
    this.tiposValidos.update((actual) => {
      const siguiente = new Set(actual);
      siguiente.add(tipo);
      return siguiente;
    });
    void this.avisarSiEsDuplicado(tipo, evento.archivo);
  }

  /** Si el archivo es idéntico al de otro documento, lo descarta e indica en cuál ya está (el servidor revalida). */
  private async avisarSiEsDuplicado(tipo: TipoDocumentoRadicacion, archivo: File): Promise<void> {
    const huella = await huellaArchivo(archivo);
    if (huella === null) {
      return;
    }
    const duplicado = tipoConMismaHuella(this.huellas, tipo, huella);
    if (duplicado === undefined) {
      this.huellas.set(tipo, huella);
      return;
    }
    this.huellas.delete(tipo);
    this.archivos.delete(tipo);
    this.subidos.delete(tipo);
    this.archivosCargados.update(({ [tipo]: _quitado, ...resto }) => resto);
    this.tiposValidos.update((actual) => {
      const siguiente = new Set(actual);
      siguiente.delete(tipo);
      return siguiente;
    });
    const nombre = (t: string): string => this.etiquetaDocumento[t] ?? t;
    this.feedback.toast({
      variante: 'error',
      mensaje: `Ese archivo ya está cargado como "${nombre(duplicado)}". No puedes usar el mismo documento para "${nombre(tipo)}".`,
    });
  }

  // --- Resumen y confirmación: el broker ve toda la data con la que se radica antes de enviarla ------------
  protected readonly resumenAbierto = signal(false);

  /** «Revisar y enviar»: abre el resumen; el envío solo sale desde su confirmación. */
  protected revisarEnvio(): void {
    if (this.envioHabilitado() && !this.enviando()) {
      this.resumenAbierto.set(true);
    }
  }

  protected confirmarEnvio(): void {
    this.resumenAbierto.set(false);
    this.enviar();
  }

  /** Toda la información con la que se radica la póliza, agrupada como la leerá el analista. */
  protected readonly resumenRadicacion = computed<readonly SeccionFicha[]>(() => {
    const d = this.datosContrato();
    const tipoDoc = (t: string) => this.etiquetaTipoDocumento[t] ?? t;
    const nombre = (n: string, a: string) => [n, a].filter((x) => x.trim()).join(' ');
    const fecha = (iso: string) => this.fechaLarga(iso);
    const estudio = this.resultadoEstudio();
    const cot = this.cotizacion();
    const archivos = this.archivosCargados();
    const sarlaft = !this.consultaSarlaftActiva
      ? (archivos['formularioSarlaft'] ? 'Formulario cargado' : 'Sin formulario')
      : this.estadoSarlaft() ? this.catalogo.etiqueta('sarlaft_resultado', this.estadoSarlaft()!.toLowerCase()) : 'Sin consultar';
    const firma = this.tiposFirma.find((f) => f.codigo === d.tipoFirma)?.descripcion;
    const secciones: SeccionFicha[] = [
      {
        titulo: 'Propietario (cliente)', icono: 'person', datos: [
          { etiqueta: 'Nombre', valor: nombre(d.propietarioNombres, d.propietarioApellidos), destacado: true },
          { etiqueta: 'Documento', valor: `${tipoDoc(this.tipoDocumentoPropietario())} ${this.numeroDocumentoPropietario()}` },
          { etiqueta: 'Celular', valor: d.propietarioCelular },
          { etiqueta: 'Correo', valor: d.propietarioCorreo },
          { etiqueta: 'Tipo de persona', valor: this.tipoPersona() === 'natural' ? 'Natural' : 'Jurídica' },
        ],
      },
      {
        titulo: 'Inquilino', icono: 'badge', datos: [
          { etiqueta: 'Nombre', valor: nombre(d.inquilinoNombres, d.inquilinoApellidos), destacado: true },
          { etiqueta: 'Documento', valor: `${tipoDoc(this.tipoDocumentoInquilino())} ${this.documentoInquilino()}` },
          ...(this.personasEstudio()?.codeudores ?? []).map((c, i) => ({
            etiqueta: `Codeudor ${i + 1}`, valor: `${nombre(c.nombres ?? '', c.apellidos ?? '')} · ${c.tipoIdentificacion ?? ''} ${c.numeroIdentificacion ?? ''}`,
          })),
        ],
      },
      {
        titulo: 'Inmueble', icono: 'home', datos: [
          { etiqueta: 'Dirección', valor: d.direccion, ancho: true },
          { etiqueta: 'Ciudad', valor: d.ciudad },
          { etiqueta: 'Uso', valor: d.uso === 'COMERCIO' ? 'Comercio' : 'Vivienda' },
          { etiqueta: 'Tipo de inmueble', valor: d.tipoInmueble || null },
          { etiqueta: 'Matrícula inmobiliaria', valor: d.matricula || null },
          { etiqueta: 'Garaje', valor: d.garaje || null },
          { etiqueta: 'Depósito', valor: d.deposito || null },
        ],
      },
      {
        titulo: 'Condiciones del contrato firmado', icono: 'request_quote', datos: [
          { etiqueta: 'Canon mensual', valor: formatearCop(Number(d.canon)), destacado: true },
          { etiqueta: 'Cuota de administración', valor: d.administracion ? formatearCop(Number(d.administracion)) : 'No tiene' },
          { etiqueta: 'Fecha de inicio', valor: fecha(d.fechaInicio) },
          { etiqueta: 'Duración', valor: `${d.duracionMeses} meses` },
          { etiqueta: 'Día de pago del canon', valor: d.diaPago },
          { etiqueta: 'Forma de pago del canon', valor: d.formaPago === 'transferencia' ? `Transferencia · cuenta ${d.numeroCuenta}` : 'Efectivo' },
          { etiqueta: 'Firma del contrato', valor: firma ?? null },
          { etiqueta: 'Cláusulas adicionales', valor: d.tieneClausulas === 'SI' ? d.clausulas.trim() : 'No tiene', ancho: d.tieneClausulas === 'SI' },
        ],
      },
      {
        titulo: 'Estudio de arrendamiento', icono: 'task_alt', datos: [
          { etiqueta: 'Número de estudio', valor: this.numeroEstudioArrendamiento() },
          { etiqueta: 'Estado', valor: estudio?.estado === 'APROBADO' ? 'Aprobado' : estudio?.estado ?? null },
          ...(cot ? [{ etiqueta: 'Cotización', valor: `${cot.referencia} · prima total ${formatearCop(cot.total)}` }] : []),
        ],
      },
      {
        titulo: 'Firmante y Conocimiento de Cliente', icono: 'draw', datos: [
          { etiqueta: 'Firma el contrato', valor: this.firmaApoderado() ? 'Apoderado' : 'Propietario' },
          ...(this.firmaApoderado() ? [
            { etiqueta: 'Documento del apoderado', valor: `${tipoDoc(this.tipoDocumentoApoderado())} ${this.numeroDocumentoApoderado()}` },
            { etiqueta: 'Correo del apoderado', valor: this.correoApoderado() || null },
          ] : []),
          { etiqueta: 'Conocimiento de Cliente', valor: sarlaft },
        ],
      },
      {
        titulo: 'Documentos', icono: 'folder', datos: [
          { etiqueta: 'Contrato de arrendamiento firmado', valor: archivos[DOCUMENTO_OPCIONAL] ?? null },
          ...this.cargadosValidos().filter((t) => t !== DOCUMENTO_OPCIONAL)
            .map((t) => ({ etiqueta: this.etiquetaDocumento[t] ?? t, valor: archivos[t] ?? 'Cargado' })),
          ...(this.observaciones().trim() ? [{ etiqueta: 'Observaciones', valor: this.observaciones().trim(), ancho: true }] : []),
        ],
      },
    ];
    // En una confirmación solo se muestra lo que viaja: los opcionales vacíos (garaje, depósito…) no aparecen.
    return secciones.map((s) => ({ ...s, datos: s.datos.filter((d) => d.valor !== null && d.valor !== undefined && String(d.valor).trim() !== '') }));
  });

  /** Envía la radicación al backend cuando el envío está habilitado (Req 11.4). */
  protected enviar(): void {
    if (!this.envioHabilitado() || this.enviando()) {
      return;
    }
    this.enviando.set(true);

    const contrato = this.solicitudContrato();
    if (!contrato) {
      this.enviando.set(false);
      return;
    }
    const clave = JSON.stringify(contrato);
    const datos = (contratoReferencia: string) => construirPayloadRadicacion({
      contratoReferencia,
      numeroEstudioArrendamiento: this.numeroEstudioArrendamiento(),
      tipoDocumentoInquilino: this.tipoDocumentoInquilino(),
      documentoInquilino: this.documentoInquilino(),
      documentosCargados: [...this.cargadosValidos()],
      autorizacionDatos: this.autorizacionDatos(),
      tipoPersona: this.tipoPersona(),
      firmaApoderado: this.firmaApoderado(),
      tipoDocumentoApoderado: this.tipoDocumentoApoderado(),
      documentoApoderado: this.numeroDocumentoApoderado(),
      correoApoderado: this.firmaApoderado() ? this.correoApoderado().trim() : undefined,
      // La novedad del CTL viaja como observación para que el analista la revise (no bloquea la radicación).
      observaciones: [this.observaciones().trim(), this.novedadCtl()].filter((t) => !!t).join(' · ').slice(0, 2000),
      vocabulario: this.documentosCatalogo.filter((d) => d['aplica'] !== 'OPCIONAL').map((d) => d.codigo),
    });
    const registro$: Observable<string> = this.contratoRegistrado?.clave === clave
      ? of(this.contratoRegistrado.referencia)
      : this.contratoService.generar(contrato).pipe(map((r) => {
        this.contratoRegistrado = { clave, referencia: r.radicado };
        return r.radicado;
      }));

    // Radica, sube cada documento y envía al área (fila en el Warehouse en "Pendiente Validación Documental").
    let codigo = '';
    let etapa: EtapaEnvio = 'creacion';
    let tipoEnCurso = '';
    const pendiente = this.radicadoPendiente();
    const creacion$: Observable<{ readonly radicado: string }> = pendiente
      ? of({ radicado: pendiente })
      : registro$.pipe(switchMap((referencia) => this.radicacionService.radicar(datos(referencia))));
    creacion$
      .pipe(
        switchMap((respuesta) => {
          codigo = respuesta.radicado;
          etapa = 'documentos';
          // Si la carga o el envío fallan, el reintento sube los documentos a ESTA radicación (no crea otra).
          this.radicadoPendiente.set(codigo);
          // Solo se suben los que faltan: en un reintento los ya cargados no se repiten.
          const tipos = this.cargadosValidos().filter((t) => this.archivos.has(t) && !this.subidos.has(t));
          return concat(...tipos.map((t) => defer(() => {
            tipoEnCurso = t;
            return this.radicacionService.subirDocumento(codigo, t, this.archivos.get(t)!);
          }).pipe(tap(() => this.subidos.add(t))))).pipe(
            toArray(),
            switchMap(() => {
              etapa = 'envio';
              return this.radicacionService.enviarAlArea(codigo);
            }),
          );
        }),
      )
      .subscribe({
      next: () => this.terminarRadicacion(codigo),
      error: (err: unknown) => {
        // Si el área ya había recibido el envío (la respuesta se perdió) el reintento recibe 409 sin campos: no es un
        // fallo, la solicitud está enviada.
        if (etapa === 'envio' && (err as { status?: number } | null)?.status === 409 &&
            !((err as { error?: { fields?: unknown[] } } | null)?.error?.fields?.length)) {
          this.terminarRadicacion(codigo);
          return;
        }
        // Se conserva el formulario. Si la solicitud ya quedó creada se dice en qué etapa se cortó, que no se radique de
        // nuevo y cómo continuar; el código queda visible y el aviso no se cierra por accidente (Esc o clic afuera).
        const documento = String(this.documentosCatalogo.find((d) => d.codigo === tipoEnCurso)?.descripcion ?? '');
        const aviso = mensajeErrorEnvioRadicacion(err, codigo, etapa, documento);
        this.enviando.set(false);
        this.feedback.error({
          titulo: aviso.titulo,
          mensaje: aviso.mensaje,
          codigo: aviso.codigo,
          ...(aviso.codigo ? { cierrePorEsc: false, cierrePorFondo: false } : {}),
          // «Reintentar envío» solo cuando repetir la acción puede resolverlo; reutiliza el mismo radicado.
          ...(aviso.reintentable ? { acciones: { confirmar: 'Cerrar', reintentar: 'Reintentar envío' } } : {}),
          alResolver: (resultado) => {
            if (resultado === 'reintentar') this.enviar();
          },
        });
      },
    });
  }

  /** Radicada y enviada al área: el borrador (cotización, contrato y formulario) ya no aplica. */
  private terminarRadicacion(codigo: string): void {
    this.enviando.set(false);
    this.nuevaRadicacion();
    this.radicado.set(codigo);
    this.feedback.exito({
      titulo: '¡Radicación enviada!',
      mensaje: `Tu radicado es ${codigo}. El equipo revisará la documentación y verás el avance en Seguimiento.`,
      acciones: { confirmar: 'Entendido' },
    });
  }

  private readonly contratoService = inject(ContratoService);

  /** El contrato firmado cargado se adjunta a la solicitud y se lee; si no se puede leer, el broker escribe los datos. */
  protected onContratoFirmado(archivo: File): void {
    this.onArchivo({ id: DOCUMENTO_OPCIONAL, archivo });
    this.contratoConfirmado.set(false);
    this.contratoRegistrado = null;
    this.leyendoContrato.set(true);
  }

  /** Cómo se firmó el contrato que se carga (el Consolidado lo pide: firma electrónica o por notaría). */
  protected readonly tiposFirma = this.catalogo.opciones('tipo_firma');

  /** El inmueble del estudio está en un departamento bloqueado (Antioquia): se avisa; el servidor decide. */
  protected readonly estudioSinCobertura = computed(() =>
    inmuebleEnDepartamentoBloqueado(
      this.resultadoEstudio()?.inmueble,
      this.catalogo.opciones('ciudad').filter((c) => departamentoBloqueado(String(c['departamento'] ?? '')))
        .map((c) => c.descripcion),
    ),
  );

  /** Lo leído del contrato firmado manda; los documentos de las partes solo se llenan si el broker no los escribió. */
  protected onContratoLeido(lectura: LecturaContratoResponse): void {
    this.leyendoContrato.set(false);
    this.direccionContrato.set(lectura.inmueble.direccionCompleta ?? '');
    this.documentoInquilinoContrato.set(lectura.arrendatario.numeroIdentificacion ?? null);
    this.firmaLeida.set(lectura.firma ?? null);
    this.firmadoLeido.set(lectura.firmado ?? null);
    if (!this.numeroDocumentoPropietario().trim() && lectura.arrendador.numeroIdentificacion) {
      this.numeroDocumentoPropietario.set(lectura.arrendador.numeroIdentificacion);
    }
    if (!this.documentoInquilino().trim() && lectura.arrendatario.numeroIdentificacion) {
      this.documentoInquilino.set(lectura.arrendatario.numeroIdentificacion);
    }
    // El contrato leído va primero: sus datos reemplazan los que venían de la cotización o el estudio.
    const anteriores = this.datosContrato();
    this.datosContrato.set(completarDatos(DATOS_CONTRATO_VACIOS, datosDeLectura(lectura, this.ciudadesCatalogo)));
    this.sumarDatosContrato(anteriores);
    this.abrirDatosContrato();
  }

  /** No se pudo leer el contrato: sigue igual y el broker escribe los datos en el modal. */
  protected onContratoNoLeido(): void {
    this.leyendoContrato.set(false);
    this.abrirDatosContrato();
  }

  // --- Datos del contrato firmado ---------------------------------------------------------------------
  /**
   * Datos del contrato firmado que respaldan la solicitud: del contrato leído, de la solicitud y del estudio o la
   * cotización; lo que falte se pide en un modal con sus campos y el broker lo confirma. Los contratos elaborados en
   * el portal no se usan (no están firmados) y nunca se redirige a otra pantalla.
   */
  protected readonly datosContrato = signal<DatosContratoFirmado>(DATOS_CONTRATO_VACIOS);
  protected readonly contratoConfirmado = signal(false);
  protected readonly modalContratoAbierto = signal(false);
  /** Leyendo el contrato firmado (el modal se abre al terminar, con lo que se haya podido leer). */
  protected readonly leyendoContrato = signal(false);
  /** Muestra en el modal todos los campos, no solo los que faltan. */
  protected readonly editarTodoContrato = signal(false);
  /** Intentó confirmar con datos pendientes: se marcan los campos. */
  protected readonly intentoConfirmarContrato = signal(false);
  /** Contrato registrado al enviar: un reintento con los mismos datos lo reutiliza en vez de crear otro. */
  private contratoRegistrado: { readonly clave: string; readonly referencia: string } | null = null;
  /** Ya se cargó el contrato firmado (paso 1). */
  protected readonly contratoFirmadoCargado = computed(() => this.tiposValidos().has(DOCUMENTO_OPCIONAL));
  protected readonly etiquetasDatosContrato = ETIQUETAS_DATOS_CONTRATO;
  protected readonly ciudadesCatalogo = this.catalogo.opciones('ciudad').map((c) => c.descripcion)
    .sort((a, b) => a.localeCompare(b, 'es'));
  /** Datos del contrato que faltan o no son válidos (con las reglas del servidor). */
  protected readonly faltantesContrato = computed(() => datosFaltantes(
    this.datosContrato(),
    { tipo: this.tipoDocumentoPropietario(), numero: this.numeroDocumentoPropietario() },
    { tipo: this.tipoDocumentoInquilino(), numero: this.documentoInquilino() },
  ));
  /** Campos que se muestran en el modal: los que faltaban al abrirlo (no desaparecen mientras se escriben). */
  protected readonly camposModalContrato = signal<readonly (keyof DatosContratoFirmado)[]>([]);
  /** Datos opcionales del inmueble (matrícula, garaje, depósito) que el contrato no trajo: se piden «si aplica». */
  protected readonly opcionalesModalContrato = signal<readonly (keyof DatosContratoFirmado)[]>([]);
  /** Contrato listo para registrarse al enviar (null mientras falte algo). */
  private readonly solicitudContrato = computed(() => solicitudDeContrato(
    this.datosContrato(),
    {
      propietario: { tipo: this.tipoDocumentoPropietario(), numero: this.numeroDocumentoPropietario() },
      inquilino: { tipo: this.tipoDocumentoInquilino(), numero: this.documentoInquilino() },
      cotizacionReferencia: this.cotizacion()?.referencia,
      numeroEstudio: this.numeroEstudioArrendamiento().trim(),
    },
    this.catalogosContrato(),
  ));
  /** Contrato firmado cargado, con sus datos completos y confirmados por el broker. */
  protected readonly contratoListo = computed(() =>
    this.contratoFirmadoCargado() && this.contratoConfirmado() && this.solicitudContrato() !== null);

  private catalogosContrato() {
    const usos = this.catalogo.opciones('uso_inmueble');
    return {
      ciudades: this.ciudadesCatalogo,
      usoVivienda: usos.find((u) => u['plantilla'] !== 'COMERCIO')?.descripcion ?? 'Vivienda',
      usoComercio: usos.find((u) => u['plantilla'] === 'COMERCIO')?.descripcion ?? 'Comercial',
    };
  }

  /** Abre el modal con los campos que faltan (o todos, si el broker quiere corregir algo). */
  protected abrirDatosContrato(todos = false): void {
    const faltan = this.faltantesContrato();
    const d = this.datosContrato();
    this.editarTodoContrato.set(todos);
    this.camposModalContrato.set(faltan);
    this.opcionalesModalContrato.set(DATOS_CONTRATO_OPCIONALES.filter((c) => !d[c].trim()));
    this.intentoConfirmarContrato.set(false);
    this.modalContratoAbierto.set(true);
  }

  /** ¿El campo se muestra editable en el modal? */
  protected campoEnModal(campo: keyof DatosContratoFirmado): boolean {
    return this.editarTodoContrato() || this.camposModalContrato().includes(campo);
  }

  /** Valor legible de un dato del contrato (pesos, fecha larga, meses). */
  protected valorDatoContrato(campo: keyof DatosContratoFirmado): string {
    const v = this.datosContrato()[campo];
    switch (campo) {
      case 'canon':
      case 'administracion':
        return formatearCop(Number(v));
      case 'fechaInicio':
        return this.fechaLarga(v);
      case 'duracionMeses':
        return `${v} meses`;
      case 'tipoFirma':
        return this.tiposFirma.find((f) => f.codigo === v)?.descripcion ?? v;
      default:
        return v;
    }
  }

  private fechaLarga(iso: string): string {
    return /^\d{4}-\d{2}-\d{2}$/.test(iso)
      ? new Date(`${iso}T12:00:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' }) : iso;
  }

  /** El broker cambia un dato del contrato: hay que volver a confirmarlo. */
  protected cambiarDatoContrato(campo: keyof DatosContratoFirmado, valor: string): void {
    this.datosContrato.update((d) => ({ ...d, [campo]: valor ?? '' }));
    this.contratoConfirmado.set(false);
  }

  /** Confirma los datos del contrato; si algo falta, se queda abierto y lo marca. */
  protected confirmarDatosContrato(): void {
    this.intentoConfirmarContrato.set(true);
    const faltan = this.faltantesContrato();
    if (faltan.length) {
      // Si falta algo que no estaba en pantalla (p. ej. la cuenta al elegir transferencia), se muestra también.
      this.camposModalContrato.update((c) => [...new Set([...c, ...faltan])]);
      return;
    }
    this.contratoConfirmado.set(true);
    this.modalContratoAbierto.set(false);
  }

  /** Suma una fuente de datos al contrato sin pisar lo que ya hay (ni lo que escribió el broker). */
  private sumarDatosContrato(fuente: Partial<DatosContratoFirmado>): void {
    this.datosContrato.update((d) => completarDatos(d, fuente));
  }

  /** El estudio aprobado completa lo que el contrato firmado y la solicitud no trajeron (inquilino e inmueble). */
  /** Datos del estudio aprobado y documento del inquilino del contrato leído: con ellos se avisan diferencias. */
  private readonly estudioPrellenado = signal<PrellenadoContrato | null>(null);
  private readonly documentoInquilinoContrato = signal<string | null>(null);

  /** Lo que el analista podría devolver: se le muestra al broker antes de enviar (no bloquea). */
  protected readonly diferencias = computed(() => diferenciasSolicitud({
    datos: this.datosContrato(),
    documentoConsultado: this.documentoInquilino(),
    documentoInquilinoContrato: this.documentoInquilinoContrato(),
    estudio: this.estudioPrellenado(),
    cotizacion: this.cotizacion(),
    firmaLeida: this.firmaLeida(),
    firmadoLeido: this.firmadoLeido(),
  }));
  /** Lo que la lectura vio de las firmas del contrato cargado (null si aún no se lee o no se pudo leer). */
  private readonly firmaLeida = signal<LecturaContratoResponse['firma']>(null);
  private readonly firmadoLeido = signal<boolean | null>(null);

  private sumarEstudio(p: PrellenadoContrato): void {
    this.sumarDatosContrato(datosDeEstudio(p, this.ciudadesCatalogo));
  }

  /** Construye la regla de presentación del uploader para un documento (Req 35.7). */
  private reglaUploader(
    tipo: TipoDocumentoRadicacion,
    obligatorio: boolean,
  ): ReglaDocumentoUploader {
    return {
      id: tipo,
      etiqueta: this.etiquetaDocumento[tipo] ?? tipo,
      descripcion: String(this.documentosCatalogo.find((d) => d.codigo === tipo)?.['ayuda'] ?? ''),
      obligatorio,
    };
  }

}
