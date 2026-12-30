import { ChangeDetectorRef, Component, ElementRef, HostListener, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Subscription, switchMap } from 'rxjs';
import { Device, SessionService } from './session.service';

const date = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' });
const clock = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

@Component({
  selector: 'app-devices',
  imports: [RouterLink],
  templateUrl: './devices.component.html',
  styleUrl: './devices.component.css'
})
export class DevicesComponent implements OnInit, OnDestroy {
  private readonly api = inject(SessionService);
  private readonly router = inject(Router);
  private readonly change = inject(ChangeDetectorRef);
  private request?: Subscription;
  private expiry?: ReturnType<typeof setTimeout>;
  private leaving = false;
  private readonly invalidate = () => this.leave('expired');
  private readonly onChange = (event: MessageEvent) => {
    // A public reset may belong to another account on this browser.
    if (event.data === 'recheck') this.load();
    else this.invalidate();
  };

  @ViewChild('dialog') private dialog?: ElementRef<HTMLDialogElement>;
  @ViewChild('heading') private heading?: ElementRef<HTMLHeadingElement>;
  @ViewChild('listHeading') private listHeading?: ElementRef<HTMLHeadingElement>;
  protected readonly names = { mobile: 'Celular', desktop: 'Computador', unknown: 'Dispositivo não identificado' };
  protected active?: Device;
  protected others: Device[] = [];
  protected selected?: Device;
  protected busy = false;
  protected failure = '';
  protected feedback = '';

  ngOnInit(): void {
    this.api.changes?.addEventListener('message', this.onChange);
    if (!document.hidden) this.load(false);
  }

  protected when(value: string, abbreviated = false): string {
    const time = new Date(value);
    const day = date.format(time).replaceAll(' de ', ' ').replace('.', '');
    return (abbreviated && date.format(Date.now()) === date.format(time) ? '' : day + ' ') +
      'às ' + clock.format(time);
  }

  private discard(): void {
    this.request?.unsubscribe();
    if (this.dialog?.nativeElement.open) this.dialog.nativeElement.close();
    this.selected = this.active = undefined;
    this.others = [];
    this.busy = false;
    this.feedback = this.failure = '';
  }

  private leave(reason: 'logout' | 'expired'): void {
    if (this.leaving) return;
    this.leaving = true;
    clearTimeout(this.expiry);
    this.discard();
    this.change.detectChanges();
    this.api.notice = reason;
    void this.router.navigateByUrl('/entrar', { replaceUrl: true });
  }

  // Only the server grants access. The local deadline removes stale data
  // without polling and extending an idle session.
  private schedule(session: Device): boolean {
    clearTimeout(this.expiry);
    const end = Math.min(Date.parse(session.createdAt) + 12 * 3600000,
      Date.parse(session.lastActiveAt) + 30 * 60000);
    const delay = end - Date.now();
    if (delay <= 0) {
      this.leave('expired');
      return false;
    }
    this.expiry = setTimeout(this.invalidate, delay);
    return true;
  }

  protected load(recheck = true, notice = ''): void {
    if (this.leaving || document.hidden) return;
    this.discard();
    this.busy = true;
    const result = recheck
      ? this.api.current().pipe(switchMap(() => this.api.devices()))
      : this.api.devices();
    this.request = result.subscribe({
      next: ({ current, others }) => {
        if (!this.schedule(current)) return;
        this.active = current;
        this.others = others;
        this.feedback = notice;
        this.busy = false;
        this.change.detectChanges();
        if (notice) this.listHeading?.nativeElement.focus();
        else if (recheck) this.heading?.nativeElement.focus();
      },
      error: error => {
        if (error.status === 401) return this.leave('expired');
        this.busy = false;
        this.failure = 'Não foi possível carregar as sessões';
        this.change.markForCheck();
      }
    });
  }

  protected ask(item: Device): void {
    if (this.busy) return;
    this.selected = item;
    this.change.detectChanges();
    this.dialog?.nativeElement.showModal();
  }

  protected end(other?: Device): void {
    if (this.busy || !this.active || this.leaving || document.hidden) return;
    this.dialog?.nativeElement.close();
    this.feedback = this.failure = '';
    this.busy = true;
    this.request = this.api.end(other).subscribe({
      next: () => {
        if (!other) return this.leave('logout');
        this.load(true, 'Sessão encerrada.');
      },
      error: error => {
        if (error.status === 401) return this.leave('expired');
        if (other && error.status === 404) return this.load(true, 'Essa sessão já não está ativa.');
        this.failure = other ? 'Não foi possível encerrar a sessão. Tente novamente.'
          : 'Não foi possível confirmar a saída. Tente novamente.';
        this.busy = false;
        this.change.markForCheck();
      }
    });
  }

  @HostListener('window:pagehide')
  protected hide(): void {
    this.discard();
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
    this.api.changes?.removeEventListener('message', this.onChange);
    clearTimeout(this.expiry);
    this.discard();
  }
}
