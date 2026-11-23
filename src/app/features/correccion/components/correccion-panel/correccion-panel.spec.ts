import { estadoDocumento } from './correccion-panel.component';

describe('estadoDocumento (corrección de documentos)', () => {
  const EL = '18 nov 2026, 3:05 p. m.';

  it('Given un documento pedido ya cargado, When se abre la corrección, Then dice que lo reemplace y cuándo se cargó', () => {
    expect(estadoDocumento(EL, false, true)).toBe(`Te pedimos reemplazarlo. El actual se cargó el ${EL}.`);
  });

  it('Given un archivo nuevo elegido, When aún no se envía, Then lo dice y qué reemplaza', () => {
    expect(estadoDocumento(EL, true, true)).toBe(`Archivo nuevo sin enviar: reemplazará el cargado el ${EL}.`);
    expect(estadoDocumento(undefined, true, false)).toContain('sin enviar');
  });

  it('Given un documento que no se pidió, When se muestra, Then indica su fecha y que solo se reemplaza si cambió', () => {
    expect(estadoDocumento(EL, false, false)).toBe(`Cargado el ${EL}. Reemplázalo solo si también cambió.`);
  });

  it('Given un documento que nunca se cargó, When se muestra, Then dice que falta', () => {
    expect(estadoDocumento(undefined, false, true)).toBe('Falta cargar este documento.');
  });
});
