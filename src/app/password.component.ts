import { NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, HostListener, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, switchMap, throwError } from 'rxjs';
import { Action, PasswordService } from './password.service';
import { Device, SessionService } from './session.service';

type Screen = 'form' | 'sent' | 'changed' | 'invalid' | 'checking';
type Field = 'email' | 'old' | 'fresh' | 'repeat';

@Component({
  selector: 'app-password',
  host: { '[class.private]': "action === 'change' && screen() !== 'changed'" },
  imports: [NgTemplateOutlet, RouterLink],
  templateUrl: './password.component.html',
  styleUrl: './password.component.css'
})
export class PasswordComponent implements OnInit, OnDestroy {
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly session = inject(SessionService);
  private readonly api = inject(PasswordService);
  private readonly router = inject(Router);
  private token?: string;
  private device?: string;
  private request?: Subscription;
  private links?: Subscription;
  private expiry?: ReturnType<typeof setTimeout>;
  private retry?: ReturnType<typeof setTimeout>;
  private leaving = false;
  protected readonly action: Action = inject(ActivatedRoute).snapshot.data['action'];
  protected readonly screen = signal<Screen>('form');
  protected readonly busy = signal(false);
  protected readonly limited = signal(false);
  protected readonly message = signal('');
  protected readonly rejected = signal(false);
  protected errors: Partial<Record<Field, string>> = {};
  protected visible: Partial<Record<Field, boolean>> = {};
  protected readonly fields = [
    { id: 'old', label: 'Senha atual', placeholder: 'Digite sua senha atual' },
    { id: 'fresh', label: 'Nova senha', placeholder: 'Crie uma nova senha' },
    { id: 'repeat', label: 'Confirmar nova senha', placeholder: 'Repita a nova senha' }
  ] as const;

  ngOnInit(): void {
    if (this.action === 'reset') {
      this.openLink();
      this.links = this.api.links.subscribe(() => this.openLink());
    } else if (this.action === 'change') {
      this.session.changes?.addEventListener('message', this.onChange);
      this.checkSession();
    }
  }

  private clear(): void {
    this.request?.unsubscribe();
    this.host.nativeElement.querySelector('form')?.reset();
    this.visible = {};
    this.errors = {};
    this.busy.set(false);
    this.rejected.set(false);
    if (!this.limited()) this.message.set('');
  }

  private openLink(): void {
    this.clear();
    this.token = this.api.takeLink();
    this.screen.set(this.token ? 'form' : 'invalid');
  }

  private readonly onChange = (event: MessageEvent) => {
    if (event.data === 'recheck') this.checkSession();
    else this.leave();
  };

  private leave(unavailable = false): void {
    if (this.leaving) return;
    this.leaving = true;
    this.clear();
    this.screen.set('checking');
    this.session.notice = unavailable ? 'unavailable' : 'expired';
    void this.router.navigateByUrl('/entrar', { replaceUrl: true });
  }

  private checkSession(): void {
    this.clear();
    this.screen.set('checking');
    if (document.hidden || this.leaving) return;
    this.request = this.session.current().subscribe({
      next: session => {
        if (!this.sameSession(session)) return this.leave();
        this.device = session.id;
        clearTimeout(this.expiry);
        const end = Math.min(Date.parse(session.createdAt) + 43200000,
          Date.parse(session.lastActiveAt) + 1800000);
        if (end <= Date.now()) return this.leave();
        this.expiry = setTimeout(() => this.leave(), end - Date.now());
        this.screen.set('form');
      },
      error: error => this.leave(error.status !== 401)
    });
  }

  private sameSession(session: Device): boolean {
    return !this.device || this.device === session.id;
  }

  @HostListener('document:visibilitychange')
  protected onVisibility(): void {
    if (this.action === 'change' && this.screen() !== 'changed') this.checkSession();
  }

  @HostListener('window:pagehide')
  protected hide(): void {
    this.clear();
    this.token = undefined;
    if (this.action === 'reset') this.screen.set('invalid');
  }

  ngOnDestroy(): void {
    this.hide();
    this.links?.unsubscribe();
    this.session.changes?.removeEventListener('message', this.onChange);
    clearTimeout(this.expiry);
    clearTimeout(this.retry);
  }

  protected edit(): void {
    this.errors = {};
    this.rejected.set(false);
    if (!this.limited()) this.message.set('');
  }

  protected submit(event: Event, form: HTMLFormElement): void {
    event.preventDefault();
    if (this.busy() || this.limited() || this.screen() !== 'form') return;
    this.edit();
    const value = (key: Field): string => (form.querySelector<HTMLInputElement>('#' + key)?.value ?? '').normalize('NFC');
    const email = value('email').replace(/^ +| +$/g, '');
    const currentPassword = value('old'), newPassword = value('fresh');
    if (this.action === 'recovery') {
      if (email.length > 254 || !/^[!-?A-~]+@[!-?A-~]+$/.test(email)) {
        this.errors.email = 'Informe um e-mail válido.';
      }
    } else {
      if (this.action === 'change' && !currentPassword) this.errors.old = 'Informe sua senha atual.';
      const size = [...newPassword].length;
      if (size < 15 || size > 128) this.errors.fresh = 'Use de 15 a 128 caracteres.';
      else if (currentPassword === newPassword) this.errors.fresh = 'Escolha uma senha diferente da atual.';
      if (!newPassword || value('repeat') !== newPassword) this.errors.repeat = 'As senhas não coincidem.';
    }
    const first = Object.keys(this.errors)[0];
    if (first) {
      form.querySelector<HTMLInputElement>('#' + first)?.focus();
      return;
    }
    this.visible = {};
    this.busy.set(true);
    const send = this.action === 'change'
      ? this.session.current().pipe(switchMap(session => this.sameSession(session)
        ? this.api.send('change', { currentPassword, newPassword })
        : throwError(() => ({ status: 401 }))))
      : this.action === 'reset'
        ? this.api.send('reset', { token: this.token!, newPassword })
        : this.api.send('recovery', { email });
    this.request = send.subscribe({
      next: () => {
        clearTimeout(this.expiry);
        this.session.changes?.removeEventListener('message', this.onChange);
        this.token = undefined;
        this.clear();
        this.screen.set(this.action === 'recovery' ? 'sent' : 'changed');
        if (this.action !== 'recovery') {
          this.session.changes?.postMessage(this.action === 'reset' ? 'recheck' : 'changed');
        }
        setTimeout(() => this.host.nativeElement.querySelector('h1')?.focus());
      },
      error: error => {
        if (error.status === 401 && this.action === 'change') return this.leave();
        this.busy.set(false);
        if (this.action !== 'recovery') form.reset();
        if (error.status === 429) {
          const seconds = Number(error.headers?.get('Retry-After'));
          const delay = Number.isSafeInteger(seconds) && seconds > 0 ? Math.min(seconds, 2147483) : 900;
          this.limited.set(true);
          this.message.set('Muitas tentativas. Aguarde ' + delay + ' segundos para tentar novamente.');
          this.retry = setTimeout(() => { this.limited.set(false); this.message.set(''); }, delay * 1000);
        } else if (error.status === 400) {
          this.rejected.set(this.action === 'reset');
          this.message.set({
            recovery: 'Confira o formato do e-mail e tente novamente.',
            reset: 'Não foi possível redefinir a senha. Tente outra senha ou peça um novo link se o anterior venceu ou já foi usado.',
            change: 'Não foi possível alterar a senha. Confira a senha atual e escolha outra senha.'
          }[this.action]);
        } else if (error.status === 403) {
          this.message.set('Não foi possível validar o acesso. Tente novamente.');
        } else if ([413, 415].includes(error.status)) {
          this.message.set('Não foi possível enviar os dados. Revise os campos e tente novamente.');
        } else {
          this.message.set('Não foi possível confirmar a operação. Verifique sua conexão e tente novamente.');
        }
        form.querySelector('input')?.focus();
      }
    });
  }
}
