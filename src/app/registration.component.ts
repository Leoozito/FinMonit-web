import {
  AfterViewInit, ChangeDetectorRef, Component, ElementRef, HostListener,
  OnDestroy, ViewChild, inject
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { Action, RegistrationRequest, RegistrationService } from './registration.service';

const fields = [
  { id: 'name', label: 'Nome', example: 'Seu nome', autocomplete: 'name' },
  { id: 'username', label: 'Nome de usuário', example: 'Ex.: luiza.silva', autocomplete: 'username' },
  { id: 'email', label: 'E-mail', example: 'voce@exemplo.com', autocomplete: 'email' },
  { id: 'password', label: 'Senha', example: 'Use de 15 a 128 caracteres', autocomplete: 'new-password' },
  { id: 'repeat', label: 'Confirmar senha', example: 'Repita a senha', autocomplete: 'new-password' },
  { id: 'code', label: 'Código de verificação', example: 'Digite ou cole o código', autocomplete: 'one-time-code' }
] as const;

type Field = typeof fields[number]['id'];
type Step = 'create' | 'confirm' | 'success' | 'lost';
const trimSpaces = (value: string) => value.replace(/^ +| +$/g, '');
const failure = 'Não foi possível concluir. Tente novamente.';
const serverErrors = {
  name: 'Confira seu nome.',
  username: 'Confira o formato do nome de usuário.',
  email: 'Confira o endereço de e-mail.',
  password: 'Escolha uma senha menos comum, de 15 a 128 caracteres.'
};

@Component({
  selector: 'app-registration',
  templateUrl: './registration.component.html',
  styleUrl: './registration.component.css'
})
export class RegistrationComponent implements AfterViewInit, OnDestroy {
  protected readonly api = inject(RegistrationService);
  private readonly router = inject(Router);
  private readonly change = inject(ChangeDetectorRef);
  private readonly confirming = inject(ActivatedRoute).snapshot.routeConfig?.path === 'confirmar-email';
  private token = this.confirming ? this.api.takeReference() : '';
  private pending?: Subscription;
  private forwarding = false;

  @ViewChild('heading') private heading!: ElementRef<HTMLHeadingElement>;
  @ViewChild('entry') private form?: ElementRef<HTMLFormElement>;

  protected step: Step = this.confirming ? (this.token ? 'confirm' : 'lost') : 'create';
  protected readonly inputs = fields.filter(field => (field.id === 'code') === this.confirming);
  protected readonly titles = {
    create: 'Criar conta',
    confirm: 'Confirmar e-mail',
    success: 'E-mail confirmado',
    lost: 'Recomece o cadastro'
  };
  protected readonly intro = {
    create: 'Confirme seu e-mail com um código na próxima etapa.',
    confirm: 'Solicitação recebida. Use o código do e-mail para continuar.',
    success: 'Sua conta está pronta. Entre com seu e-mail ou nome de usuário.',
    lost: 'Por segurança, a confirmação só funciona na página em que você iniciou o cadastro.'
  };
  protected errors: Partial<Record<Field, string>> = {};
  protected revealed: Partial<Record<Field, boolean>> = {};
  protected busy?: Action;
  protected status = '';
  protected alert = '';

  ngAfterViewInit(): void {
    if (this.confirming) this.heading.nativeElement.focus();
  }

  protected edit(id: Field): void {
    delete this.errors[id];
    if (id === 'password') delete this.errors.repeat;
    this.alert = this.status = '';
  }

  private focusInvalid(): boolean {
    const first = this.inputs.find(field => this.errors[field.id]);
    if (!first) return false;
    this.change.detectChanges();
    this.form?.nativeElement.querySelector<HTMLInputElement>('#' + first.id)?.focus();
    return true;
  }

  protected submit(event: Event): void {
    event.preventDefault();
    if (this.busy || !this.form) return;
    this.errors = {};
    this.status = this.alert = '';
    const data = new FormData(this.form.nativeElement);
    const value = (key: Field) => String(data.get(key) ?? '');

    if (this.step === 'confirm') {
      const code = value('code');
      if (!/^[0-9]{6}$/.test(code)) this.errors.code = 'Digite os seis dígitos.';
      if (!this.focusInvalid()) this.send({ action: 'confirm', body: { flowToken: this.token, code } });
      return;
    }

    const name = value('name').trim();
    const username = trimSpaces(value('username'));
    const email = trimSpaces(value('email'));
    const password = value('password');
    const length = Array.from(password.normalize('NFC')).length;

    if (!name) this.errors.name = 'Informe seu nome.';
    else if (Array.from(name).length > 120 || /\p{Cc}/u.test(value('name'))) {
      this.errors.name = 'Use até 120 caracteres, sem caracteres de controle.';
    }
    if (!username) this.errors.username = 'Escolha um nome de usuário.';
    else if (!/^[A-Za-z][A-Za-z0-9._-]{2,29}$/.test(username)) {
      this.errors.username = 'Comece com uma letra. Use letras sem acento, números, ponto, hífen ou sublinhado.';
    }
    if (!email) this.errors.email = 'Informe seu e-mail.';
    else if (email.length > 254 || !/^[!-?A-~]+@[!-?A-~]+$/.test(email)) {
      this.errors.email = 'Digite um e-mail válido.';
    }
    if (!password) this.errors.password = 'Informe uma senha.';
    else if (length < 15 || length > 128) this.errors.password = 'Use de 15 a 128 caracteres.';
    if (!value('repeat')) this.errors.repeat = 'Repita a senha.';
    else if (value('repeat') !== password) this.errors.repeat = 'As senhas não coincidem.';
    if (!this.focusInvalid()) this.send({ action: 'create', body: { name, username, email, password } });
  }

  protected resend(): void {
    if (this.step === 'confirm') this.send({ action: 'resend', body: { flowToken: this.token } });
  }

  private send(request: RegistrationRequest): void {
    const action = request.action;
    if (this.busy || this.api.limited(action)) return;
    this.busy = action;
    this.status = 'Aguarde…';
    this.alert = '';
    this.errors = {};
    this.pending = this.api.send(request).subscribe(result => {
      this.change.markForCheck();
      this.busy = undefined;
      this.status = '';
      switch (result.kind) {
        case 'created':
          this.resetForm();
          this.forwarding = true;
          void this.router.navigateByUrl('/confirmar-email').then(moved => {
            if (!moved) this.navigationFailed();
          }, () => this.navigationFailed());
          break;
        case 'confirmed':
          this.discard();
          this.step = 'success';
          this.change.detectChanges();
          this.heading.nativeElement.focus();
          break;
        case 'resent':
          this.status = 'Solicitação de reenvio recebida.';
          break;
        case 'invalid':
          for (const key of Object.keys(serverErrors) as Array<keyof typeof serverErrors>) {
            if (result.fields.includes(key)) this.errors[key] = serverErrors[key];
          }
          if (!this.focusInvalid()) this.alert = failure;
          break;
        case 'rejected':
          this.errors.code = 'Não foi possível confirmar. Tente novamente ou recomece o cadastro.';
          this.focusInvalid();
          break;
        case 'unavailable':
          this.alert = 'Serviço indisponível. Tente novamente.';
          break;
        case 'failure':
          this.alert = failure;
          break;
      }
    });
  }

  private navigationFailed(): void {
    this.forwarding = false;
    this.discard();
    this.alert = failure;
    this.change.markForCheck();
  }

  private resetForm(): void {
    this.form?.nativeElement.reset();
    this.busy = undefined;
    this.errors = {};
    this.revealed = {};
    this.alert = this.status = this.token = '';
  }

  private discard(): void {
    this.pending?.unsubscribe();
    this.api.clear();
    this.resetForm();
  }

  protected restart(): void {
    this.discard();
    if (this.confirming) void this.router.navigateByUrl('/cadastro', { replaceUrl: true });
    else this.heading.nativeElement.focus();
  }

  @HostListener('window:pagehide')
  protected leave(): void {
    this.discard();
    if (this.confirming) this.step = 'lost';
    this.change.detectChanges();
  }

  ngOnDestroy(): void {
    this.pending?.unsubscribe();
    if (!this.forwarding) this.api.clear();
    this.resetForm();
  }
}
