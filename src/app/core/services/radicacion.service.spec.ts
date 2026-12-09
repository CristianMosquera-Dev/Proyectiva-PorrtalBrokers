import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { correlationIdInterceptor } from '../interceptors/correlation-id.interceptor';
import { errorInterceptor } from '../interceptors/error.interceptor';
import { mensajeErrorIntegracion } from '../util/errores-integracion';
import { RadicacionService } from './radicacion.service';

describe('RadicacionService.subirDocumento', () => {
  let servicio: RadicacionService;
  let http: HttpTestingController;

  const pdf = () => new File(['%PDF-1.4 x\n%%EOF'], 'ctl.pdf', { type: 'application/pdf' });
  const DIRECTO = {
    modo: 'directo',
    url: 'https://storage.googleapis.com/bucket/tmp/BR-1/abc?X-Goog-Signature=ff',
    headers: { 'Content-Type': 'application/pdf', 'x-goog-content-length-range': '1,10485760' },
    objeto: 'tmp/BR-1/abc',
  };

  // jsdom no trae crypto.randomUUID (lo usa el interceptor de correlación de la app).
  beforeAll(() => {
    if (typeof globalThis.crypto?.randomUUID !== 'function') {
      Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: () => 'uuid-de-prueba' }, configurable: true });
    }
  });

  beforeEach(() => {
    TestBed.configureTestingModule({
      // Los mismos interceptores de la app: el PUT directo NO debe pasar por ellos.
      providers: [provideHttpClient(withInterceptors([correlationIdInterceptor, errorInterceptor])), provideHttpClientTesting()],
    });
    servicio = TestBed.inject(RadicacionService);
    http = TestBed.inject(HttpTestingController);
    expect(TestBed.inject(HttpClient)).toBeTruthy();
  });

  afterEach(() => http.verify());

  it('sube directo al bucket y confirma al backend con el objeto', () => {
    let resultado: unknown;
    servicio.subirDocumento('BR-1', 'certificadoTradicion', pdf()).subscribe((r) => (resultado = r));

    const subida = http.expectOne('/api/v1/radicaciones/BR-1/documentos/subida');
    expect(subida.request.body).toEqual({ tipo: 'certificadoTradicion', nombre: 'ctl.pdf', tipoMime: 'application/pdf', tamano: 16 });
    subida.flush(DIRECTO);

    const put = http.expectOne(DIRECTO.url);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toBeInstanceOf(File);
    put.flush('');

    const confirmacion = http.expectOne('/api/v1/radicaciones/BR-1/documentos/confirmacion');
    expect(confirmacion.request.body).toEqual({ tipo: 'certificadoTradicion', nombre: 'ctl.pdf', objeto: 'tmp/BR-1/abc' });
    confirmacion.flush({ tipo: 'certificadoTradicion' });
    expect(resultado).toEqual({ tipo: 'certificadoTradicion' });
  });

  it('el PUT lleva solo las cabeceras firmadas: sin Correlation-ID ni cookies', () => {
    servicio.subirDocumento('BR-1', 'certificadoTradicion', pdf()).subscribe();
    http.expectOne('/api/v1/radicaciones/BR-1/documentos/subida').flush(DIRECTO);

    const put = http.expectOne(DIRECTO.url);
    expect(put.request.headers.keys().sort()).toEqual(['Content-Type', 'x-goog-content-length-range']);
    expect(put.request.headers.get('Content-Type')).toBe('application/pdf');
    expect(put.request.withCredentials).toBe(false);
    put.flush('');
    http.expectOne('/api/v1/radicaciones/BR-1/documentos/confirmacion').flush({});
  });

  it('sin bucket (modo multipart) usa el endpoint multipart de siempre', () => {
    servicio.subirDocumento('BR-1', 'certificadoTradicion', pdf()).subscribe();
    http.expectOne('/api/v1/radicaciones/BR-1/documentos/subida').flush({ modo: 'multipart' });

    const multipart = http.expectOne('/api/v1/radicaciones/BR-1/documentos');
    expect(multipart.request.body).toBeInstanceOf(FormData);
    expect((multipart.request.body as FormData).get('tipo')).toBe('certificadoTradicion');
    multipart.flush({});
  });

  it('con un backend anterior (404 en la ruta nueva) cae al multipart', () => {
    servicio.subirDocumento('BR-1', 'certificadoTradicion', pdf()).subscribe();
    http.expectOne('/api/v1/radicaciones/BR-1/documentos/subida').flush({}, { status: 404, statusText: 'Not Found' });
    http.expectOne('/api/v1/radicaciones/BR-1/documentos').flush({});
  });

  it('tipos o tamaños que la subida directa no admite van por multipart sin pedir URL', () => {
    servicio.subirDocumento('BR-1', 'certificadoTradicion', new File(['x'], 'a.zip', { type: 'application/zip' })).subscribe();
    servicio.subirDocumento('BR-1', 'certificadoTradicion', new File(['x'], 'sin-tipo', { type: '' })).subscribe();
    servicio.subirDocumento('BR-1', 'certificadoTradicion', new File([], 'vacio.pdf', { type: 'application/pdf' })).subscribe();
    const grandes = http.match('/api/v1/radicaciones/BR-1/documentos');
    expect(grandes.length).toBe(3);
    grandes.forEach((r) => r.flush({}));
  });

  it('un rechazo de la subida (tipo, estado, etc.) se propaga sin reintentar por multipart', () => {
    let error: { status?: number } | undefined;
    servicio.subirDocumento('BR-1', 'certificadoTradicion', pdf()).subscribe({ error: (e) => (error = e) });
    http.expectOne('/api/v1/radicaciones/BR-1/documentos/subida')
      .flush({ fields: [] }, { status: 422, statusText: 'Unprocessable' });
    expect(error?.status).toBe(422);
  });

  it('PUT sin respuesta (CORS, red o bloqueo): reintenta UNA vez por multipart y no confirma', () => {
    let resultado: unknown;
    servicio.subirDocumento('BR-1', 'certificadoTradicion', pdf()).subscribe((r) => (resultado = r));
    http.expectOne('/api/v1/radicaciones/BR-1/documentos/subida').flush(DIRECTO);
    http.expectOne(DIRECTO.url).error(new ProgressEvent('error'), { status: 0 });

    const multipart = http.expectOne('/api/v1/radicaciones/BR-1/documentos');
    expect(multipart.request.body).toBeInstanceOf(FormData);
    multipart.flush({ tipo: 'certificadoTradicion' });
    expect(resultado).toEqual({ tipo: 'certificadoTradicion' });
    http.expectNone('/api/v1/radicaciones/BR-1/documentos/confirmacion');
  });

  it('PUT rechazado con 403 (firma o URL vencida): también cae al multipart', () => {
    servicio.subirDocumento('BR-1', 'certificadoTradicion', pdf()).subscribe();
    http.expectOne('/api/v1/radicaciones/BR-1/documentos/subida').flush(DIRECTO);
    http.expectOne(DIRECTO.url).flush('<Error><Code>ExpiredToken</Code></Error>', { status: 403, statusText: 'Forbidden' });
    http.expectOne('/api/v1/radicaciones/BR-1/documentos').flush({});
  });

  it('si el multipart de respaldo también falla, el error es el de esa vía y no se reintenta más', () => {
    let error: unknown;
    servicio.subirDocumento('BR-1', 'certificadoTradicion', pdf()).subscribe({ error: (e) => (error = e) });
    http.expectOne('/api/v1/radicaciones/BR-1/documentos/subida').flush(DIRECTO);
    http.expectOne(DIRECTO.url).error(new ProgressEvent('error'), { status: 0 });
    http.expectOne('/api/v1/radicaciones/BR-1/documentos').error(new ProgressEvent('error'), { status: 0 });

    expect((error as { causa?: string }).causa).toBe('sin_conexion');
    http.expectNone('/api/v1/radicaciones/BR-1/documentos');
  });

  it('PUT rechazado por el bucket con otro error: texto propio de almacenamiento, sin detalle del bucket ni respaldo', () => {
    let error: unknown;
    servicio.subirDocumento('BR-1', 'certificadoTradicion', pdf()).subscribe({ error: (e) => (error = e) });
    http.expectOne('/api/v1/radicaciones/BR-1/documentos/subida').flush(DIRECTO);
    http.expectOne(DIRECTO.url).flush('<Error><Code>EntityTooLarge</Code></Error>', { status: 400, statusText: 'Bad Request' });

    expect((error as { causa?: string }).causa).toBe('almacenamiento');
    expect(JSON.stringify(error)).not.toContain('EntityTooLarge');
    expect(mensajeErrorIntegracion(error)).toContain('almacenamiento seguro');
    http.expectNone('/api/v1/radicaciones/BR-1/documentos');
    http.expectNone('/api/v1/radicaciones/BR-1/documentos/confirmacion');
  });

  it('/subida sin respuesta o con error del servidor (0, 500, 503) cae al multipart', () => {
    for (const estado of [0, 500, 503]) {
      servicio.subirDocumento('BR-1', 'certificadoTradicion', pdf()).subscribe();
      const subida = http.expectOne('/api/v1/radicaciones/BR-1/documentos/subida');
      if (estado === 0) subida.error(new ProgressEvent('error'), { status: 0 });
      else subida.flush({}, { status: estado, statusText: 'Error' });
      http.expectOne('/api/v1/radicaciones/BR-1/documentos').flush({});
    }
  });

  it('la confirmación rechazada por el backend (MIME falso, duplicado) llega con su error de siempre', () => {
    let error: { status?: number; error?: { fields: string[] } } | undefined;
    servicio.subirDocumento('BR-1', 'certificadoTradicion', pdf()).subscribe({ error: (e) => (error = e) });
    http.expectOne('/api/v1/radicaciones/BR-1/documentos/subida').flush(DIRECTO);
    http.expectOne(DIRECTO.url).flush('');
    http.expectOne('/api/v1/radicaciones/BR-1/documentos/confirmacion')
      .flush({ fields: ['documentoDuplicado', 'cedulaPropietario'] }, { status: 409, statusText: 'Conflict' });

    expect(error?.status).toBe(409);
    expect(mensajeErrorIntegracion(error)).toContain('ya fue cargado');
  });
});
