import { ChangeDetectorRef, Component, ElementRef, HostListener, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Subscription, switchMap, tap } from 'rxjs';
import { Profile, ProfileService, validName } from './profile.service';
import { SessionService } from './session.service';

@Component({
  selector: 'app-profile',
  imports: [RouterLink],
  templateUrl: './profile.component.html',
  styleUrl: './profile.component.css'
})
export class ProfileComponent implements OnInit, OnDestroy {
  private readonly api = inject(ProfileService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly change = inject(ChangeDetectorRef);
  private device?: string;
  private request?: Subscription;
  private expiry?: ReturnType<typeof setTimeout>;
  private retry?: ReturnType<typeof setTimeout>;
  private leaving = false;
  private readonly onChange = (event: MessageEvent) =>
    event.data === 'recheck' ? this.load() : this.leave();

  @ViewChild('input') private input?: ElementRef<HTMLInputElement>;
  @ViewChild('edit') private edit?: ElementRef<HTMLButtonElement>;
  protected profile?: Profile;
  protected editing = false;
  protected saving = false;
  protected invalid = false;
  protected error = '';
  protected status = '';
  protected limit = '';

  ngOnInit(): void {
    this.session.changes?.addEventListener('message', this.onChange);
    this.load();
  }

  private checkSession() {
    return this.session.current().pipe(tap(session => {
      const end = Math.min(Date.parse(session.createdAt) + 43200000,
        Date.parse(session.lastActiveAt) + 1800000);
      const delay = end - Date.now();
      if (delay <= 0 || (this.device && this.device !== session.id)) throw { status: 401 };
      this.device = session.id;
      clearTimeout(this.expiry);
      this.expiry = setTimeout(() => this.leave(), delay);
    }));
  }

  private leave(): void {
    if (this.leaving) return;
    this.leaving = true;
    this.hide();
    this.session.notice = 'expired';
    void this.router.navigateByUrl('/entrar', { replaceUrl: true });
  }

  protected load(): void {
    if (this.leaving || document.hidden) return;
    this.clear();
    this.request = this.checkSession().pipe(switchMap(() => this.api.load())).subscribe({
      next: data => {
        this.profile = data;
        this.change.markForCheck();
      },
      error: error => {
        if (error.status === 401) return this.leave();
        this.error = 'Não foi possível carregar o perfil.';
        this.change.markForCheck();
      }
    });
  }

  protected toggle(active: boolean): void {
    if (this.saving) return;
    this.editing = active;
    this.invalid = false;
    this.error = this.status = '';
    this.change.detectChanges();
    if (active) this.input?.nativeElement.select();
    else this.edit?.nativeElement.focus();
  }

  protected save(event: Event, input: HTMLInputElement): void {
    event.preventDefault();
    const current = this.profile;
    if (!current || !this.editing || this.saving || this.limit || document.hidden) return;
    const name = input.value.trim();
    this.invalid = !validName(input.value);
    if (this.invalid) {
      this.error = 'Informe um nome de 1 a 120 caracteres.';
      input.focus();
      return;
    }
    this.error = '';
    this.saving = true;
    this.status = 'Salvando…';
    // Another tab can change the account while CSRF is being refreshed.
    this.request = this.session.csrf().pipe(
      switchMap(() => this.checkSession()),
      switchMap(() => this.api.save(name)),
      tap(data => {
        if (data.username !== current.username || data.email !== current.email) throw { status: 401 };
        if (data.name !== name) throw new Error('Alteração não confirmada');
      })
    ).subscribe({
      next: data => {
        this.profile = data;
        this.saving = false;
        this.toggle(false);
        this.status = 'Nome atualizado.';
        this.change.markForCheck();
      },
      error: error => {
        if (error.status === 401) return this.leave();
        this.saving = false;
        this.status = '';
        if (error.status === 429) {
          const seconds = Number(error.headers.get('Retry-After'));
          const delay = Number.isSafeInteger(seconds) && seconds > 0 ? Math.min(seconds, 2147483) : 900;
          this.limit = 'Muitas tentativas. Aguarde ' + delay + ' segundos para tentar novamente.';
          this.retry = setTimeout(() => {
            this.limit = '';
            this.change.markForCheck();
          }, delay * 1000);
        } else {
          this.invalid = error.status === 400;
          this.error = this.invalid ? 'Confira o nome informado.' : 'Não foi possível salvar. Tente novamente.';
        }
        this.change.detectChanges();
        input.focus();
      }
    });
  }

  private clear(): void {
    this.request?.unsubscribe();
    this.profile = undefined;
    this.editing = this.saving = this.invalid = false;
    this.error = this.status = '';
  }

  @HostListener('window:pagehide')
  protected hide(): void {
    this.clear();
    this.change.detectChanges();
  }

  @HostListener('document:visibilitychange')
  protected visibility(): void {
    if (document.hidden) this.hide();
    else this.load();
  }

  @HostListener('window:pageshow', ['$event'])
  protected restore(event: PageTransitionEvent): void {
    if (event.persisted) this.load();
  }

  ngOnDestroy(): void {
    this.session.changes?.removeEventListener('message', this.onChange);
    clearTimeout(this.expiry);
    clearTimeout(this.retry);
    this.clear();
  }
}
