import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { ToastModule } from 'primeng/toast';
import { MerchantSignupComponent } from './merchant-signup.component';

@NgModule({
  declarations: [MerchantSignupComponent],
  imports: [
    CommonModule,
    ReactiveFormsModule,
    RouterModule.forChild([{ path: '', component: MerchantSignupComponent }]),
    ButtonModule,
    CheckboxModule,
    DialogModule,
    InputTextModule,
    ToastModule,
  ],
})
export class MerchantSignupModule {}
