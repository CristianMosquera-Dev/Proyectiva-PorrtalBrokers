import { agruparDocumentos, esAdicional, estadoDocumento } from './correccion-panel.component';

describe('estadoDocumento (corrección de documentos)', () => {
  const EL = '18 nov 2026, 3:05 p. m.';

  it('Given un documento pedido ya cargado, When se abre la corrección, Then dice que lo reemplace y cuándo se cargó', () => {
    expect(estadoDocumento(EL, false, true)).toBe(`Te pedimos reemplazarlo. El actual se cargó el ${EL}`);
  });

  it('Given un archivo nuevo elegido, When aún no se envía, Then lo dice y qué reemplaza', () => {
    expect(estadoDocumento(EL, true, true)).toBe(`Archivo nuevo sin enviar: reemplazará el cargado el ${EL}`);
    expect(estadoDocumento(undefined, true, false)).toContain('sin enviar');
  });

  it('Given un documento que no se pidió, When se muestra, Then indica su fecha y que solo se reemplaza si cambió', () => {
    expect(estadoDocumento(EL, false, false)).toBe(`Cargado el ${EL} · Reemplázalo solo si también cambió`);
  });

  it('Given un documento que nunca se cargó, When se muestra, Then dice que falta', () => {
    expect(estadoDocumento(undefined, false, true)).toBe('Falta cargar este documento.');
  });
});

describe('agruparDocumentos (corrección de documentos)', () => {
  const APLICA = {
    cedulaPropietario: 'NATURAL', certificadoTradicion: 'NATURAL', formularioSarlaft: 'JURIDICA',
    poderApoderado: 'APODERADO', cedulaApoderado: 'APODERADO', contratoArrendamientoFirmado: 'OPCIONAL',
  };
  const regla = (id: string) => ({ id, etiqueta: id, obligatorio: false });
  const titulos = (ids: string[]) => agruparDocumentos(ids.map(regla), APLICA).map((g) => [g.titulo, g.reglas.map((r) => r.id)]);

  it('Given que firma un apoderado, When se agrupa, Then su cédula, su poder y su SARLAFT van en «del apoderado»', () => {
    expect(titulos(['cedulaPropietario', 'formularioSarlaft', 'poderApoderado', 'cedulaApoderado', 'certificadoTradicion', 'contratoArrendamientoFirmado']))
      .toEqual([
        ['Documentos del propietario', ['cedulaPropietario']],
        ['Documentos del apoderado', ['formularioSarlaft', 'poderApoderado', 'cedulaApoderado']],
        ['Documentos del inmueble y el contrato', ['certificadoTradicion', 'contratoArrendamientoFirmado']],
      ]);
  });

  it('Given que firma el propietario, When se agrupa, Then el SARLAFT es del propietario y no hay grupo de apoderado', () => {
    expect(titulos(['cedulaPropietario', 'formularioSarlaft', 'contratoArrendamientoFirmado'])).toEqual([
      ['Documentos del propietario', ['cedulaPropietario', 'formularioSarlaft']],
      ['Documentos del inmueble y el contrato', ['contratoArrendamientoFirmado']],
    ]);
  });

  it('Given que el área pidió un documento fuera del catálogo, When se agrupa, Then va primero en «adicionales que pidió el área»', () => {
    expect(titulos(['cedulaPropietario', 'adicionalCertificadoLaboral', 'certificadoTradicion'])).toEqual([
      ['Documentos adicionales que pidió el área', ['adicionalCertificadoLaboral']],
      ['Documentos del propietario', ['cedulaPropietario']],
      ['Documentos del inmueble y el contrato', ['certificadoTradicion']],
    ]);
    expect(esAdicional('adicionalCertificadoLaboral')).toBe(true);
    expect(esAdicional('cedulaPropietario')).toBe(false);
  });
});
