import { Routes } from '@angular/router';
import { RegistrationComponent } from './registration.component';

export const routes: Routes = [
  { path: 'cadastro', component: RegistrationComponent, title: 'Criar conta · FinMonit' },
  { path: 'confirmar-email', component: RegistrationComponent, title: 'Confirmar e-mail · FinMonit' },
  { path: '', pathMatch: 'full', redirectTo: 'cadastro' },
  { path: '**', redirectTo: 'cadastro' }
];
