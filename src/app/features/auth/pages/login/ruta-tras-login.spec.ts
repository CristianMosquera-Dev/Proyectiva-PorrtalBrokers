import { rutaTrasLogin } from './login.component';

describe('rutaTrasLogin', () => {
  it('Given una sesión vencida en el contrato, When el broker vuelve a entrar, Then sigue en el contrato', () => {
    expect(rutaTrasLogin('/app/seguimiento', '?sesion=vencida&volver=%2Fapp%2Fcontrato')).toBe('/app/contrato');
  });

  it('Given un retorno externo o de otro espacio, When entra, Then va a su inicio', () => {
    expect(rutaTrasLogin('/app/seguimiento', '?volver=https%3A%2F%2Fmalicioso.com')).toBe('/app/seguimiento');
    expect(rutaTrasLogin('/app/seguimiento', '?volver=%2F%2Fmalicioso.com')).toBe('/app/seguimiento');
    expect(rutaTrasLogin('/app/seguimiento', '?volver=%2Fadmin%2Fbrokers')).toBe('/app/seguimiento');
    expect(rutaTrasLogin('/admin/resumen', '?volver=%2Fadmin%2Fnegocios')).toBe('/admin/negocios');
  });

  it('Given que no hay retorno, When entra, Then va a su inicio', () => {
    expect(rutaTrasLogin('/app/seguimiento', '')).toBe('/app/seguimiento');
  });
});
