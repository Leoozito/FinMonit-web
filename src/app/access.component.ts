import { Component, ElementRef, HostListener, OnDestroy, ViewChild, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { SessionService } from './session.service';

@Component({
  selector: 'app-access',
  imports: [RouterLink],
  templateUrl: './access.component.html',
  styleUrl: './access.component.css'
})
export class AccessComponent implements OnDestroy {
  protected readonly api = inject(SessionService);
  private readonly router = inject(Router);
  protected readonly login = inject(ActivatedRoute).snapshot.routeConfig?.path === 'entrar';
  protected readonly notice = this.api.notice;
  protected readonly error = signal(this.notice === 'unavailable'
    ? 'Não foi possível verificar a sessão. Tente novamente.' : '');
  protected readonly busy = signal(false);
  protected reveal = false;
  protected missingUser = false;
  protected missingPassword = false;
  private request?: Subscription;
  @ViewChild('password') private secret?: ElementRef<HTMLInputElement>;

  constructor() {
    this.api.notice = undefined;
  }

  protected submit(event: Event, user: HTMLInputElement, password: HTMLInputElement): void {
    event.preventDefault();
    if (this.busy() || this.api.limited()) return;
    this.error.set('');
    this.missingUser = !user.value.trim();
    this.missingPassword = !password.value;
    if (this.missingUser || this.missingPassword) {
      (this.missingUser ? user : password).focus();
      return;
    }
    this.reveal = false;
    this.busy.set(true);
    this.request = this.api.login(user.value, password.value).subscribe({
      next: () => {
        password.value = user.value = '';
        void this.router.navigateByUrl('/dispositivos').then(moved => {
          if (!moved) this.failed();
        }, () => this.failed());
      },
      error: error => {
        password.value = '';
        this.busy.set(false);
        if ([400, 401, 413, 415].includes(error.status)) {
          this.error.set('Não foi possível entrar. Confira seus dados e tente novamente.');
        } else if (error.status !== 429) {
          this.error.set(error.status === 403 ? 'A verificação expirou. Tente novamente.'
            : 'Não foi possível conectar. Tente novamente.');
        }
        password.focus();
      }
    });
  }

  private failed(): void {
    this.busy.set(false);
    this.error.set('Não foi possível abrir a página. Tente novamente.');
  }

  @HostListener('window:pagehide')
  protected clear(): void {
    this.request?.unsubscribe();
    if (this.secret) this.secret.nativeElement.value = '';
    this.busy.set(false);
    this.reveal = false;
  }

  ngOnDestroy(): void { this.clear(); }
}
