import fc from 'fast-check';
import { esErrorReintentable, mensajeErrorEnvioRadicacion, mensajeErrorIntegracion } from './errores-integracion';
import { normalizarError } from '../interceptors/error.interceptor';
import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';

describe('mensajeErrorIntegracion', () => {
  const err = (status: number, fields: string[] = []) => ({ status, error: { fields } });

  it('traduce los casos de borde conocidos de la radicación', () => {
    expect(mensajeErrorIntegracion(err(400, ['contratoReferencia']))).toContain('Genera el contrato');
    expect(mensajeErrorIntegracion(err(422, ['contratoRadicado']))).toContain('ya fue radicado');
    expect(mensajeErrorIntegracion(err(422, ['ciudadInmueble']))).toContain('no está soportada');
    expect(mensajeErrorIntegracion(err(422, ['autorizacionDatos']))).toContain('autorización');
  });

  it('nunca filtra detalle técnico ni datos personales del error', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 599 }), fc.array(fc.string()), fc.string(), (status, fields, detalle) => {
        const sensible = `TRAZA ${detalle} cedula 1032456789 correo x@y.com`;
        const mensaje = mensajeErrorIntegracion({ status, message: sensible, error: { fields, detail: sensible } });
        expect(mensaje).not.toContain('1032456789');
        expect(mensaje).not.toContain('x@y.com');
        expect(mensaje).not.toContain('TRAZA');
      }),
      { numRuns: 100 },
    );
  });

  const GENERICO_ANTERIOR = 'No pudimos completar la operación';

  it('ningún código HTTP cae en el texto genérico anterior y todos orientan al usuario', () => {
    for (let status = 0; status <= 599; status++) {
      const mensaje = mensajeErrorIntegracion(err(status));
      expect(mensaje).not.toContain(GENERICO_ANTERIOR);
      expect(mensaje.length).toBeGreaterThan(20);
    }
  });

  it('distingue cada causa que no viene del backend', () => {
    expect(mensajeErrorIntegracion({ status: 0, causa: 'bloqueo' })).toContain('bloqueó la conexión');
    expect(mensajeErrorIntegracion({ status: 0, causa: 'sin_conexion' })).toContain('No pudimos conectar con el portal');
    expect(mensajeErrorIntegracion({ causa: 'tiempo_agotado' })).toContain('tardó demasiado');
    expect(mensajeErrorIntegracion({ causa: 'inesperado' })).toContain('error inesperado');
    expect(mensajeErrorIntegracion({ causa: 'almacenamiento' })).toContain('almacenamiento seguro');
    expect(mensajeErrorIntegracion(err(504))).toContain('tardó demasiado');
    expect(mensajeErrorIntegracion(err(0))).toContain('No pudimos conectar con el portal');
  });

  it('separa los estados HTTP frecuentes', () => {
    expect(mensajeErrorIntegracion(err(401))).toContain('sesión venció');
    expect(mensajeErrorIntegracion(err(403))).toContain('No tienes permiso');
    expect(mensajeErrorIntegracion(err(404))).toContain('No encontramos');
    expect(mensajeErrorIntegracion(err(415))).toContain('tipo de archivo');
    expect(mensajeErrorIntegracion(err(429))).toContain('muchas solicitudes');
    expect(mensajeErrorIntegracion(err(500))).toContain('nuestros servidores');
    expect(mensajeErrorIntegracion(err(502))).toContain('no está disponible');
    expect(mensajeErrorIntegracion(err(418))).toContain('código 418');
    expect(mensajeErrorIntegracion(err(507))).toContain('código 507');
  });

  describe('normalizarError (causa del fallo)', () => {
    const http = (status: number, cuerpo: unknown, cabeceras = new HttpHeaders()) =>
      new HttpErrorResponse({ status, error: cuerpo, headers: cabeceras });

    it('marca la página de Cloudflare como bloqueo sin conservar su contenido', () => {
      const e = normalizarError(http(404, '<!DOCTYPE html><html><title>Acceso denegado</title></html>'));
      expect(e.causa).toBe('bloqueo');
      expect(JSON.stringify(e)).not.toContain('Acceso denegado');
      expect(normalizarError(http(403, 'Access denied by Cloudflare')).causa).toBe('bloqueo');
      expect(normalizarError(http(404, 'x', new HttpHeaders({ 'content-type': 'text/html' }))).causa).toBe('bloqueo');
    });

    it('un 401 con HTML es sesión vencida, no bloqueo', () => {
      const e = normalizarError(http(401, '<html>login</html>'));
      expect(e.causa).toBeUndefined();
      expect(mensajeErrorIntegracion(e)).toContain('sesión venció');
    });

    it('un 404 o 403 con el JSON del backend NO es bloqueo', () => {
      expect(normalizarError(http(404, { fields: [] })).causa).toBeUndefined();
      expect(normalizarError(http(403, { fields: ['x'] })).causa).toBeUndefined();
    });

    it('status 0, timeout y errores no HTTP se distinguen', () => {
      expect(normalizarError(http(0, new ProgressEvent('error'))).causa).toBe('sin_conexion');
      expect(normalizarError({ name: 'TimeoutError' }).causa).toBe('tiempo_agotado');
      expect(normalizarError(new Error('boom')).causa).toBe('inesperado');
    });

    it('de punta a punta: cada causa produce su propio mensaje', () => {
      const bloqueo = mensajeErrorIntegracion(normalizarError(http(404, '<html>Acceso denegado</html>')));
      const tiempo = mensajeErrorIntegracion(normalizarError({ name: 'TimeoutError' }));
      expect(new Set([bloqueo, tiempo]).size).toBe(2);
      expect(bloqueo).not.toContain(GENERICO_ANTERIOR);
    });
  });

  describe('mensajeErrorEnvioRadicacion', () => {
    it('con solicitud creada: dice la etapa, que no radique de nuevo, cómo reintentar y el código para soporte', () => {
      const docs = mensajeErrorEnvioRadicacion({ causa: 'bloqueo' }, 'BR-ABC123', 'documentos');
      expect(docs.titulo).toContain('faltan los documentos');
      expect(docs.mensaje).toContain('Tu solicitud quedó creada');
      expect(docs.mensaje).not.toContain('BR-ABC123');
      expect(docs.mensaje).toContain('No pudimos subir los documentos');
      expect(docs.mensaje).toContain('No la radiques de nuevo');
      expect(docs.mensaje).toContain('«Reintentar envío»');
      expect(docs.reintentable).toBe(true);
      expect(docs.mensaje).toContain('escribe a soporte indicando el código de tu solicitud');
      expect(docs.codigo).toBe('BR-ABC123');
      expect(docs.mensaje).not.toContain(GENERICO_ANTERIOR);
    });

    it('parte el aviso en bloques y devuelve el código aparte para mostrarlo y copiarlo', () => {
      const m = mensajeErrorEnvioRadicacion(err(500), 'BR-ABC123', 'documentos');
      expect(m.codigo).toBe('BR-ABC123');
      expect(m.mensaje.split('\n\n').length).toBe(4);
    });

    it('si el problema es un archivo, nombra el documento', () => {
      const m = mensajeErrorEnvioRadicacion(err(413), 'BR-ABC123', 'documentos', 'Cédula del inquilino');
      expect(m.mensaje).toContain('Documento «Cédula del inquilino»: El archivo pesa');
      const otro = mensajeErrorEnvioRadicacion(err(500), 'BR-ABC123', 'documentos', 'Cédula del inquilino');
      expect(otro.mensaje).not.toContain('Cédula del inquilino');
    });

    it('con sesión vencida pide iniciar sesión y retomar la solicitud, sin ofrecer reintento', () => {
      const m = mensajeErrorEnvioRadicacion(err(401), 'BR-ABC123', 'documentos');
      expect(m.mensaje).toContain('Inicia sesión y retoma tu solicitud');
      expect(m.mensaje).toContain('tu avance se conserva');
      expect(m.mensaje).toContain('No la radiques de nuevo');
      expect(m.reintentable).toBe(false);
    });

    it('502 y 503 con solicitud creada mantienen el aviso de no radicar de nuevo', () => {
      for (const s of [502, 503, 504]) {
        const m = mensajeErrorEnvioRadicacion(err(s), 'BR-ABC123', 'envio');
        expect(m.mensaje).toContain('No la radiques de nuevo');
        expect(m.reintentable).toBe(true);
      }
    });

    it('si falla el envío al área lo dice aparte', () => {
      const envio = mensajeErrorEnvioRadicacion(err(500), 'BR-ABC123', 'envio');
      expect(envio.titulo).toContain('no llegó al área');
      expect(envio.mensaje).toContain('no alcanzó a llegar al área');
    });

    it('si el archivo es el problema pide corregir antes de reenviar', () => {
      const m = mensajeErrorEnvioRadicacion(err(413), 'BR-ABC123', 'documentos');
      expect(m.mensaje).toContain('pesa más de lo permitido');
      expect(m.mensaje).toContain('Corrige lo indicado');
      expect(m.mensaje).toContain('«Confirmar y enviar»');
      expect(m.reintentable).toBe(false);
    });

    it('si aún no se creó la solicitud solo explica el motivo', () => {
      const m = mensajeErrorEnvioRadicacion(err(503), '', 'creacion');
      expect(m.titulo).toBe('No se pudo radicar');
      expect(m.mensaje).not.toContain('quedó creada');
      expect(m.reintentable).toBe(true);
    });

    it('si falló la creación y pudo crearse (conexión, tiempo, 5xx) pide revisar Seguimiento antes de reintentar', () => {
      for (const e of [err(0), { causa: 'tiempo_agotado' }, { causa: 'bloqueo' }, err(500), err(503)]) {
        const m = mensajeErrorEnvioRadicacion(e, '', 'creacion');
        expect(m.mensaje).toContain('revisa en Seguimiento que la solicitud no se haya creado');
      }
      // Un error de datos no pudo haber creado nada: no se manda a Seguimiento.
      expect(mensajeErrorEnvioRadicacion(err(422, ['autorizacionDatos']), '', 'creacion').mensaje).not.toContain('Seguimiento');
    });

    it('ofrece reintentar solo cuando repetir la acción puede resolverlo', () => {
      for (const e of [{ causa: 'bloqueo' }, { causa: 'sin_conexion' }, { causa: 'tiempo_agotado' }, { causa: 'inesperado' },
        err(0), err(408), err(429), err(500), err(502), err(503), err(504), err(599)]) {
        expect(esErrorReintentable(e)).toBe(true);
      }
      for (const e of [err(400), err(401), err(403), err(404), err(409), err(413), err(415), err(422)]) {
        expect(esErrorReintentable(e)).toBe(false);
      }
    });
  });
});
