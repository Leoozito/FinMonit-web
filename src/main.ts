import { Component } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { RouterOutlet } from '@angular/router';
import { captureResetLinks } from './app/password.service';
import { appConfig } from './app/app.config';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  template: '<router-outlet />'
})
class PublicApp {}

captureResetLinks();
bootstrapApplication(PublicApp, appConfig).catch(() => {
  const root = document.querySelector('app-root');
  if (root) root.textContent = 'Não foi possível iniciar o FinMonit. Atualize a página.';
});
