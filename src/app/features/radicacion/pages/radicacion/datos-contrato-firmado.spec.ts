import type { LecturaContratoResponse, PrellenadoContrato } from '../../../../core/models/contrato.model';
import {
  completarDatos,
  DATOS_CONTRATO_VACIOS,
  DatosContratoFirmado,
  datosDeEstudio,
  datosDeLectura,
  datosFaltantes,
  diferenciasFirma,
  diferenciasSolicitud,
  partirNombre,
  solicitudDeContrato,
} from './datos-contrato-firmado';

const CIUDADES = ['Bogotá D.C.', 'Medellín'];
const CATALOGOS = { ciudades: CIUDADES, usoVivienda: 'Vivienda', usoComercio: 'Comercial' };
const HOY = new Date('2026-11-18T12:00:00');
const PROPIETARIO = { tipo: 'CC' as const, numero: '79111222' };
const INQUILINO = { tipo: 'CC' as const, numero: '1010333444' };

const lectura = (parcial: Partial<LecturaContratoResponse> = {}): LecturaContratoResponse => ({
  firmado: true,
  arrendador: { nombres: 'Ana', apellidos: 'Pérez', telefono: '300 123 4567', correo: 'ana@correo.com' },
  arrendatario: { nombres: 'Luis', apellidos: 'Gómez' },
  inmueble: { direccionCompleta: 'Cra 7 # 10-20', ciudad: 'bogota d.c.', uso: 'Vivienda' },
  condiciones: { canonMensual: 1_500_000, fechaInicio: '2026-12-05', duracionMeses: 12 },
  falta: [],
  ...parcial,
} as LecturaContratoResponse);

const completos: DatosContratoFirmado = {
  ...DATOS_CONTRATO_VACIOS,
  propietarioNombres: 'Ana', propietarioApellidos: 'Pérez', propietarioCelular: '3001234567', propietarioCorreo: 'ana@correo.com',
  inquilinoNombres: 'Luis', inquilinoApellidos: 'Gómez', tipoFirma: 'ELECTRONICA', tieneClausulas: 'NO',
  direccion: 'Cra 7 # 10-20', ciudad: 'Bogotá D.C.', uso: 'VIVIENDA', canon: '1500000', fechaInicio: '2026-12-05',
  duracionMeses: '12', diaPago: '5', formaPago: 'efectivo',
};

describe('datos del contrato firmado', () => {
  it('Given un contrato firmado sin número de cuenta, When se lee, Then trae sus datos y solo pide la forma de pago', () => {
    const datos = completarDatos(DATOS_CONTRATO_VACIOS, datosDeLectura(lectura(), CIUDADES));
    expect(datos.ciudad).toBe('Bogotá D.C.');
    expect(datos.diaPago).toBe('5');
    expect(datos.propietarioCelular).toBe('3001234567');
    expect(datosFaltantes(datos, PROPIETARIO, INQUILINO, HOY)).toEqual(['formaPago', 'tipoFirma', 'tieneClausulas']);
  });

  it('Given el contrato y el estudio, When se completan, Then el contrato manda y el estudio solo llena lo vacío', () => {
    const estudio = {
      arrendatario: { nombres: 'Otro', apellidos: 'Nombre' },
      inmueble: { direccion: 'Calle 1', ciudad: 'Medellín', uso: 'Vivienda', tipoInmueble: null, canon: '2000000', administracion: '150000' },
      deudores: [],
    } as unknown as PrellenadoContrato;
    const datos = completarDatos(completarDatos(DATOS_CONTRATO_VACIOS, datosDeLectura(lectura(), CIUDADES)), datosDeEstudio(estudio, CIUDADES));
    expect(datos.inquilinoNombres).toBe('Luis');
    expect(datos.canon).toBe('1500000');
    expect(datos.administracion).toBe('150000');
  });

  it('Given una lectura fallida, When solo hay estudio, Then lo que no trae queda pendiente para el broker', () => {
    const faltan = datosFaltantes(DATOS_CONTRATO_VACIOS, PROPIETARIO, INQUILINO, HOY);
    expect(faltan).toContain('propietarioNombres');
    expect(faltan).toContain('fechaInicio');
    expect(faltan).not.toContain('numeroCuenta');
  });

  it('Given transferencia, When no hay cuenta válida, Then la pide; con efectivo no', () => {
    expect(datosFaltantes({ ...completos, formaPago: 'transferencia', numeroCuenta: '12' }, PROPIETARIO, INQUILINO, HOY))
      .toEqual(['numeroCuenta']);
    expect(datosFaltantes(completos, PROPIETARIO, INQUILINO, HOY)).toEqual([]);
  });

  it('Given una fecha de inicio de hace más de 90 días, When se valida, Then la rechaza como el backend', () => {
    expect(datosFaltantes({ ...completos, fechaInicio: '2026-07-01' }, PROPIETARIO, INQUILINO, HOY)).toEqual(['fechaInicio']);
  });

  it('Given un propietario con NIT, When se valida, Then no exige apellidos y lo marca como persona jurídica', () => {
    const nit = { tipo: 'NIT' as const, numero: '900123456' };
    const datos = { ...completos, propietarioNombres: 'INMOBILIARIA 360 S.A.S.', propietarioApellidos: '' };
    expect(datosFaltantes(datos, nit, INQUILINO, HOY)).toEqual([]);
    const req = solicitudDeContrato(datos, { propietario: nit, inquilino: INQUILINO }, CATALOGOS);
    expect(req?.arrendador.tipoPersona).toBe('JURIDICA');
    expect(req?.arrendador.apellidos).toBe('');
  });

  it('Given datos confirmados, When se arma el contrato, Then usa los documentos de la solicitud y la cotización', () => {
    const req = solicitudDeContrato(completos, {
      propietario: PROPIETARIO, inquilino: INQUILINO, cotizacionReferencia: 'COT-1', numeroEstudio: '123',
    }, CATALOGOS)!;
    expect(req.arrendador).toMatchObject({ telefono: '3001234567', correo: 'ana@correo.com' });
    expect(req.arrendador.numeroIdentificacion).toBe('79111222');
    expect(req.arrendatario.numeroIdentificacion).toBe('1010333444');
    expect(req.condiciones).toMatchObject({ canonMensual: 1_500_000, metodoPago: 'efectivo', diaPagoMensual: 5, duracionMeses: 12 });
    expect(req.condiciones.numeroCuenta).toBeUndefined();
    expect(req.cotizacionReferencia).toBe('COT-1');
    expect(req.adicionales).toMatchObject({ tipoFirma: 'ELECTRONICA', numeroSolicitud: '123', tieneClausulas: false });
  });

  it('Given el nombre completo sin apellidos, When tiene 2 o 4 palabras, Then los separa; con 3 no adivina', () => {
    expect(partirNombre('ANTHONY STIVE CANO ALVAREZ', '')).toEqual(['ANTHONY STIVE', 'CANO ALVAREZ']);
    expect(partirNombre('CRISTIAN MOSQUERA', undefined)).toEqual(['CRISTIAN', 'MOSQUERA']);
    expect(partirNombre('ANA MARIA PEREZ', '')).toEqual(['ANA MARIA PEREZ', '']);
    expect(partirNombre('Ana', 'Pérez')).toEqual(['Ana', 'Pérez']);
  });

  it('Given cláusulas adicionales, When se marcan, Then exige el texto y lo envía', () => {
    const conClausulas = { ...completos, tieneClausulas: 'SI' as const };
    expect(datosFaltantes(conClausulas, PROPIETARIO, INQUILINO, HOY)).toEqual(['clausulas']);
    const req = solicitudDeContrato({ ...conClausulas, clausulas: 'El inquilino puede tener mascotas.' },
      { propietario: PROPIETARIO, inquilino: INQUILINO }, CATALOGOS)!;
    expect(req.adicionales).toMatchObject({ tieneClausulas: true, clausulas: 'El inquilino puede tener mascotas.' });
  });

  it('Given un celular o correo inválido, When se valida, Then los pide', () => {
    expect(datosFaltantes({ ...completos, propietarioCelular: '12', propietarioCorreo: 'ana' }, PROPIETARIO, INQUILINO, HOY))
      .toEqual(['propietarioCelular', 'propietarioCorreo']);
  });

  it('Given algo pendiente, When se arma el contrato, Then no hay contrato que enviar', () => {
    expect(solicitudDeContrato({ ...completos, canon: '' }, { propietario: PROPIETARIO, inquilino: INQUILINO }, CATALOGOS)).toBeNull();
  });
});

describe('diferencias antes de enviar (posible devolución)', () => {
  const datos = { ...completos, matricula: '50N-123', direccion: 'Cra 7 # 10-20', canon: '1500000', ciudad: 'Bogotá D.C.' };
  const estudio = {
    arrendatario: { numeroIdentificacion: '1010333444' },
    inmueble: { direccion: 'KR 7 10 20', canon: '1500000' },
    deudores: [],
  } as unknown as PrellenadoContrato;

  it('Given contrato, estudio y consulta que coinciden, When se revisa, Then no hay avisos', () => {
    expect(diferenciasSolicitud({ datos, documentoConsultado: '1010333444', documentoInquilinoContrato: '1.010.333.444', estudio })).toEqual([]);
  });

  it('Given datos que no concuerdan, When se revisa, Then avisa cada diferencia que el analista devolvería', () => {
    const avisos = diferenciasSolicitud({
      datos: { ...datos, matricula: '', canon: '1200000', direccion: 'Calle 99 # 1-2' },
      documentoConsultado: '1010333444',
      documentoInquilinoContrato: '79000000',
      estudio,
      cotizacion: { referencia: 'COT-1', departamento: '', ciudad: 'Medellín', tipoInmueble: 'Apartamento', canon: 1_300_000, fechaInicioVigencia: '', mesesVigencia: 12, total: 1 },
    });
    expect(avisos).toEqual([
      'El documento del inquilino en el contrato no es el mismo con el que se consultó el estudio.',
      'La dirección del estudio (KR 7 10 20) no coincide con la del contrato (Calle 99 # 1-2).',
      'El canon del contrato ($ 1.200.000) no coincide con el del estudio ($ 1.500.000).',
      'El canon del contrato ($ 1.200.000) no coincide con el cotizado ($ 1.300.000).',
      'La ciudad del contrato (Bogotá D.C.) no coincide con la cotizada (Medellín).',
      'El contrato no tiene matrícula inmobiliaria.',
    ]);
  });
});

describe('firma del contrato leída por la IA', () => {
  it('Given un contrato notariado, When se lee, Then propone «Firma por notaría»', () => {
    const datos = datosDeLectura(lectura({ firma: { tipo: 'NOTARIA', evidencia: 'Sello Notaría 5 de Bogotá' } }), CIUDADES);
    expect(datos.tipoFirma).toBe('FISICA');
  });

  it('Given que el broker indica una modalidad distinta a la que se ve, When se revisa, Then lo avisa con la evidencia', () => {
    expect(diferenciasFirma('FISICA', { tipo: 'ELECTRONICA', evidencia: 'Certificado DocuSign' }, true)).toEqual([
      'Indicaste firma por notaría, pero en el contrato se ve firma electrónica (Certificado DocuSign).',
    ]);
    expect(diferenciasFirma('ELECTRONICA', { tipo: 'ELECTRONICA' }, true)).toEqual([]);
  });

  it('Given un contrato sin firmas o solo firmado a mano, When se revisa, Then advierte', () => {
    expect(diferenciasFirma('ELECTRONICA', { tipo: 'SIN_FIRMA' }, false)[0]).toContain('No identificamos las firmas');
    expect(diferenciasFirma('FISICA', { tipo: 'MANUSCRITA' }, true)[0]).toContain('firmas a mano sin notaría');
  });

  it('Given que no se pudo leer el contrato, When se revisa, Then no inventa avisos de firma', () => {
    expect(diferenciasFirma('FISICA', null, null)).toEqual([]);
  });
});
