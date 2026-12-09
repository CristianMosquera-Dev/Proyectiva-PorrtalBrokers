import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  computed,
  effect,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';

import { BotonComponent } from '../../boton/boton.component';
import { IconComponent } from '../../icon/icon.component';
import { ConfetiComponent } from '../confeti/confeti.component';
import { ICONO_VARIANTE, type ConfiguracionAcciones, type VarianteResultado } from '../feedback.types';

/**
 * Diálogo de estado bloqueante (comportamiento tipo SweetAlert, sin la librería): icono animado,
 * título, mensaje y acciones centradas; el éxito se celebra con confeti. `role="dialog"` + `aria-modal`, foco inicial en la acción
 * principal, foco atrapado con Tab y retorno del foco al cerrar. Lo monta `AppComponent` una sola
 * vez enlazado a `FeedbackService`.
 */
@Component({
  selector: 'app-dialogo-estado',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BotonComponent, ConfetiComponent, IconComponent],
  styleUrl: './dialogo-estado.component.scss',
  template: `
    @if (abierto()) {
      @if (variante() === 'exito') {
        <app-confeti />
      }
      <div class="de__fondo" (click)="onFondo()">
        <section
          #panel
          [class]="'de de--' + variante()"
          [attr.role]="variante() === 'error' ? 'alertdialog' : 'dialog'"
          aria-modal="true"
          aria-labelledby="de-titulo"
          aria-describedby="de-mensaje"
          (click)="$event.stopPropagation()"
          (keydown)="atraparFoco($event)"
        >
          <span class="de__icono" aria-hidden="true">
            <app-icon [nombre]="icono()" [tamano]="44" [relleno]="true" />
          </span>
          <h2 id="de-titulo" class="de__titulo">{{ titulo() }}</h2>
          <p id="de-mensaje" class="de__mensaje">{{ mensaje() }}</p>
          @if (codigo()) {
            <div class="de__codigo">
              <span class="de__codigo-etiqueta">Código de tu solicitud</span>
              <strong class="de__codigo-valor">{{ codigo() }}</strong>
              <app-boton variante="ghost" icono="content_copy" (clicked)="copiarCodigo()">
                {{ copiado() ? 'Copiado' : 'Copiar código' }}
              </app-boton>
            </div>
          }
          <div class="de__acciones">
            @if (acciones().cancelar; as texto) {
              <app-boton variante="ghost" (clicked)="cancelar.emit()">{{ texto }}</app-boton>
            }
            @if (acciones().confirmar; as texto) {
              <app-boton [variante]="acciones().reintentar ? 'outline' : 'primary'" (clicked)="confirmar.emit()">
                {{ texto }}
              </app-boton>
            }
            @if (acciones().reintentar; as texto) {
              <app-boton variante="primary" icono="refresh" (clicked)="reintentar.emit()">{{ texto }}</app-boton>
            }
          </div>
        </section>
      </div>
    }
  `,
})
export class DialogoEstadoComponent {
  readonly abierto = input(false);
  readonly variante = input<VarianteResultado>('info');
  readonly titulo = input('');
  readonly mensaje = input('');
  readonly codigo = input('');
  readonly acciones = input<ConfiguracionAcciones>({ confirmar: 'Entendido' });
  readonly cierrePorEsc = input(true);
  readonly cierrePorFondo = input(true);

  readonly confirmar = output<void>();
  readonly cancelar = output<void>();
  readonly reintentar = output<void>();
  readonly cerrar = output<void>();

  protected readonly icono = computed(() => ICONO_VARIANTE[this.variante()]);
  protected readonly copiado = signal(false);

  /** Copia el código al portapapeles; si el navegador no lo permite, queda seleccionable para copiarlo a mano. */
  protected copiarCodigo(): void {
    void navigator.clipboard?.writeText(this.codigo()).then(() => {
      this.copiado.set(true);
      setTimeout(() => this.copiado.set(false), 2000);
    }, () => undefined);
  }
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private focoPrevio: HTMLElement | null = null;

  constructor() {
    effect(() => {
      const panel = this.panel()?.nativeElement;
      if (panel) {
        this.focoPrevio = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        // La acción principal es el último botón (reintentar o confirmar).
        this.botones(panel).at(-1)?.focus();
      } else if (this.focoPrevio) {
        this.focoPrevio.focus();
        this.focoPrevio = null;
      }
    });
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (!this.abierto()) {
      return;
    }
    if (this.cierrePorEsc()) {
      this.cerrar.emit();
    } else {
      this.enfocarPrincipal();
    }
  }

  protected onFondo(): void {
    if (this.cierrePorFondo()) {
      this.cerrar.emit();
    } else {
      this.enfocarPrincipal();
    }
  }

  /** Si el aviso no se puede cerrar con Esc o el fondo, el foco vuelve a la acción principal (no se va al body). */
  private enfocarPrincipal(): void {
    const panel = this.panel()?.nativeElement;
    if (panel) {
      this.botones(panel).at(-1)?.focus();
    }
  }

  protected atraparFoco(evento: KeyboardEvent): void {
    const panel = this.panel()?.nativeElement;
    if (evento.key !== 'Tab' || !panel) {
      return;
    }
    const botones = this.botones(panel);
    const primero = botones[0];
    const ultimo = botones.at(-1);
    if (!primero || !ultimo) {
      evento.preventDefault();
      return;
    }
    if (evento.shiftKey && document.activeElement === primero) {
      evento.preventDefault();
      ultimo.focus();
    } else if (!evento.shiftKey && document.activeElement === ultimo) {
      evento.preventDefault();
      primero.focus();
    }
  }

  private botones(panel: HTMLElement): HTMLButtonElement[] {
    return Array.from(panel.querySelectorAll<HTMLButtonElement>('button:not([disabled])'));
  }
}
