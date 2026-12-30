import { Routes } from '@angular/router';
import { AccessComponent } from './access.component';
import { DevicesComponent } from './devices.component';
import { RegistrationComponent } from './registration.component';
import { PasswordComponent } from './password.component';
import { ProfileComponent } from './profile.component';
import { sessionGuard } from './session.guard';

export const routes: Routes = [
  { path: '', pathMatch: 'full', component: AccessComponent, title: 'FinMonit' },
  { path: 'entrar', component: AccessComponent, title: 'Entrar · FinMonit' },
  { path: 'cadastro', component: RegistrationComponent, title: 'Criar conta · FinMonit' },
  { path: 'confirmar-email', component: RegistrationComponent, title: 'Confirmar e-mail · FinMonit' },
  { path: 'perfil', component: ProfileComponent, canActivate: [sessionGuard], title: 'Meu perfil · FinMonit' },
  { path: 'dispositivos', component: DevicesComponent, canActivate: [sessionGuard],
    title: 'Sessões e dispositivos · FinMonit' },
  { path: 'recuperar-senha', component: PasswordComponent, data: { action: 'recovery' },
    title: 'Recuperar acesso · FinMonit' },
  { path: 'redefinir-senha', component: PasswordComponent, data: { action: 'reset' },
    title: 'Redefinir senha · FinMonit' },
  { path: 'alterar-senha', component: PasswordComponent, data: { action: 'change' },
    canActivate: [sessionGuard], title: 'Alterar senha · FinMonit' },
  { path: '**', redirectTo: '' }
];
