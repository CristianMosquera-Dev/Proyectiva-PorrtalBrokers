/** Causa de un fallo que no depende de lo que respondió el backend (la conexión, el tiempo o algo que se interpuso). */
export type CausaError = 'sin_conexion' | 'bloqueo' | 'tiempo_agotado' | 'almacenamiento' | 'inesperado';

/** Etapa de la radicación en la que ocurrió el fallo. */
export type EtapaEnvio = 'creacion' | 'documentos' | 'envio';

/**
 * Traduce un error HTTP del backend a un mensaje de usuario orientado a la corrección.
 *
 * El backend nunca devuelve su motivo interno; solo `status` y la lista `fields` de campos afectados.
 * El interceptor aporta además la `causa` cuando el fallo no viene del backend (sin conexión, bloqueo de red o
 * de un filtro de seguridad, tiempo agotado). Con eso se distinguen todos los casos: NINGÚN error cae en un texto
 * genérico, cada uno dice qué pasó y qué hacer. El mensaje resultante NUNCA incluye trazas, cuerpos de respuesta,
 * códigos internos ni datos personales (Req 3, 5, 9); solo, en los casos no previstos, el código HTTP para soporte.
 */
export function mensajeErrorIntegracion(error: unknown): string {
  const e = error as { status?: number; causa?: CausaError; error?: { fields?: unknown } } | null;
  const status = typeof e?.status === 'number' ? e.status : 0;
  const fields = Array.isArray(e?.error?.fields) ? (e?.error?.fields as unknown[]).map(String) : [];
  const campo = (nombre: string) => fields.includes(nombre);

  // Fallos que no vienen de una respuesta del backend.
  if (e?.causa === 'bloqueo') {
    return 'Tu red o un filtro de seguridad bloqueó la conexión con el portal. Espera un minuto e inténtalo de nuevo; si sigue igual, prueba desde otra red o escribe a soporte.';
  }
  if (e?.causa === 'almacenamiento') {
    return 'No pudimos cargar el archivo al almacenamiento seguro. Inténtalo de nuevo; si sigue, avisa a soporte.';
  }
  if (e?.causa === 'tiempo_agotado' || status === 408 || status === 504) {
    return 'El portal tardó demasiado en responder. Revisa tu conexión e inténtalo de nuevo.';
  }
  if (e?.causa === 'sin_conexion' || (status === 0 && e?.causa !== 'inesperado')) {
    // Un filtro de seguridad puede cortar la petición sin respuesta legible (status 0): no se afirma que sea el internet.
    return 'No pudimos conectar con el portal. Puede ser tu internet o un filtro de seguridad. Intenta de nuevo; si sigue, prueba desde otra red o escribe a soporte.';
  }
  if (e?.causa === 'inesperado') {
    return 'Ocurrió un error inesperado en el portal. Recarga la página e inténtalo de nuevo; si continúa, avisa a soporte.';
  }

  if (status === 409 && campo('comercial')) {
    return 'Es el último comercial activo: sus brokers quedarían sin comercial. Activa o crea otro antes de desactivarlo.';
  }
  if (status === 409 && campo('radicacionDuplicada')) {
    const codigo = fields.find((f) => f !== 'radicacionDuplicada');
    return codigo
      ? `Este inmueble y este inquilino ya están radicados en ${codigo}. Revísala en Seguimiento en lugar de radicar de nuevo.`
      : 'Este inmueble y este inquilino ya tienen una radicación activa. Si crees que es un error, escríbele a tu asesor comercial.';
  }
  if (status === 409 && campo('documentoDuplicado')) {
    const tipo = fields.find((f) => f !== 'documentoDuplicado');
    return tipo
      ? `Ese archivo ya fue cargado como «${etiquetaDocumento(tipo)}». Sube un documento distinto.`
      : 'Ese archivo ya fue cargado en otro documento. Sube un documento distinto.';
  }
  if (status === 400 && campo('contratoReferencia')) {
    return 'Genera el contrato de arrendamiento antes de radicar.';
  }
  if (status === 422 && campo('archivo')) {
    return 'No pudimos leer el archivo: verifica que el PDF o la foto esté completo, legible y sin contraseña.';
  }
  if (status === 422) {
    if (campo('contratoRadicado')) return 'Este contrato ya fue radicado. Genera un contrato nuevo.';
    if (campo('ciudadInmueble')) return 'La ciudad del inmueble no está soportada. Elige una ciudad del listado.';
    if (campo('contratoReferencia')) return 'No encontramos el contrato. Genéralo de nuevo antes de radicar.';
    if (campo('autorizacionDatos')) return 'Debes declarar la autorización de tratamiento de datos.';
    if (campo('numeroEstudioArrendamiento') || campo('APROBADO') || campo('PENDIENTE') || campo('NO_APROBADO')) {
      return 'El estudio de arrendamiento no está aprobado. Verifica el número de estudio y el documento.';
    }
    if (fields.length > 0) return 'Faltan documentos obligatorios por cargar.';
    return 'Revisa los datos ingresados e intenta de nuevo.';
  }
  if (status === 400 && campo('archivo')) {
    return 'El archivo no se pudo cargar: debe ser PDF, JPG o PNG, no estar vacío y no superar el peso máximo indicado.';
  }
  if (status === 413) return 'El archivo pesa más de lo permitido. Comprímelo o carga uno más liviano.';
  if (status === 415) return 'Ese tipo de archivo no está permitido. Sube un PDF, JPG o PNG.';
  if (status === 400 && campo('ciudad')) return 'Elige una ciudad del listado.';
  if (status === 400) return 'Hay datos incompletos o con un formato que no reconocemos. Revísalos e intenta de nuevo.';
  if (status === 409) return 'Esta acción ya no aplica: el dato ya existe o tu cuenta ya fue registrada.';
  if (status === 401) return 'Tu sesión venció. Inicia sesión nuevamente.';
  if (status === 403) return 'No tienes permiso para esta acción. Si crees que es un error, escríbele a tu asesor comercial.';
  if (status === 404) return 'No encontramos lo que buscas: puede que ya no exista o haya cambiado. Actualiza la página e inténtalo de nuevo.';
  if (status === 429) return 'Hiciste muchas solicitudes seguidas. Espera un momento e inténtalo de nuevo.';
  if (status === 500) {
    return 'Tuvimos un problema en nuestros servidores. Tu información no se perdió; inténtalo de nuevo en unos minutos.';
  }
  if (status === 502 || status === 503) {
    return 'El servicio no está disponible en este momento. Intenta en unos minutos.';
  }
  // Cualquier otro código: se identifica por familia y se muestra el código HTTP para que soporte pueda ubicarlo.
  if (status >= 500) {
    return `Tuvimos un problema en nuestros servidores (código ${status}). Inténtalo de nuevo en unos minutos; si continúa, avisa a soporte.`;
  }
  if (status >= 400) {
    return `No pudimos procesar la solicitud (código ${status}). Revisa los datos e inténtalo de nuevo; si continúa, avisa a soporte.`;
  }
  return `El portal respondió de forma inesperada (código ${status}). Recarga la página e inténtalo de nuevo; si continúa, avisa a soporte.`;
}

/**
 * Indica si volver a intentar la MISMA acción puede resolver el fallo: caídas de red, bloqueos, tiempo agotado,
 * exceso de solicitudes y errores del servidor. Si el usuario debe corregir algo (archivo, datos, sesión, permiso)
 * reintentar sin más no sirve y no se ofrece el botón.
 */
export function esErrorReintentable(error: unknown): boolean {
  const e = error as { status?: number; causa?: CausaError } | null;
  if (e?.causa) return true;
  const status = typeof e?.status === 'number' ? e.status : 0;
  return status === 0 || status === 408 || status === 429 || status >= 500;
}

/** Errores en los que el problema es un archivo concreto (el aviso nombra el documento). */
function esErrorDeArchivo(e: { status?: number; error?: { fields?: unknown } } | null): boolean {
  const fields = Array.isArray(e?.error?.fields) ? (e?.error?.fields as unknown[]).map(String) : [];
  return e?.status === 413 || e?.status === 415 || ((e?.status === 400 || e?.status === 422 || e?.status === 409) && fields.some((f) => f === 'archivo' || f === 'documentoDuplicado'));
}

/** Aviso del cierre de la radicación. `codigo` se muestra aparte, visible y copiable, para que no se pierda. */
export interface AvisoEnvioRadicacion {
  readonly titulo: string;
  readonly mensaje: string;
  /** Código de la solicitud ya creada (vacío si no se alcanzó a crear). */
  readonly codigo: string;
  readonly reintentable: boolean;
}

/**
 * Aviso para el broker cuando falla la radicación, en bloques (qué pasó / qué hacer / soporte). Si la solicitud ya se
 * creó (hay `codigo`) dice en qué etapa se cortó, que NO debe radicarla de nuevo y cómo continuar (el envío reutiliza
 * el mismo radicado). Si no se alcanzó a crear pero el fallo pudo ocurrir después de que el servidor la creara
 * (conexión, tiempo, 5xx), pide revisar Seguimiento antes de volver a intentar. `documento` es el nombre legible del
 * archivo que se estaba subiendo, para señalarlo cuando el problema es ese archivo.
 */
export function mensajeErrorEnvioRadicacion(
  error: unknown,
  codigo: string,
  etapa: EtapaEnvio,
  documento = '',
): AvisoEnvioRadicacion {
  const e = error as { status?: number; causa?: CausaError; error?: { fields?: unknown } } | null;
  const reintentable = esErrorReintentable(error);
  const sesionVencida = e?.status === 401;
  const delArchivo = etapa === 'documentos' && !!documento && esErrorDeArchivo(e);
  const motivo = (delArchivo ? `Documento «${documento}»: ` : '') + mensajeErrorIntegracion(error);

  if (!codigo) {
    const pudoCrearse = etapa === 'creacion' && reintentable;
    return {
      titulo: 'No se pudo radicar',
      mensaje: [
        motivo,
        pudoCrearse
          ? 'Antes de volver a intentar, revisa en Seguimiento que la solicitud no se haya creado. Tu información sigue en pantalla.'
          : 'Tu información sigue en pantalla.',
      ].join('\n\n'),
      codigo: '',
      reintentable,
    };
  }

  const queFallo = etapa === 'envio'
    ? 'Los documentos se cargaron, pero la solicitud no alcanzó a llegar al área.'
    : 'No pudimos subir los documentos.';
  const quehacer = sesionVencida
    ? 'Inicia sesión y retoma tu solicitud desde Solicitar póliza: ya está creada y tu avance se conserva. No la radiques de nuevo.'
    : reintentable
      ? 'No la radiques de nuevo: pulsa «Reintentar envío» y se reenvía a esta misma solicitud.'
      : 'Corrige lo indicado y pulsa «Confirmar y enviar»: se reenvía a esta misma solicitud, no la radiques de nuevo.';
  return {
    titulo: etapa === 'envio'
      ? 'Tu solicitud quedó creada, pero no llegó al área'
      : 'Tu solicitud quedó creada, pero faltan los documentos',
    mensaje: [
      `Tu solicitud quedó creada. ${queFallo}`,
      motivo,
      quehacer,
      'Si el problema continúa, escribe a soporte indicando el código de tu solicitud.',
    ].join('\n\n'),
    codigo,
    reintentable,
  };
}

/** Nombre legible de un tipo de documento en camelCase (p. ej. `certificadoTradicion` → «certificado tradicion»). */
function etiquetaDocumento(tipo: string): string {
  return tipo.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
}
