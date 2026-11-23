import { RecorridoPlataformaComponent } from './recorrido/recorrido-plataforma.component';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewChild, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, fromEvent, merge } from 'rxjs';

import type { Notificacion } from '../../core/models/notificacion.model';
import { AuthService } from '../../core/services/auth.service';
import { LayoutService } from '../../core/services/layout.service';
import { NotificacionesService } from '../../core/services/notificaciones.service';
import { TopbarComponent } from '../../shared/components/topbar/topbar.component';
import { SidebarComponent } from './sidebar/sidebar.component';

@Component({
  selector: 'app-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, SidebarComponent, TopbarComponent, RecorridoPlataformaComponent],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.scss',
})
export class ShellComponent {
  private readonly router = inject(Router);
  private readonly servicioNotificaciones = inject(NotificacionesService);

  protected readonly notificaciones = this.servicioNotificaciones.lista;
  protected readonly layout = inject(LayoutService);
  private readonly auth = inject(AuthService);

  @ViewChild('contenido', { static: true }) private contenido?: ElementRef<HTMLElement>;

  constructor() {
    this.servicioNotificaciones.cargar();
    // Llenar un formulario no llama al servidor y la sesión vence a los 30 min sin peticiones: mientras el broker
    // escribe o hace clic se consulta la sesión cada 10 min, lo que la renueva (el servidor la extiende al pasar la mitad).
    let ultimaRenovacion = Date.now();
    merge(fromEvent(document, 'input'), fromEvent(document, 'keydown'), fromEvent(document, 'pointerdown'))
      .pipe(filter(() => Date.now() - ultimaRenovacion > 10 * 60_000), takeUntilDestroyed())
      .subscribe(() => {
        ultimaRenovacion = Date.now();
        this.auth.sesion().subscribe({ error: () => undefined });
      });
    // Accesibilidad: al cambiar de sección, el foco pasa al contenido para que teclado y
    // lectores de pantalla no queden en el menú.
    this.router.events
      .pipe(
        filter((e): e is NavigationEnd => e instanceof NavigationEnd),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe(() => this.contenido?.nativeElement.focus({ preventScroll: true }));
  }

  protected irAlContenido(evento: Event): void {
    evento.preventDefault();
    this.contenido?.nativeElement.focus();
  }

  protected readonly sidebarAbierto = signal(false);

  protected alternarSidebar(): void {
    this.sidebarAbierto.update((abierto) => !abierto);
  }

  protected cerrarSidebar(): void {
    this.sidebarAbierto.set(false);
  }

  protected abrirNotificacion(notificacion: Notificacion): void {
    this.servicioNotificaciones.marcarLeida(notificacion.id);
    void this.router.navigateByUrl(notificacion.ruta);
  }

  protected marcarTodasLeidas(): void {
    this.servicioNotificaciones.marcarTodasLeidas();
  }

  /** Cierra la sesión y vuelve al login (aunque falle la llamada al backend). */
  protected salir(): void {
    this.auth.logout().subscribe({
      next: () => void this.router.navigate(['/login']),
      error: () => void this.router.navigate(['/login']),
    });
  }

  /** Búsqueda global: lleva el término al listado de Seguimiento. */}
